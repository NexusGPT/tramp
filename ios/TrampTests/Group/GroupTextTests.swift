import XCTest
@testable import Tramp

/// GROUP-001…019: the words of Group, from the contract example (mockup #zs11, re-dated per DIGEST trap 10).
final class GroupTextTests: XCTestCase {
    private var rows: [GetGroupResponseShownEntitiesItem] { GroupFixtures.shown.entities }

    func test_GROUP001_exampleDecodesAsShownWithThreeCentres() {
        XCTAssertEqual(rows.map(\.entity.name), ["Centre Aurore", "Centre Lumen", "Centre Cobalt"])
        XCTAssertEqual(GroupFixtures.shown.waiting.total.cents, 1_070_613)
    }

    func test_GROUP002_percentsAreTheDrawnOnes() {
        XCTAssertEqual(rows.map(\.matched.percent), [94, 97, 99])
        XCTAssertEqual(rows.map(\.shareOfWaitingPercent), [72, 20, 8])
    }

    func test_GROUP003_detailLines() {
        XCTAssertEqual(rows.map(GroupText.detail), ["Camille · 6 items · 1 paid twice",
                                                     "Sofia · bank link ends 22 Nov", "Yann · 2 items"])
    }

    func test_GROUP004_tags() {
        XCTAssertEqual(rows.map { GroupText.tag($0).text }, ["2 late", "Renew", "On time"])
        XCTAssertEqual(rows.map { GroupText.tag($0).kind }, [.late, .renew, .onTime])
    }

    func test_GROUP005_wholeEurosInRows() {
        XCTAssertEqual(rows.map { EuroParts(cents: $0.waiting.total.cents).whole }, ["€7,706", "€2,140", "€860"])
    }

    func test_GROUP006_heroLabelUsesTheOrganisationsWord() {
        XCTAssertEqual(GroupText.waitingLabel(entities: 3, plural: "Centres", singular: "Centre"), "Waiting in 3 centres")
        XCTAssertEqual(GroupText.waitingLabel(entities: 2, plural: nil, singular: nil), "Waiting in 2 entities")
        XCTAssertEqual(GroupText.items(1), "1 item")
        XCTAssertEqual(GroupText.items(11), "11 items")
    }

    func test_GROUP007_shortNamesForTheLegend() {
        XCTAssertEqual(GroupText.shortName("Centre Aurore", kindWord: "Centre"), "Aurore")
        XCTAssertEqual(GroupText.shortName("Centre", kindWord: "Centre"), "Centre")
        XCTAssertEqual(GroupText.shortName("Garage Nord", kindWord: "Centre"), "Garage Nord")
        XCTAssertEqual(GroupText.shortName("centre lumen", kindWord: "Centre"), "lumen")
    }

    func test_GROUP008_monthsAndDays() {
        XCTAssertEqual(GroupText.monthName("2026-11"), "November")
        XCTAssertEqual(GroupText.monthName("2026-13"), "2026-13")
        XCTAssertEqual(GroupText.day("2026-11-22"), "22 Nov")
        XCTAssertEqual(GroupText.day("bad"), "bad")
    }

    func test_GROUP009_alertWording() {
        typealias A = GetGroupResponseShownEntitiesItemConnectionAlert
        XCTAssertEqual(GroupText.alert(A(kind: .bank, state: .expired, on: "2026-11-02")), "bank link ended 2 Nov")
        XCTAssertEqual(GroupText.alert(A(kind: .mailbox, state: .notConnected, on: nil)), "mailbox not connected")
        XCTAssertEqual(GroupText.alert(A(kind: .mailbox, state: .endsSoon, on: nil)), "mailbox link ends soon")
    }

    func test_GROUP010_notConnectedAsksToConnect() {
        var r = rows[2]
        r.connectionAlert = .init(kind: .mailbox, state: .notConnected, on: nil)
        XCTAssertEqual(GroupText.tag(r).text, "Connect")
    }

    func test_GROUP011_lateOutranksAnAlertInTheTag() {
        var r = rows[0]
        r.connectionAlert = .init(kind: .bank, state: .endsSoon, on: "2026-11-22")
        XCTAssertEqual(GroupText.tag(r).text, "2 late")
        XCTAssertEqual(GroupText.detail(r), "Camille · bank link ends 22 Nov")
    }

    func test_GROUP012_morePeopleAndNoPeople() {
        var r = rows[1]
        r.people.append(PersonRef(id: "per_extra0001", name: "Bénédicte V", initials: "BV"))
        XCTAssertTrue(GroupText.detail(r).hasPrefix("Sofia +1 · "))
        r.people = []
        XCTAssertEqual(GroupText.detail(r), "bank link ends 22 Nov")
    }

    func test_GROUP013_rowLabelCarriesTheWholeAmount() {
        XCTAssertEqual(GroupText.rowLabel(rows[0]),
                       "Centre Aurore, 94% matched, Camille · 6 items · 1 paid twice, €7,706.13, 2 late")
    }

    func test_GROUP014_roleWords() {
        XCTAssertEqual(GroupText.role(GroupFixtures.me.access), "Parent finance")
        XCTAssertEqual(GroupText.firstName(GroupFixtures.me.person.name), "Marc")
    }

    /// Acceptance: signed in to the one-person company there is no Group entry in the menu.
    func test_GROUP016_oneCompanyHasNoGroupEntry() throws {
        let alone = try JSONDecoder().decode(Me.self, from: GroupFixtures.example("getMe.alone"))
        XCTAssertFalse(alone.groupShown)
        XCTAssertFalse(ShellTab.more(groupShown: alone.groupShown).contains(.group))
        XCTAssertTrue(ShellTab.more(groupShown: GroupFixtures.me.groupShown).contains(.group))
    }

    func test_GROUP015_longNamesAreFortyCharacters() {
        XCTAssertEqual(GroupFixtures.longNames.map(\.count), [40, 40, 40])
    }
}
