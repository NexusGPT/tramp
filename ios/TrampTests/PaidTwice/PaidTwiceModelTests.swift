import XCTest
@testable import Tramp

/// PAIDTWICE-001…019: the list and the two verdicts, through the generated client against a stub.
@MainActor
final class PaidTwiceModelTests: XCTestCase {
    override func setUp() { PaidTwiceStub.reset() }

    private func loaded(entityId: String? = nil) async -> PaidTwiceModel {
        PaidTwiceStub.answer("GET /v1/duplicates", 200, PaidTwiceStub.example("listDuplicates.aurore"))
        let m = PaidTwiceModel(api: PaidTwiceStub.client(), entityId: entityId)
        await m.load()
        return m
    }

    func test_PAIDTWICE001_loadsOpenPairsOfTheEntity() async {
        let m = await loaded(entityId: "ent_aurore01")
        XCTAssertEqual(m.status, .ready)
        XCTAssertEqual(m.current?.supplier.name, "Lumiere Print BV")
        XCTAssertEqual(m.current?.payments.map(\.time), ["09:14", "16:40"])
        let call = PaidTwiceStub.seen.first
        XCTAssertEqual(call?.method, "GET")
        XCTAssertEqual(call?.path, "/v1/duplicates")
        XCTAssertTrue(call?.query?.contains("open=true") == true, call?.query ?? "no query")
        XCTAssertTrue(call?.query?.contains("entityId=ent_aurore01") == true, call?.query ?? "no query")
    }

    func test_PAIDTWICE002_doublePaymentPostsTheVerdictAndRemovesThePair() async {
        let m = await loaded()
        PaidTwiceStub.answer("POST /v1/duplicates/dup_lp20261112/decision", 200, PaidTwiceStub.decided("double_payment", refund: true))
        await m.decide(.doublePayment)
        let post = PaidTwiceStub.seen.last
        XCTAssertEqual(post?.method, "POST")
        XCTAssertEqual(post?.path, "/v1/duplicates/dup_lp20261112/decision")
        XCTAssertEqual(post?.body["verdict"] as? String, "double_payment")
        XCTAssertNil(m.current, "the decided pair left the screen")
        XCTAssertEqual(m.outcome?.text, "Marked as a double payment. Ask Lumiere Print BV for €1,881.01 back.")
    }

    func test_PAIDTWICE003_twoPurchasesPostsTheVerdictAndRemovesThePair() async {
        let m = await loaded()
        PaidTwiceStub.answer("POST /v1/duplicates/dup_lp20261112/decision", 200, PaidTwiceStub.decided("two_purchases", refund: false))
        await m.decide(.twoPurchases)
        XCTAssertEqual(PaidTwiceStub.seen.last?.body["verdict"] as? String, "two_purchases")
        XCTAssertNil(m.current)
        XCTAssertEqual(m.outcome?.text, "Marked as two purchases. Nothing to ask back from Lumiere Print BV.")
    }

    func test_PAIDTWICE004_aRefusedDecisionKeepsThePairAndSaysWhy() async {
        let m = await loaded()
        PaidTwiceStub.answer("POST /v1/duplicates/dup_lp20261112/decision", 403, PaidTwiceStub.error("not_allowed"))
        await m.decide(.doublePayment)
        XCTAssertEqual(m.current?.id, "dup_lp20261112")
        XCTAssertEqual(m.decisionError, "You cannot do this.")
        XCTAssertNil(m.outcome)
        XCTAssertNil(m.deciding, "the buttons work again")
    }

    func test_PAIDTWICE005_aSecondTapWhileDecidingSendsNothing() async {
        let m = await loaded()
        PaidTwiceStub.answer("POST /v1/duplicates/dup_lp20261112/decision", 200,
                             PaidTwiceStub.decided("double_payment", refund: true), delay: 0.3)
        async let first: Void = m.decide(.doublePayment)
        async let second: Void = m.decide(.twoPurchases)
        _ = await (first, second)
        let posts = PaidTwiceStub.seen.filter { $0.method == "POST" }
        XCTAssertEqual(posts.count, 1)
        XCTAssertEqual(posts.first?.body["verdict"] as? String, "double_payment")
    }

    func test_PAIDTWICE006_notBuiltShowsTheContractWords() async {
        let m = PaidTwiceModel(api: PaidTwiceStub.client())
        await m.load()
        XCTAssertEqual(m.status, .failed("This part of tramp is not built yet."))
    }

    func test_PAIDTWICE007_emptyListIsReadyWithNoPair() async {
        PaidTwiceStub.answer("GET /v1/duplicates", 200, "{\"items\":[]}")
        let m = PaidTwiceModel(api: PaidTwiceStub.client())
        await m.load()
        XCTAssertEqual(m.status, .ready)
        XCTAssertNil(m.current)
    }

    func test_PAIDTWICE008_aDecidedPairInTheAnswerIsNotShown() async {
        PaidTwiceStub.answer("GET /v1/duplicates", 200, "{\"items\":[\(PaidTwiceStub.decided("two_purchases", refund: false))]}")
        let m = PaidTwiceModel(api: PaidTwiceStub.client())
        await m.load()
        XCTAssertNil(m.current)
    }

    func test_PAIDTWICE009_afterOneDecisionTheNextPairShows() async {
        let second = PaidTwiceStub.decided("x", refund: false, id: "dup_second01")
            .replacingOccurrences(of: "\"verdict\": \"x\"", with: "\"verdict\": null")
        PaidTwiceStub.answer("GET /v1/duplicates", 200, "{\"items\":[\(PaidTwiceStub.decided("x", refund: false).replacingOccurrences(of: "\"verdict\": \"x\"", with: "\"verdict\": null")),\(second)]}")
        let m = PaidTwiceModel(api: PaidTwiceStub.client())
        await m.load()
        XCTAssertEqual(m.items.count, 2)
        PaidTwiceStub.answer("POST /v1/duplicates/\(m.current!.id)/decision", 200, PaidTwiceStub.decided("two_purchases", refund: false, id: m.current!.id))
        let firstId = m.current!.id
        await m.decide(.twoPurchases)
        XCTAssertEqual(m.items.count, 1)
        XCTAssertNotEqual(m.current?.id, firstId)
    }

    func test_PAIDTWICE010_reloadKeepsPairsOnScreenWhenItFails() async {
        let m = await loaded()
        PaidTwiceStub.answers["GET /v1/duplicates"] = []
        PaidTwiceStub.answer("GET /v1/duplicates", 502, PaidTwiceStub.error("upstream_down"))
        await m.load()
        XCTAssertEqual(m.status, .ready, "never blank what was shown")
        XCTAssertEqual(m.current?.id, "dup_lp20261112")
        XCTAssertEqual(m.decisionError, "The bank or mailbox is not answering. Try again in a few minutes.")
    }
}
