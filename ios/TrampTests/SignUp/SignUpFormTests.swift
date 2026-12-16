import XCTest
@testable import Tramp

/// SIGNUP-001…019: what the typed form turns into, before any call.
final class SignUpFormTests: XCTestCase {
    func test_SIGNUP001_oneCompanyIsItsOwnFirstEntity() {
        var form = SignUpForm(email: "  Ines@Solo-Example.test ", code: "482913", shape: .oneCompany)
        form.organisationName = "Atelier  Martin "
        form.personName = "Inès Martin"
        let body = form.createBody
        XCTAssertEqual(body.email, "ines@solo-example.test")
        XCTAssertEqual(body.organisationName, "Atelier Martin")
        XCTAssertEqual(body.firstEntityName, "Atelier Martin")
        XCTAssertFalse(body.hasSubsidiaries)
        XCTAssertEqual(body.entityWord, CreateOrganisationBodyEntityWord(singular: "Company", plural: "Companies"))
        XCTAssertEqual(form.laterEntities, [])
    }

    func test_SIGNUP002_groupSendsFirstEntityAndKeepsTheRestForLater() {
        var form = SignUpForm(shape: .group, organisationName: "Groupe Aurore", word: .centres, personName: "Camille Lefèvre")
        for name in ["Centre Aurore", "Centre Lumen", "Centre Cobalt"] { XCTAssertTrue(form.addEntity(name)) }
        let body = form.createBody
        XCTAssertTrue(body.hasSubsidiaries)
        XCTAssertEqual(body.firstEntityName, "Centre Aurore")
        XCTAssertEqual(body.entityWord.plural, "Centres")
        XCTAssertEqual(form.laterEntities, ["Centre Lumen", "Centre Cobalt"])
    }

    func test_SIGNUP003_entityNamesRefuseEmptyAndRepeats() {
        var form = SignUpForm(shape: .group)
        XCTAssertFalse(form.addEntity("   "))
        XCTAssertTrue(form.addEntity("Centre  Aurore"))
        XCTAssertFalse(form.addEntity("centre aurore"))
        XCTAssertEqual(form.entities, ["Centre Aurore"])
        XCTAssertTrue(form.shapeComplete)
    }

    func test_SIGNUP004_shapeStepNeedsAChoiceAndAGroupNeedsOneEntity() {
        XCTAssertFalse(SignUpForm().shapeComplete)
        XCTAssertTrue(SignUpForm(shape: .oneCompany).shapeComplete)
        XCTAssertFalse(SignUpForm(shape: .group).shapeComplete)
    }

    func test_SIGNUP007_namesAreCutAtTheContractLimit() {
        let long = String(repeating: "Société Anonyme ", count: 20)
        XCTAssertEqual(SignUpForm.cleanName(long).count, SignUpForm.maxNameLength)
        let forty = "Studio Quartz Architecture & Intérieur S"
        XCTAssertEqual(forty.count, 40)
        var form = SignUpForm(shape: .group)
        XCTAssertTrue(form.addEntity(forty))
        XCTAssertEqual(form.createBody.firstEntityName, forty)
    }
}
