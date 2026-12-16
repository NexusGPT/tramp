import XCTest
@testable import Tramp

/// MATCHED-001…019: the drawn copy and values of mockups/tramp-12-screens.html#zs7, computed from the
/// contract example with today = 17 Nov 2026 (docs/JOURNEYS.md: the demo's today stays 17 Nov 2026).
final class MatchedRulesTests: XCTestCase {
    private let r = MatchedFixtures.november
    private let today = MatchedFixtures.today

    private func row(_ id: String) -> MovementRow { r.items.first { $0.movementId == id }! }
    private func text(_ id: String) -> MatchedRowText { MatchedRules.text(for: row(id), today: today) }

    func test_MATCHED001_ringValuesAsDrawn() {
        XCTAssertEqual(r.matched.percent, 94)
        XCTAssertEqual(r.matched.matched, 60)
        XCTAssertEqual(r.matched.total, 64)
        XCTAssertEqual(r.entity?.name, "Centre Aurore")
        XCTAssertEqual(MatchedDates.monthName(r.month), "November")
    }

    func test_MATCHED002_chipsLateFirstThenByDate_wholeEuros() {
        let chips = MatchedFilter.chips(r, today: today)
        XCTAssertEqual(chips.map { "\($0.label) \($0.amount)" }, ["10 Nov €1,881", "4 Nov €214", "26 Nov €1,092"])
        XCTAssertEqual(chips.map(\.late), [true, false, false])
    }

    func test_MATCHED003_rowCopyAsDrawn() {
        XCTAssertEqual(text("mv_eb20261126"), MatchedRowText(detail: "Asked today", tag: "Waiting", tone: .waiting))
        XCTAssertEqual(text("mv_po20261125"), MatchedRowText(detail: "Found in mailbox", tag: "Matched", tone: .plain))
        XCTAssertEqual(text("mv_bl20261124"), MatchedRowText(detail: "Photo by Camille", tag: "Matched", tone: .plain))
        XCTAssertEqual(text("mv_ca20261121").detail, "Found in mailbox")
        XCTAssertEqual(text("mv_lp20261110"), MatchedRowText(detail: "Paid twice · no invoice after 7 days", tag: "Late", tone: .late))
        let fourth = r.items.first { $0.date == "2026-11-04" }!
        XCTAssertEqual(MatchedRules.text(for: fourth, today: today).detail, "Asked 5 Nov · reminded twice")
    }

    func test_MATCHED004_weekdaysAndDays() {
        XCTAssertEqual(MatchedDates.weekday("2026-11-26"), "Thu")
        XCTAssertEqual(MatchedDates.weekday("2026-11-10"), "Tue")
        XCTAssertEqual(MatchedDates.weekday("2026-11-04"), "Wed")
        XCTAssertEqual(MatchedDates.dayNumber("2026-11-04"), "4")
        XCTAssertEqual(MatchedDates.days(from: "2026-11-10", to: "2026-11-17"), 7)
    }

    func test_MATCHED005_listIsNewestFirstAndComplete() {
        XCTAssertEqual(r.items.map(\.date), r.items.map(\.date).sorted(by: >))
        XCTAssertEqual(MatchedFilter.rows(r.items, day: nil, query: "", today: today).count, r.items.count)
    }

    func test_MATCHED006_dayChipFiltersToItsDay() {
        let rows = MatchedFilter.rows(r.items, day: "2026-11-10", query: "", today: today)
        XCTAssertEqual(rows.map(\.movementId), ["mv_lp20261110"])
    }

    func test_MATCHED007_searchIgnoresCaseAndAccents_everyWordMustMatch() {
        XCTAssertEqual(MatchedFilter.rows(r.items, day: nil, query: "LUMIERE", today: today).count, 2)
        XCTAssertEqual(MatchedFilter.rows(r.items, day: nil, query: "lumière print", today: today).count, 2)
        XCTAssertEqual(MatchedFilter.rows(r.items, day: nil, query: "brasserie waiting", today: today).count, 1)
        XCTAssertEqual(MatchedFilter.rows(r.items, day: nil, query: "nobody-like-this", today: today).count, 0)
    }

    func test_MATCHED008_searchFindsInvoiceAmountAndDate() {
        XCTAssertEqual(MatchedFilter.rows(r.items, day: nil, query: "INV-2291", today: today).map(\.counterparty),
                       ["Cabinet Alpha Expertise Comptable SPRL"])
        XCTAssertEqual(MatchedFilter.rows(r.items, day: nil, query: "1092.18", today: today).count, 1)
        XCTAssertEqual(MatchedFilter.rows(r.items, day: nil, query: "€1,881.01", today: today).count, 2)
        XCTAssertEqual(MatchedFilter.rows(r.items, day: nil, query: "26 nov", today: today).count, 1)
    }

    func test_MATCHED009_searchAndChipCombine() {
        XCTAssertEqual(MatchedFilter.rows(r.items, day: "2026-11-04", query: "lumiere", today: today).count, 0)
        XCTAssertEqual(MatchedFilter.rows(r.items, day: "2026-11-04", query: "brasserie", today: today).count, 1)
    }

    func test_MATCHED010_remindedWordsAndBoundaries() {
        XCTAssertNil(MatchedRules.reminded(0))
        XCTAssertEqual(MatchedRules.reminded(1), "reminded once")
        XCTAssertEqual(MatchedRules.reminded(5), "reminded 5 times")
        var p = row("mv_lp20261110"); p.date = today
        XCTAssertEqual(MatchedRules.text(for: p, today: today).detail, "Paid twice")
        p.date = "2026-11-16"
        XCTAssertEqual(MatchedRules.text(for: p, today: today).detail, "Paid twice · no invoice after 1 day")
    }

    func test_MATCHED011_everyStateHasWordsNotOnlyColour() {
        for state in MovementState.allCases {
            var p = row("mv_eb20261126"); p.state = state
            let t = MatchedRules.text(for: p, today: today)
            XCTAssertFalse(t.detail.isEmpty, "\(state)"); XCTAssertFalse(t.tag.isEmpty, "\(state)")
        }
    }

    func test_MATCHED012_monthPickerTwelveMonthsAcrossTheYear() {
        let months = MatchedDates.months(endingAt: "2026-02")
        XCTAssertEqual(months.count, 12)
        XCTAssertEqual(Array(months.prefix(3)), ["2026-02", "2026-01", "2025-12"])
        XCTAssertEqual(months.last, "2025-03")
        XCTAssertEqual(MatchedDates.monthName("2025-12", withYear: true), "December 2025")
    }

    func test_MATCHED013_wholeEurosDropsCents() {
        XCTAssertEqual(MatchedFilter.wholeEuros(21460), "€214")
        XCTAssertEqual(MatchedFilter.wholeEuros(99), "€0")
        XCTAssertEqual(MatchedFilter.wholeEuros(123_456_789), "€1,234,567")
    }

    func test_MATCHED014_matchedSourceWords() {
        var p = row("mv_bl20261124")
        p.matchSource = .upload
        XCTAssertEqual(MatchedRules.matchedDetail(p), "File by Camille")
        p.matchSource = .tramp
        XCTAssertEqual(MatchedRules.matchedDetail(p), "Invoice BL-5530")
        p.matchSource = .photo; p.matchedBy = nil
        XCTAssertEqual(MatchedRules.matchedDetail(p), "Photo")
    }
}
