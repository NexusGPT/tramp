import XCTest
@testable import Tramp

/// NULL-001…NULL-019: a bill's amount, due date, number and steps may be missing (a draft at to_check, or a
/// foreign bill with no ECB rate: contracts/src/api/bills.ts BillRow, BillDetail, OriginalAmount). One rule
/// on every screen: say what is missing, never a made-up figure. Each test reads the words a screen shows
/// (or the request it sends) and fails when its rule is broken.
@MainActor
final class BillMissingValuesTests: XCTestCase {
    override func setUp() async throws {
        try BillsStubService.reset()
        try BillStubService.reset()
        try PayStubService.reset()
    }

    // MARK: Fixtures, made from the contract's examples

    /// The Delvaux row of the December list as a draft: no total, no due date, no steps yet.
    private func draftRow() throws -> BillRow {
        var row = try BillsStubService.list().items[0]
        row.stage = .toCheck
        row.amount = nil
        row.dueOn = nil
        row.step = nil
        row.stepsTotal = nil
        row.warnings = []
        return row
    }

    /// The Delvaux row as a foreign bill in USD; `rated` gives it its euro value at an ECB rate.
    private func foreignRow(rated: Bool) throws -> BillRow {
        var row = try BillsStubService.list().items[0]
        row.warnings = []
        row.original = BillRowOriginal(amount: BillRowOriginalAmount(cents: 176_400, currency: "USD"),
                                       rateDate: rated ? "2026-12-01" : nil)
        if !rated { row.amount = nil }
        return row
    }

    /// The Delvaux bill as a draft: no number, total, due date, bank account or approval state.
    private func draftBill() throws -> BillDetail {
        var bill = try BillStubService.bill("getBill.delvaux-camille-step1")
        bill.stage = .toCheck
        bill.number = nil
        bill.amount = nil
        bill.dueOn = nil
        bill.iban = nil
        bill.approval = nil
        bill.payment = nil
        return bill
    }

    /// The approved Elec Benelux bill (with its payment preview) as a foreign bill in USD.
    private func foreignToPay(rated: Bool) throws -> BillDetail {
        var bill = try PayStubService.bill()
        bill.original = BillDetailOriginal(amount: BillDetailOriginalAmount(cents: 118_000, currency: "USD"),
                                           rateDate: rated ? "2026-11-14" : nil)
        if !rated { bill.amount = nil }
        return bill
    }

    // MARK: No amount → "Amount not read yet", never €0.00

    func test_NULL001_draftCardSaysAmountNotReadNeverZero() throws {
        let row = try draftRow()
        XCTAssertEqual(row.shownAmount, .notRead)
        XCTAssertNil(row.shownAmount.euroCents)
        XCTAssertEqual(BillsText.cardLabel(row),
                       "Delvaux Transport & Logistique BVBA, Amount not read yet, Check · values read, To check, No due date yet")
        XCTAssertFalse(BillsText.cardLabel(row).contains("€0.00"))
    }

    func test_NULL002_draftBillAndPayScreenSayAmountNotRead() throws {
        let bill = try draftBill()
        XCTAssertEqual(bill.shownAmount.mainText, "Amount not read yet")
        XCTAssertNil(bill.shownAmount.note)
        XCTAssertEqual(BillText.rejectLine(bill), "Delvaux Transport & Logistique BVBA · Amount not read yet · No number yet")
        XCTAssertEqual(PayText.amount(bill).label, "Amount not read yet")
        // A preview on a bill with no euro amount never puts a figure on the Pay screen.
        var previewed = try PayStubService.bill()
        previewed.amount = nil
        XCTAssertEqual(PayText.amount(previewed), .notRead)
        // The details to copy after a bank refusal: words, never €0.00 or an empty account.
        let details = PayModel.CopyDetails(beneficiary: "Delvaux", iban: nil, reference: "+++1+++", cents: nil)
        XCTAssertEqual(PayText.clipboard(details), "Delvaux\nNo bank account yet\n+++1+++\nAmount not read yet")
        var refused = try draftBill()
        refused.paymentOrder = BillDetailPaymentOrder(state: .refusedByBank, createdAt: "2026-11-17T10:05:00+01:00")
        guard case .refused(let fromBill) = PayModel.handOff(of: refused) else { return XCTFail("no refused state") }
        XCTAssertNil(fromBill.cents)
        XCTAssertNil(fromBill.iban)
    }

    // MARK: A foreign bill with no rate → its own amount with its code, and "no euro rate yet"

    func test_NULL003_foreignBillWithNoRateShowsItsOwnAmount() throws {
        let row = try foreignRow(rated: false)
        XCTAssertEqual(row.shownAmount, .noRate(own: OwnAmount(cents: 176_400, currency: "USD")))
        XCTAssertEqual(row.shownAmount.label, "1764.00 USD, no euro rate yet")
        XCTAssertEqual(BillsText.cardLabel(row),
                       "Delvaux Transport & Logistique BVBA, 1764.00 USD, no euro rate yet, Approve · step 1 of 2, Waiting, due 12 Dec")
        let bill = try foreignToPay(rated: false)
        XCTAssertEqual(bill.shownAmount.mainText, "1180.00 USD")
        XCTAssertEqual(bill.shownAmount.note, "no euro rate yet")
        XCTAssertEqual(PayText.amount(bill).label, "1180.00 USD, no euro rate yet")
        XCTAssertFalse(PayText.amount(bill).label.contains("€"), "a foreign amount shown as euros")
    }

    // MARK: A foreign bill with a rate → the euro value, its own amount beside it

    func test_NULL004_foreignBillWithARateShowsEurosAndItsOwnAmount() throws {
        let row = try foreignRow(rated: true)
        XCTAssertEqual(row.shownAmount, .converted(euros: 163_346, own: OwnAmount(cents: 176_400, currency: "USD")))
        XCTAssertEqual(BillsText.cardLabel(row),
                       "Delvaux Transport & Logistique BVBA, €1,633.46 (1764.00 USD), Approve · step 1 of 2, Waiting, due 12 Dec")
        let bill = try foreignToPay(rated: true)
        XCTAssertEqual(bill.shownAmount.mainText, "€1,092.18")
        XCTAssertEqual(bill.shownAmount.note, "1180.00 USD")
        XCTAssertEqual(PayText.amount(bill).label, "€1,092.18 (1180.00 USD)")
        // The To do row of a foreign bill names its own amount beside the euro one.
        let todo = try ToDoFixtures.todo()
        let item = try XCTUnwrap(todo.items.first { if case .bill = $0 { return true } else { return false } })
        guard case .bill(var b) = item else { return XCTFail("no bill item") }
        let plain = ToDoRowModel(.bill(b)).detail
        b.original = TodoItemBillOriginal(amount: TodoItemBillOriginalAmount(cents: 99_900, currency: "GBP"), rateDate: "2026-12-01")
        XCTAssertEqual(ToDoRowModel(.bill(b)).detail, plain + " · 999.00 GBP")
        // A read total and a bill's own amount are one text (ReadTotalText).
        XCTAssertEqual(DocumentCheckDetailsTotalOnDocument(cents: 176_400, currency: .uSD).shownText, "1764.00 USD")
        XCTAssertEqual(DocumentCheckDetailsTotalOnDocument(cents: 163_346, currency: .eUR).shownText, "€1,633.46")
    }

    // MARK: No due date → "No due date yet"

    func test_NULL005_noDueDateSaysSo() throws {
        var row = try BillsStubService.list().items[0]
        row.dueOn = nil
        XCTAssertEqual(BillsText.dueShort(row.dueOn), "No due date yet")
        XCTAssertTrue(BillsText.cardLabel(row).hasSuffix(", No due date yet"), BillsText.cardLabel(row))
        var bill = try BillStubService.bill("getBill.delvaux-camille-step1")
        bill.dueOn = nil
        XCTAssertEqual(BillText.subtitle(bill), "DT-2026-118 · No due date yet")
        XCTAssertEqual(BillText.paperDue(bill), "No due date yet")
        XCTAssertEqual(PayText.summary(bill), "Bill DT-2026-118 · No due date yet · step 1 of 2")
    }

    // MARK: No number → "No number yet"

    func test_NULL006_noNumberSaysSo() throws {
        var bill = try BillStubService.bill("getBill.delvaux-camille-step1")
        bill.number = nil
        XCTAssertEqual(BillText.subtitle(bill), "No number yet · due 12 Dec")
        XCTAssertEqual(PayText.summary(bill), "No number yet · due 12 Dec · step 1 of 2")
        XCTAssertTrue(BillText.rejectLine(bill).hasSuffix(" · No number yet"), BillText.rejectLine(bill))
    }

    // MARK: No steps → no step count

    func test_NULL007_noStepsShowsNoStepCount() throws {
        var row = try BillsStubService.list().items[0]   // to approve, step 1
        row.stepsTotal = nil
        XCTAssertEqual(BillsText.stageLine(row), "Approve")
        XCTAssertEqual(ProgressTicks.fraction(row), 0.25)
        XCTAssertFalse(BillsText.cardLabel(row).contains(" of "), BillsText.cardLabel(row))
        var bill = try draftBill()
        XCTAssertEqual(BillText.stage(bill).text, "To check")
        XCTAssertEqual(BillSteps.lines(bill).map(\.detail), ["After approval"])
        bill.stage = .toApprove
        XCTAssertEqual(BillText.stage(bill).text, "To approve")
        XCTAssertFalse(BillText.mayDecide(bill))
        XCTAssertNil(BillText.whyNotYou(bill))
        XCTAssertFalse(PayText.summary(bill).contains("step"), PayText.summary(bill))
    }

    // MARK: No euro amount → Pay is not offered, and its button says why

    func test_NULL008_billScreenOffersNoPayWithoutAnAmount() throws {
        var draft = try draftBill()
        draft.stage = .toPay
        XCTAssertEqual(BillText.payOffer(draft), .blocked("Pay opens once the amount is read."))
        XCTAssertEqual(BillText.payOffer(try foreignToPay(rated: false)), .blocked("Pay opens once a euro rate is known."))
        XCTAssertEqual(BillText.payOffer(try foreignToPay(rated: true)), .pay)
        XCTAssertEqual(BillText.payOffer(try PayStubService.bill()), .pay)
        XCTAssertEqual(BillText.payOffer(try draftBill()), PayOffer.none)
    }

    func test_NULL009_payScreenRefusesABillWithNoAmountAndSendsNothing() async throws {
        var noAmount = try PayStubService.bill()
        noAmount.amount = nil
        for (bill, why) in [(try foreignToPay(rated: false), "Pay opens once a euro rate is known."),
                            (noAmount, "Pay opens once the amount is read.")] {
            XCTAssertNotNil(bill.payment, "the preview is kept: only the missing amount blocks Pay")
            try PayStubService.setBill(bill)
            let model = PayModel(billId: bill.billId, client: PayStubService.client())
            await model.load()
            XCTAssertEqual(model.phase, .ready)
            XCTAssertFalse(model.canPay)
            XCTAssertEqual(model.whyNoPay, why)
            let link = await model.pay()
            XCTAssertNil(link)
            XCTAssertEqual(PayStubService.orders.count, 0, "a bill with no euro amount reached the payment route")
            XCTAssertEqual(model.handOff, .none)
        }
        try PayStubService.setBill(try foreignToPay(rated: true))
        let rated = PayModel(billId: PayStubService.billId, client: PayStubService.client())
        await rated.load()
        XCTAssertTrue(rated.canPay)
        XCTAssertNil(rated.whyNoPay)
    }

    // MARK: Correcting: a missing total or due date may be typed in; the currency never changes

    func test_NULL010_aMissingTotalCanBeTypedIn() throws {
        let draft = try draftBill()
        var values = BillCorrection(draft)
        XCTAssertEqual(values.total, "", "a missing total starts empty, never 0.00")
        XCTAssertEqual(values.number, "")
        XCTAssertNil(values.problem, "values still missing are no problem")
        XCTAssertNil(values.body(from: draft), "nothing typed, nothing to send")
        values.total = "812.40"
        let body = try XCTUnwrap(values.body(from: draft))
        XCTAssertEqual(body.total, Money(cents: 81_240, currency: "EUR"))
        XCTAssertNil(body.ownTotal)
        XCTAssertNil(body.number); XCTAssertNil(body.dueOn); XCTAssertNil(body.iban)
        values.total = "abc"
        XCTAssertEqual(values.problem, .total)
    }

    func test_NULL011_aMissingDueDateCanBeTypedIn() throws {
        let draft = try draftBill()
        var values = BillCorrection(draft)
        XCTAssertEqual(values.dueOn, "")
        values.dueOn = "2026-12-31"
        let body = try XCTUnwrap(values.body(from: draft))
        XCTAssertEqual(body.dueOn, "2026-12-31")
        XCTAssertNil(body.total); XCTAssertNil(body.ownTotal)
        values.dueOn = "31/12/2026"
        XCTAssertEqual(values.problem, .dueOn)
        // A due date the bill holds may be changed, never emptied.
        var held = BillCorrection(try BillStubService.bill("getBill.delvaux-camille-step1"))
        held.dueOn = ""
        XCTAssertEqual(held.problem, .dueOn)
    }

    func test_NULL012_aCorrectionNeverChangesTheCurrency() throws {
        for rated in [true, false] {
            let bill = try foreignToPay(rated: rated)
            var values = BillCorrection(bill)
            XCTAssertEqual(values.total, "1180.00", "the total is edited in the bill's own currency")
            XCTAssertEqual(values.totalLabel, "Total in USD")
            XCTAssertNil(values.body(from: bill), "the own amount unchanged is no change")
            values.total = "1200.00"
            let body = try XCTUnwrap(values.body(from: bill))
            XCTAssertNil(body.total, "a euro total on a foreign bill")
            XCTAssertEqual(body.ownTotal, CorrectBillBodyOwnTotal(cents: 120_000, currency: "USD"))
            XCTAssertTrue(values.resetsApprovals(from: bill))
        }
        let euro = try PayStubService.bill()
        var values = BillCorrection(euro)
        XCTAssertEqual(values.totalLabel, "Total in euros")
        values.total = "1100.00"
        let body = try XCTUnwrap(values.body(from: euro))
        XCTAssertEqual(body.total, Money(cents: 110_000, currency: "EUR"))
        XCTAssertNil(body.ownTotal)
    }

    /// The same rule through the generated client: the PATCH a foreign bill's correction sends.
    func test_NULL013_theCorrectionSentForAForeignBillKeepsItsCurrency() async throws {
        var bill = try BillStubService.bill("getBill.delvaux-camille-step1")
        bill.original = BillDetailOriginal(amount: BillDetailOriginalAmount(cents: 176_400, currency: "USD"), rateDate: nil)
        bill.amount = nil
        BillStubService.answers[BillStubService.getPath] = .init(status: 200, body: try BillStubService.encode(bill))
        let model = BillModel(billId: BillStubService.delvaux, client: BillStubService.client())
        await model.load()
        var values = BillCorrection(try XCTUnwrap(model.bill))
        values.total = "1800"
        let saved = await model.correct(try XCTUnwrap(values.body(from: try XCTUnwrap(model.bill))))
        XCTAssertTrue(saved)
        let sent = try XCTUnwrap(BillStubService.requests(BillStubService.correctPath).first?.body)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: sent) as? [String: Any])
        XCTAssertEqual(json.keys.sorted(), ["ownTotal"])
        let own = try XCTUnwrap(json["ownTotal"] as? [String: Any])
        XCTAssertEqual(own["currency"] as? String, "USD")
        XCTAssertEqual(own["cents"] as? Int, 180_000)
    }

    // MARK: A draft's bank account, and the service's answer with nulls

    func test_NULL014_noBankAccountSaysSo() throws {
        let draft = try draftBill()
        XCTAssertEqual(BillText.ibanValue(draft), "No bank account yet")
        var values = BillCorrection(draft)
        XCTAssertEqual(values.iban, "")
        values.iban = "BE34 0019 9471 8821"
        XCTAssertEqual(try XCTUnwrap(values.body(from: draft)).iban, "BE34 0019 9471 8821")
    }

    /// The list answer with a draft and a foreign bill with no rate: it decodes through the generated
    /// client and the cards say what is missing.
    func test_NULL015_theListWithMissingValuesLoads() async throws {
        var list = try BillsStubService.list()
        list.items[0] = try draftRow()
        list.items[1] = try foreignRow(rated: false)
        try BillsStubService.serve(list)
        let json = try XCTUnwrap(BillsStubService.answers["GET /v1/bills"]?.body)
        let text = String(decoding: json, as: UTF8.self)
        XCTAssertTrue(text.contains(#""amount":null"#), "the stub answer carries a null amount")
        let model = BillsModel(entityId: nil, month: nil, client: BillsStubService.client())
        await model.load()
        let labels = model.visibleItems.map(BillsText.cardLabel)
        XCTAssertEqual(labels.count, 4)
        XCTAssertTrue(labels[0].contains("Amount not read yet") && labels[0].hasSuffix("No due date yet"), labels[0])
        XCTAssertTrue(labels[1].contains("1764.00 USD, no euro rate yet"), labels[1])
        XCTAssertFalse(labels.joined().contains("€0.00"))
    }
}

private typealias PayOffer = BillText.PayOffer
