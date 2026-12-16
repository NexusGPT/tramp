import CryptoKit
import XCTest
@testable import Tramp

/// PAYMENT-001…019: the words of the card, and every control driving the generated client.
@MainActor
final class PaymentModelTests: XCTestCase {
    let id = "mv_gn20261017"
    var path: String { "/v1/movements/\(id)" }

    override func setUp() { PaymentStub.reset() }

    func test_PAYMENT001_cardWordsFromTheContractExample() throws {
        let m = try PaymentExamples.movement()
        XCTAssertEqual(PaymentWording.paidLine(m), "Paid 17 Oct · BNP 2204")
        XCTAssertEqual(PaymentWording.stateLine(m).text, "31 days late")
        XCTAssertEqual(EuroParts(cents: m.amount.cents).full, "€1,731.40")
        let chase = try XCTUnwrap(m.chase)
        XCTAssertEqual(PaymentWording.chaseTitle(chase), "Before it goes to Marc")
        XCTAssertEqual(PaymentWording.daysLeft(chase), "3 days left")
        XCTAssertEqual(PaymentWording.chaseFoot(chase, today: "2026-11-17"), "Asked 17 Oct · reminded 3 times")
        XCTAssertEqual(PaymentWording.day(chase.handOverOn ?? ""), "20 Nov")
        XCTAssertTrue(PaymentWording.chaseLabel(chase, today: "2026-11-17").hasPrefix("Before it goes to Marc, 3 days left"))
    }

    func test_PAYMENT002_askedTodayAfterARequest() throws {
        var chase = try XCTUnwrap(PaymentExamples.movement().chase)
        chase.askedDate = "2026-11-17"; chase.remindersSent = 0
        XCTAssertTrue(PaymentWording.chaseLabel(chase, today: "2026-11-17").contains("Asked today"))
        chase.daysLeftBeforeHandOver = 1
        XCTAssertEqual(PaymentWording.daysLeft(chase), "1 day left")
    }

    func test_PAYMENT003_loadReadsTheMovement() async throws {
        PaymentStub.on("GET", path, 200, try PaymentExamples.data("getMovement.garage-nordique"))
        let model = PaymentModel(movementId: id)
        await model.load(PaymentStub.client())
        XCTAssertEqual(model.movement?.counterparty, "Garage Nordique")
        XCTAssertEqual(PaymentStub.log.map { "\($0.method) \($0.path)" }, ["GET \(path)"])
    }

    func test_PAYMENT004_notBuiltShowsTheContractWords() async {
        let model = PaymentModel(movementId: id)
        await model.load(PaymentStub.client()) // no answer set: the stub answers 501 not_built
        guard case .failed(let f) = model.phase else { return XCTFail("expected the error page") }
        XCTAssertEqual(f.wording, "This part of tramp is not built yet.")
    }

    func test_PAYMENT005_shutterSendsThePhotoBytesUnchanged() async throws {
        PaymentStub.on("POST", path + "/documents", 201, try PaymentExamples.data("addDocument.garage-nordique-match"))
        let bytes = Data([0xFF, 0xD8, 0x01, 0x02, 0xFF, 0xD9])
        let next = await PaymentModel(movementId: id).addDocument(PaymentStub.client(), data: bytes, source: .photo,
                                                                  fileName: "inv-a.jpg", contentType: .imageJpeg)
        XCTAssertEqual(next, .checkDocument(movementId: id, documentId: "doc_gnphoto001"))
        let sent = try XCTUnwrap(PaymentStub.log.first?.body)
        let body = try JSONDecoder().decode(AddDocumentBody.self, from: sent)
        XCTAssertEqual(body.source, .photo)
        XCTAssertEqual(body.file.fileName, "inv-a.jpg")
        XCTAssertEqual(Data(base64Encoded: body.file.contentBase64), bytes)
    }

    func test_PAYMENT006_doubleTapUploadsOnce() async throws {
        PaymentStub.on("POST", path + "/documents", 201,
                       try PaymentExamples.data("addDocument.garage-nordique-match"), delay: 0.3)
        let model = PaymentModel(movementId: id), api = PaymentStub.client()
        async let first = model.addDocument(api, data: Data([1]), source: .photo, fileName: "a.jpg", contentType: .imageJpeg)
        await Task.yield()
        XCTAssertEqual(model.work, .uploading, "the shutter is off while the photo is sent")
        let second = await model.addDocument(api, data: Data([1]), source: .photo, fileName: "a.jpg", contentType: .imageJpeg)
        let one = await first
        XCTAssertNil(second)
        XCTAssertEqual(one, .checkDocument(movementId: id, documentId: "doc_gnphoto001"))
        XCTAssertEqual(PaymentStub.log.count, 1)
        XCTAssertNil(model.work)
    }

    func test_PAYMENT007_overTenMegabytesSendsNothing() async {
        let model = PaymentModel(movementId: id)
        let r = await model.addDocument(PaymentStub.client(), data: Data(count: PaymentModel.maxUploadBytes + 1),
                                        source: .upload, fileName: "big.pdf", contentType: .applicationPdf)
        XCTAssertNil(r)
        XCTAssertEqual(model.notice, PaymentModel.tooLargeWording)
        XCTAssertTrue(PaymentStub.log.isEmpty)
    }

    func test_PAYMENT008_reasonIsSentThenThePaymentReadAgain() async throws {
        PaymentStub.on("PUT", path + "/reason", 200, Data(#"{"openItem":{}}"#.utf8))
        PaymentStub.on("GET", path, 200, try PaymentExamples.data("getMovement.garage-nordique"))
        let model = PaymentModel(movementId: id)
        _ = await model.setReason(PaymentStub.client(), code: .lost, note: "  ")
        let log = PaymentStub.log
        XCTAssertEqual(log.first.map { "\($0.method) \($0.path)" }, "PUT \(path)/reason")
        let body = try JSONDecoder().decode(SetReasonBody.self, from: XCTUnwrap(log.first?.body))
        XCTAssertEqual(body.code, .lost)
        XCTAssertNil(body.note, "a blank note is sent as null")
    }

    func test_PAYMENT009_pairDecisionsHitTheirRoutes() async {
        let model = PaymentModel(movementId: id), api = PaymentStub.client()
        await model.decide(api, pairId: "pair_abc123", confirm: true)
        await model.decide(api, pairId: "pair_abc123", confirm: false)
        XCTAssertEqual(PaymentStub.log.map { "\($0.method) \($0.path)" },
                       ["POST /v1/pairs/pair_abc123/confirm", "POST /v1/pairs/pair_abc123/reject"])
        XCTAssertEqual(model.notice, "This part of tramp is not built yet.")
    }

    /// After the upload only the two ids travel: a differing detail opens Compare, the rest open Check.
    func test_PAYMENT011_aDifferingDetailOpensCompare() async throws {
        PaymentStub.on("POST", path + "/documents", 201, try PaymentExamples.data("addDocument.garage-nordique-one-cent-off"))
        let next = await PaymentModel(movementId: id).addDocument(PaymentStub.client(), data: Data([1]), source: .photo,
                                                                  fileName: "a.jpg", contentType: .imageJpeg)
        guard case .compare(let mv, let doc)? = next else { return XCTFail("expected Compare, got \(String(describing: next))") }
        XCTAssertEqual(mv, id)
        XCTAssertFalse(doc.isEmpty)
        XCTAssertEqual(PaymentModel.next(movementId: id, documentId: "doc_x", verdict: .unreadable),
                       .checkDocument(movementId: id, documentId: "doc_x"))
    }

    /// The fake reader knows the photo by its SHA-256 (server/src/adapters/reader/fixtures.ts, inv-a.jpg).
    func test_PAYMENT010_bundledShotIsTheReaderFixtureByteForByte() throws {
        guard case .fixture(_, let shot) = try XCTUnwrap(PaymentFixture.garageNordique()) else { return XCTFail() }
        let hex = SHA256.hash(data: shot).map { String(format: "%02x", $0) }.joined()
        XCTAssertEqual(hex, "3f9d690e5f4e4c42fba80c0de88398e4880a2d358b2043e2d79ec5178e340fba")
    }
}
