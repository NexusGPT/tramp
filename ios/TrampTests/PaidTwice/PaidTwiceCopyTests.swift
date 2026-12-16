import XCTest
@testable import Tramp

/// PAIDTWICE-020…039: the drawn words (mockups/tramp-12-screens.html#zs6) from the example pair.
final class PaidTwiceCopyTests: XCTestCase {
    private var pair: DuplicateView { PaidTwiceStub.aurore[0] }

    func test_PAIDTWICE020_summaryWordsAsDrawn() {
        XCTAssertEqual(PaidTwiceCopy.subtitle(timesPaid: pair.timesPaid, daysApart: pair.daysApart), "Paid 2 times, 2 days apart")
        XCTAssertEqual(PaidTwiceCopy.timesMark(pair.timesPaid), "× 2")
        XCTAssertEqual(EuroParts(cents: pair.amount.cents).full, "€1,881.01")
        XCTAssertEqual(Orb.initials(of: pair.supplier.name), "LP")
    }

    func test_PAIDTWICE021_rowsAsDrawn() {
        let p = pair.payments
        XCTAssertEqual(PaidTwiceCopy.dayAndMonth(p[0].date).day, "10")
        XCTAssertEqual(PaidTwiceCopy.dayAndMonth(p[0].date).month, "Nov")
        XCTAssertEqual(PaidTwiceCopy.dayAndMonth(p[1].date).day, "12")
        XCTAssertEqual(PaidTwiceCopy.rowTitle(p[0]), "09:14 · BNP 2204")
        XCTAssertEqual(PaidTwiceCopy.rowTitle(p[1]), "16:40 · BNP 2204")
        XCTAssertEqual(PaidTwiceCopy.rowDetail(p[0], index: 0, firstHasDocument: true), "Invoice LP-4471 matched")
        XCTAssertEqual(PaidTwiceCopy.rowDetail(p[1], index: 1, firstHasDocument: true), "Same invoice, paid again")
        XCTAssertEqual(PaidTwiceCopy.rowTag(p[0], index: 0), "Matched")
        XCTAssertEqual(PaidTwiceCopy.rowTag(p[1], index: 1), "Second time")
    }

    func test_PAIDTWICE022_sharedAndRefundAsDrawn() {
        XCTAssertEqual(pair.sharedFields.map(PaidTwiceCopy.fieldName), ["Supplier", "Amount", "Reference"])
        XCTAssertEqual(PaidTwiceCopy.refundAmount(PaidTwiceCopy.refundCents(pair)), "€1,881.01 back")
    }

    func test_PAIDTWICE023_edgeWords() {
        XCTAssertEqual(PaidTwiceCopy.subtitle(timesPaid: 2, daysApart: 0), "Paid 2 times, the same day")
        XCTAssertEqual(PaidTwiceCopy.subtitle(timesPaid: 3, daysApart: 1), "Paid 3 times, 1 day apart")
        XCTAssertEqual(PaidTwiceCopy.dayAndMonth("2026-13-40").month, "", "a bad date shows as it came")
        let noTime = DuplicateViewPaymentsItem(movementId: "mv_x00001", date: "2026-11-12", time: nil, accountLabel: "BNP 2204", matched: false)
        XCTAssertEqual(PaidTwiceCopy.rowTitle(noTime), "BNP 2204")
        XCTAssertEqual(PaidTwiceCopy.rowTag(noTime, index: 2), "Third time")
        var three = pair; three.timesPaid = 3
        XCTAssertEqual(PaidTwiceCopy.refundCents(three), 2 * 188_101, "every payment after the first")
    }
}
