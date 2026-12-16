import XCTest
@testable import Tramp

/// BILLS-001…BILLS-019: what the Bills screen reads, says and sends, against the contract examples.
@MainActor
final class BillsModelTests: XCTestCase {
    override func setUp() async throws { try BillsStubService.reset() }

    private func loaded() async -> BillsModel {
        let model = BillsModel(entityId: nil, month: nil, client: BillsStubService.client())
        await model.load()
        return model
    }

    func test_BILLS001_readsTheMonthThroughListBills() async throws {
        let model = await loaded()
        XCTAssertEqual(BillsStubService.requests("GET", "/v1/bills").count, 1)
        let list = try XCTUnwrap(model.response)
        XCTAssertEqual(list.items.map(\.supplier.name).first, "Delvaux Transport & Logistique BVBA")
        XCTAssertEqual(model.visibleItems.count, 4)
    }

    func test_BILLS002_heroWordsAndValues() async throws {
        let model = await loaded()
        let list = try XCTUnwrap(model.response)
        XCTAssertEqual(BillsText.dueLine(count: list.dueThisMonth.count), "Due this month · 4 bills")
        XCTAssertEqual(BillsText.waitsLine(model.waitingApprovals), "1 waits for you")
        XCTAssertEqual(BillsText.legend("To approve", cents: list.byStage.to_approve.cents), "To approve €1,633")
        XCTAssertEqual(BillsText.legend("To pay", cents: list.byStage.to_pay.cents), "To pay €3,585")
        XCTAssertEqual(EuroParts(cents: list.dueThisMonth.total.cents).full, "€5,606.90")
    }

    func test_BILLS003_cardWordsAsDrawn() async throws {
        let items = try BillsStubService.list().items
        XCTAssertEqual(BillsText.stageLine(items[0]), "Approve · step 1 of 2")
        XCTAssertEqual(BillsText.footLine(items[0]).text, "New bank account")
        XCTAssertTrue(BillsText.footLine(items[0]).isWarning)
        XCTAssertEqual(BillsText.shortDate(try XCTUnwrap(items[0].dueOn)), "12 Dec")
        XCTAssertEqual(BillsText.stageLine(items[1]), "Pay · approved")
        XCTAssertEqual(BillsText.footLine(items[1]).text, "Ready")
        XCTAssertEqual(BillsText.stageLine(items[3]), "Paid · 25 Nov")
        XCTAssertEqual(BillsText.footLine(items[3]).text, "Matched")
        XCTAssertEqual(BillsText.cardLabel(items[0]),
                       "Delvaux Transport & Logistique BVBA, €1,633.46, Approve · step 1 of 2, New bank account, due 12 Dec")
    }

    func test_BILLS004_filterAsksTheServiceForTheStage() async throws {
        let model = await loaded()
        await model.setStage(.toPay)
        let last = try XCTUnwrap(BillsStubService.requests("GET", "/v1/bills").last)
        XCTAssertTrue(last.query.contains("stage=to_pay"), last.query)
        await model.setStage(.toPay) // the same stage again sends nothing more
        XCTAssertEqual(BillsStubService.requests("GET", "/v1/bills").count, 2)
    }

    func test_BILLS005_searchIgnoresCaseAndAccents() async throws {
        let model = await loaded()
        model.query = "DELVAUX"
        XCTAssertEqual(model.visibleItems.map(\.billId), ["bill_dt2026118"])
        model.query = "papéterie"
        XCTAssertEqual(model.visibleItems.map(\.billId), ["bill_po1180000"])
        model.query = "zzz"
        XCTAssertTrue(model.visibleItems.isEmpty)
    }

    func test_BILLS006_addSendsTheFileOnceAndReturnsTheBill() async throws {
        let model = await loaded()
        let picked = BillsModel.Picked(fileName: "bill.pdf", contentType: .applicationPdf,
                                       data: Data("%PDF-1.4".utf8), source: .upload)
        let id = await model.add(picked, to: "ent_aurore01")
        XCTAssertEqual(id, "bill_dt2026118")
        let posts = BillsStubService.requests("POST", "/v1/bills")
        XCTAssertEqual(posts.count, 1)
        let body = try JSONDecoder().decode(AddBillBody.self, from: try XCTUnwrap(posts.first?.body))
        XCTAssertEqual(body.entityId, "ent_aurore01")
        XCTAssertEqual(body.source, .upload)
        XCTAssertEqual(body.file.contentType, .applicationPdf)
        XCTAssertEqual(Data(base64Encoded: body.file.contentBase64), Data("%PDF-1.4".utf8))
    }

    func test_BILLS007_failuresShowTheContractWording() async throws {
        BillsStubService.answers["GET /v1/bills"] = .init(status: 501, body: BillsStubService.errorBody("not_built"))
        let model = await loaded()
        XCTAssertEqual(model.phase, .failed(ErrorWording.text(for: "not_built")))
    }

    func test_BILLS008_aFailedRefreshKeepsTheBillsShown() async throws {
        let model = await loaded()
        BillsStubService.answers["GET /v1/bills"] = .init(status: 503, body: BillsStubService.errorBody("upstream_down"))
        await model.load()
        XCTAssertEqual(model.response?.items.count, 4)
    }

    func test_BILLS009_aRefusedAddSaysWhyAndKeepsTheList() async throws {
        let model = await loaded()
        BillsStubService.answers["POST /v1/bills"] = .init(status: 400, body: BillsStubService.errorBody("invalid"))
        let picked = BillsModel.Picked(fileName: "x.png", contentType: .imagePng, data: Data([1]), source: .photo)
        let id = await model.add(picked, to: "ent_aurore01")
        XCTAssertNil(id)
        XCTAssertEqual(model.addError, ErrorWording.text(for: "invalid"))
        XCTAssertEqual(model.response?.items.count, 4)
    }
}
