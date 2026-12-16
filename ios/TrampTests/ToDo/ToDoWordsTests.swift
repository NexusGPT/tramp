import XCTest
@testable import Tramp

/// TODO-001…TODO-019: the words and values To do shows, from the contract's example (getTodo.camille).
final class ToDoWordsTests: XCTestCase {
    func test_TODO001_headerAndWaiting() throws {
        let t = try ToDoFixtures.todo()
        XCTAssertEqual(ToDoText.firstName(t.person.name), "Camille")
        XCTAssertEqual(ToDoText.greeting(hour: 8), "Good morning")
        XCTAssertEqual(ToDoText.greeting(hour: 12), "Good afternoon")
        XCTAssertEqual(ToDoText.greeting(hour: 18), "Good evening")
        XCTAssertEqual(ToDoText.itemCount(t.waiting.count), "6 items")
        XCTAssertEqual(ToDoText.itemCount(1), "1 item")
        XCTAssertEqual(EuroParts(cents: t.waiting.total.cents).full, "€7,706.13")
        XCTAssertEqual(ToDoText.late(t.waiting.lateCount), "2 late")
        XCTAssertNil(ToDoText.late(0))
        XCTAssertEqual(ToDoText.oldest(paidOn: t.waiting.oldestPaidOn, today: t.today), "oldest paid 17 Oct, 31 days ago")
        XCTAssertNil(ToDoText.oldest(paidOn: nil, today: t.today))
    }

    func test_TODO002_firstRowIsGarageNordique31DaysLate() throws {
        let rows = try ToDoFixtures.todo().items.map(ToDoRowModel.init)
        XCTAssertEqual(rows.first?.title, "Garage Nordique")
        XCTAssertEqual(rows.first?.detail, "Add a document · Paid 17 Oct")
        XCTAssertEqual(rows.first?.status, "31 days late")
        XCTAssertEqual(rows.first?.route, .payment(movementId: "mv_gn20261017"))
        let label = try XCTUnwrap(rows.first?.accessibilityLabel)
        XCTAssertTrue(label.contains("Garage Nordique") && label.contains("31 days late") && label.contains("€1,731.40"), label)
        XCTAssertEqual(rows.map(\.title), ["Garage Nordique", "Cabinet Alpha", "Studio Quartz Architecture & Intérieur",
                                           "Delvaux Transport & Logistique BVBA", "Lumiere Print BV", "Hendrickx Print"])
    }

    func test_TODO003_eachKindOpensItsScreen() throws {
        let rows = try ToDoFixtures.todo().items.map(ToDoRowModel.init)
        XCTAssertEqual(rows[3].route, .bill(billId: "bill_dt2026118"))
        XCTAssertEqual(rows[3].status, "Step 1 of 2")
        XCTAssertEqual(rows[4].route, .paidTwice(entityId: "ent_aurore01"))
        XCTAssertEqual(rows[5].route, .payment(movementId: "mv_hp20261102"))
        XCTAssertEqual(rows[2].status, "13 days left")
    }

    func test_TODO004_fourStageCardsInContractOrder() throws {
        let t = try ToDoFixtures.todo()
        let cards = t.cards.map { ToDoCardModel($0, items: t.items) }
        XCTAssertEqual(cards.map(\.title), ["Documents", "Bills", "Paid twice", "Pairs"])
        XCTAssertEqual(cards.map { EuroParts(cents: $0.cents).full }, ["€3,216.34", "€1,633.46", "€1,881.01", "€975.32"])
        XCTAssertEqual(cards[0].subtitle, "3 payments with no receipt")
        XCTAssertEqual(cards[0].footLeft, "2 late")
        XCTAssertEqual(cards[0].footRight, "of 3")
        XCTAssertEqual(cards[1].subtitle, "Delvaux Transport & Logistique BVBA, due 12 Dec")
        XCTAssertEqual(cards[1].footLeft, "Step 1 of 2")
        XCTAssertEqual(cards[2].subtitle, "Lumiere Print BV, same reference")
        XCTAssertEqual(cards[2].footRight, "12 Nov")
        XCTAssertEqual(cards[3].subtitle, "Hendrickx Print, similar name")
        XCTAssertEqual(cards[3].footRight, "2 Nov")
        XCTAssertEqual(cards[0].route, .payment(movementId: "mv_gn20261017"))
        XCTAssertEqual(cards[1].route, ShellTab.bills.root)
    }

    func test_TODO005_matchedCardUsesTheMonth() throws {
        let share = try ToDoFixtures.todo().matched
        XCTAssertEqual(ToDoText.matchedLine(share).lead, "60 of 64 payments matched.")
        XCTAssertEqual(ToDoText.matchedLine(share).need, "4 need you.")
        let foot = ToDoText.matchedFoot(share)
        XCTAssertEqual(foot.figure, "94%")
        XCTAssertEqual(foot.period, "1 – 30 Nov")
        XCTAssertEqual(ToDoText.matchedFoot(MatchedShare(month: "2026-11", matched: 0, total: 0, percent: nil)).figure, "")
    }

    func test_TODO006_quickActionsTargetTheFirstDocument() throws {
        XCTAssertEqual(ToDoActionTarget.firstDocument(try ToDoFixtures.todo().items), "mv_gn20261017")
        XCTAssertNil(ToDoActionTarget.firstDocument([]))
    }

    func test_TODO007_boundaries() {
        XCTAssertEqual(ToDoText.shortDate("2026-13-01"), "2026-13-01")
        XCTAssertEqual(ToDoText.shortDate("garbage"), "garbage")
        XCTAssertEqual(ToDoText.monthSpan("2028-02"), "1 – 29 Feb")
        XCTAssertEqual(ToDoText.shortEntity("Centre Aurore", kindWord: "Centre"), "Aurore")
        XCTAssertEqual(ToDoText.shortEntity("Centre", kindWord: "Centre"), "Centre")
        XCTAssertEqual(ToDoText.oldest(paidOn: "2026-11-16", today: "2026-11-17"), "oldest paid 16 Nov, yesterday")
    }
}
