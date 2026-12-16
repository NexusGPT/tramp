import XCTest
@testable import Tramp

/// SIGNUP-020…039: each control drives the generated client, against a stubbed service.
@MainActor
final class SignUpModelTests: XCTestCase {
    private var signedIn: [String] = []

    override func setUp() { SignUpStub.reset(); signedIn = [] }

    private func model(step: SignUpModel.Step = .shape, form: SignUpForm = SignUpForm()) -> SignUpModel {
        SignUpModel(api: SignUpStub.client(), step: step, form: form,
                    makeClient: { SignUpStub.client(token: $0) }, signIn: { [weak self] in self?.signedIn.append($0) })
    }

    private var groupForm: SignUpForm {
        var f = SignUpForm(email: "camille@centres-example.test", code: "482913", shape: .group,
                           organisationName: "Groupe Aurore", word: .centres, personName: "Camille Lefèvre")
        ["Centre Aurore", "Centre Lumen", "Centre Cobalt"].forEach { f.addEntity($0) }
        return f
    }

    func test_SIGNUP020_signInHandsOverOnceAndTheScreenStartsAtStepOne() {
        SignUpStart.begin(email: "camille@centres-example.test", code: "482913")
        XCTAssertEqual(SignUpStart.take(), .init(email: "camille@centres-example.test", code: "482913"))
        XCTAssertNil(SignUpStart.take(), "the code is handed over once, then forgotten")
        let m = model()
        XCTAssertEqual(m.step, .shape)
        XCTAssertEqual(m.position, 1)
        m.goBack()
        XCTAssertEqual(m.step, .shape, "step 1 has no way back, as drawn")
    }

    func test_SIGNUP021_noHandOverSendsNothingAndAsksToSignIn() async {
        var f = groupForm; f.email = ""; f.code = ""
        let m = model(step: .person, form: f)
        await m.create()
        XCTAssertTrue(SignUpStub.seen.isEmpty)
        XCTAssertEqual(m.status, .signInAgain(SignUpCopy.signInFirst))
        XCTAssertTrue(m.status.needsSignIn)
    }

    func test_SIGNUP022_aCodeNobodyKnowsIsACodeProblem() async {
        SignUpStub.answer("POST /v1/organisation", 404, SignUpStub.error("not_found"))
        let m = model(step: .person, form: groupForm)
        await m.create()
        XCTAssertEqual(m.status, .signInAgain(SignUpCopy.codeExpired))
    }

    func test_SIGNUP023_loneCompanyCreatesOnceAndSignsIn() async throws {
        SignUpStub.answer("POST /v1/organisation", 201, SignUpStub.session(token: "tok_solo_0123456789abcdef"))
        var f = SignUpForm(email: "ines@solo-example.test", code: "482913", shape: .oneCompany)
        f.organisationName = "Atelier Martin"; f.personName = "Inès Martin"
        let m = model(step: .person, form: f)
        await m.create()
        XCTAssertEqual(SignUpStub.seen.map(\.path), ["/v1/organisation"])
        let body = SignUpStub.seen[0].body
        XCTAssertEqual(body["firstEntityName"] as? String, "Atelier Martin")
        XCTAssertEqual(body["hasSubsidiaries"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "482913")
        XCTAssertNil(SignUpStub.seen[0].auth, "sign-up is an open route")
        XCTAssertEqual(signedIn, ["tok_solo_0123456789abcdef"])
    }

    func test_SIGNUP024_groupAddsTheOtherEntitiesWithTheNewTokenThenSignsIn() async {
        SignUpStub.answer("POST /v1/organisation", 201, SignUpStub.session(token: "tok_group_0123456789abcdef"))
        SignUpStub.answer("POST /v1/organisation/entities", 201, #"{"entity":{"id":"ent_lumen01","name":"x"},"groupShown":true}"#)
        let m = model(step: .person, form: groupForm)
        await m.create()
        XCTAssertEqual(SignUpStub.seen.map(\.path), ["/v1/organisation", "/v1/organisation/entities", "/v1/organisation/entities"])
        XCTAssertEqual(SignUpStub.seen[1].body["name"] as? String, "Centre Lumen")
        XCTAssertEqual(SignUpStub.seen[2].body["name"] as? String, "Centre Cobalt")
        XCTAssertEqual(SignUpStub.seen[1].auth, "Bearer tok_group_0123456789abcdef")
        XCTAssertEqual(signedIn, ["tok_group_0123456789abcdef"])
    }

    func test_SIGNUP025_wrongCodeAsksToSignInAgainAndKeepsTheAnswers() async {
        SignUpStub.answer("POST /v1/organisation", 400,
                          SignUpStub.error("invalid", fields: #","fields":[{"path":"code","problem":"wrong"}]"#))
        let m = model(step: .person, form: groupForm)
        await m.create()
        XCTAssertEqual(m.step, .person)
        XCTAssertEqual(m.status, .signInAgain(SignUpCopy.codeExpired))
        XCTAssertEqual(m.form.entities.count, 3, "the set-up answers survive a wrong code")
        XCTAssertTrue(signedIn.isEmpty)
        await m.create()
        XCTAssertEqual(SignUpStub.seen.count, 1, "Create does not resend a code the service refused")
    }

    func test_SIGNUP026_lockedAddressSaysSo() async {
        SignUpStub.answer("POST /v1/organisation", 403, SignUpStub.error("not_allowed", retry: #","retryAfterSeconds":900"#))
        let m = model(step: .person, form: groupForm)
        await m.create()
        XCTAssertEqual(m.status, .signInAgain(SignUpCopy.codeLocked))
    }

    func test_SIGNUP027_serviceNotBuiltShowsTheContractWordingAndStays() async {
        let m = model(step: .person, form: groupForm)
        await m.create()
        XCTAssertEqual(m.step, .person)
        XCTAssertEqual(m.errorText, "This part of tramp is not built yet.")
        XCTAssertTrue(signedIn.isEmpty)
    }

    func test_SIGNUP028_aFailedEntityIsOfferedAgainThenSkippable() async {
        SignUpStub.answer("POST /v1/organisation", 201, SignUpStub.session(token: "tok_group_0123456789abcdef"))
        SignUpStub.answer("POST /v1/organisation/entities", 201, #"{"entity":{"id":"ent_lumen01","name":"x"},"groupShown":true}"#)
        SignUpStub.answer("POST /v1/organisation/entities", 502, SignUpStub.error("upstream_down"))
        let m = model(step: .person, form: groupForm)
        await m.create()
        XCTAssertEqual(m.status, .entitiesMissing(["Centre Cobalt"], token: "tok_group_0123456789abcdef"))
        XCTAssertTrue(signedIn.isEmpty)
        await m.retryMissing()
        XCTAssertEqual(SignUpStub.seen.last?.body["name"] as? String, "Centre Cobalt")
        await m.continueWithoutMissing()
        XCTAssertEqual(signedIn, ["tok_group_0123456789abcdef"])
    }

    func test_SIGNUP029_doubleTapCreatesOnce() async {
        SignUpStub.answer("POST /v1/organisation", 201, SignUpStub.session(token: "tok_solo_0123456789abcdef"))
        var f = groupForm; f.entities = ["Centre Aurore"]
        let m = model(step: .person, form: f)
        async let a: Void = m.create()
        async let b: Void = m.create()
        _ = await (a, b)
        XCTAssertEqual(SignUpStub.seen.filter { $0.path == "/v1/organisation" }.count, 1)
        XCTAssertEqual(signedIn.count, 1)
    }
}
