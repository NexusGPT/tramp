import XCTest
@testable import Tramp

/// GROUP-020…039: the model drives the generated client (`getGroup`, `exportMonth`) and keeps its rules.
@MainActor
final class GroupModelTests: XCTestCase {
    override func setUp() { GroupStub.reset() }

    func test_GROUP020_reloadCallsGetGroupWithTheMonth() async {
        GroupStub.answer(200, GroupFixtures.json("getGroup.marc"))
        let m = GroupModel(api: GroupStub.client(), month: "2026-11")
        await m.reload()
        XCTAssertEqual(GroupStub.seen.map { $0.path }, ["/v1/group"])
        XCTAssertEqual(GroupStub.seen.first?.query, "month=2026-11")
        XCTAssertEqual(m.shown?.entities.count, 3)
        XCTAssertEqual(m.load, .idle)
    }

    func test_GROUP021_noMonthSendsNoQuery() async {
        GroupStub.answer(200, GroupFixtures.json("getGroup.marc"))
        let m = GroupModel(api: GroupStub.client(), month: nil)
        await m.reload()
        XCTAssertNil(GroupStub.seen.first?.query)
    }

    func test_GROUP022_oneEntityIsNotShown() async {
        GroupStub.answer(200, GroupFixtures.json("getGroup.alone"))
        let m = GroupModel(api: GroupStub.client(), month: nil)
        await m.reload()
        XCTAssertTrue(m.notShown)
        XCTAssertNil(m.shown)
        XCTAssertTrue(m.rows.isEmpty)
    }

    func test_GROUP023_notBuiltShowsTheContractWording() async {
        let m = GroupModel(api: GroupStub.client(), month: nil)
        await m.reload()
        XCTAssertEqual(m.errorText, ErrorWording.text(for: "not_built"))
    }

    func test_GROUP024_failedReloadKeepsTheGroupOnScreen() async {
        let m = GroupModel(api: GroupStub.client(), month: nil, data: GroupFixtures.marc)
        await m.reload()
        XCTAssertNotNil(m.errorText)
        XCTAssertEqual(m.shown?.entities.count, 3, "never blank what was shown")
    }

    func test_GROUP025_rowsByLateItemsThenByAmount() {
        let m = GroupModel(api: GroupStub.client(), month: nil, data: GroupFixtures.marc)
        XCTAssertEqual(m.rows.map(\.entity.name), ["Centre Aurore", "Centre Lumen", "Centre Cobalt"])
        var s = GroupFixtures.shown
        s.entities[2].waiting.lateCount = 5
        let m2 = GroupModel(api: GroupStub.client(), month: nil, data: .shown(s))
        XCTAssertEqual(m2.rows.first?.entity.name, "Centre Cobalt")
        m2.toggleOrder()
        XCTAssertEqual(m2.order, .amount)
        XCTAssertEqual(m2.rows.first?.entity.name, "Centre Aurore")
        m2.toggleOrder()
        XCTAssertEqual(m2.order, .late)
    }

    func test_GROUP026_downloadCallsExportMonthForTheShownMonth() async {
        GroupStub.answer(200, GroupFixtures.exportJSON)
        let m = GroupModel(api: GroupStub.client(), month: nil, data: GroupFixtures.marc)
        let url = await m.download(EntityRef(id: "ent_aurore01", name: "Centre Aurore"))
        XCTAssertEqual(GroupStub.seen.map { $0.path }, ["/v1/entities/ent_aurore01/exports/2026-11"])
        XCTAssertEqual(url?.lastPathComponent, "ent_aurore01-2026-11.zip")
        guard case .ready(let entity, _, let documents, let rows) = m.export else { return XCTFail("\(m.export)") }
        XCTAssertEqual(entity, "Centre Aurore")
        XCTAssertEqual(documents, 60)
        XCTAssertEqual(rows, 64)
    }

    func test_GROUP027_downloadFailureSaysWhy() async {
        let m = GroupModel(api: GroupStub.client(), month: nil, data: GroupFixtures.marc)
        let url = await m.download(EntityRef(id: "ent_lumen001", name: "Centre Lumen"))
        XCTAssertNil(url)
        XCTAssertEqual(m.export, .failed(entity: "Centre Lumen", text: ErrorWording.text(for: "not_built")))
    }

    func test_GROUP028_secondDownloadTapWhileWorkingSendsNothing() async {
        GroupStub.answer(200, GroupFixtures.exportJSON, delay: 0.3)
        let m = GroupModel(api: GroupStub.client(), month: nil, data: GroupFixtures.marc)
        let e = EntityRef(id: "ent_aurore01", name: "Centre Aurore")
        async let first = m.download(e)
        try? await Task.sleep(nanoseconds: 50_000_000)
        let second = await m.download(e)
        _ = await first
        XCTAssertNil(second)
        XCTAssertEqual(GroupStub.seen.count, 1, "one tap, one request")
    }

    func test_GROUP029_noDownloadBeforeTheGroupLoaded() async {
        let m = GroupModel(api: GroupStub.client(), month: nil)
        let url = await m.download(EntityRef(id: "ent_aurore01", name: "Centre Aurore"))
        XCTAssertNil(url)
        XCTAssertTrue(GroupStub.seen.isEmpty)
    }

    /// A centre keeps its bar colour on its ring whatever the row order (lead, 15 Dec).
    func test_GROUP031_ringColourFollowsTheBarNotTheRowOrder() {
        let s = GroupFixtures.shown
        XCTAssertEqual(GroupPalette.color(of: "ent_aurore01", in: s), TrampColor.cyanDeep)
        XCTAssertEqual(GroupPalette.color(of: "ent_lumen001", in: s), TrampColor.violet)
        XCTAssertEqual(GroupPalette.color(of: "ent_cobalt01", in: s), TrampColor.ok)
        let m = GroupModel(api: GroupStub.client(), month: nil, data: .shown(s))
        m.toggleOrder()
        XCTAssertEqual(GroupPalette.color(of: m.rows[2].entity.id, in: s), TrampColor.ok)
    }

    func test_GROUP030_lateAnswerToAnOlderReloadIsDropped() async {
        GroupStub.answer(200, GroupFixtures.json("getGroup.alone"), delay: 0.4)
        GroupStub.answer(200, GroupFixtures.json("getGroup.marc"))
        let m = GroupModel(api: GroupStub.client(), month: nil)
        async let slow: Void = m.reload()
        try? await Task.sleep(nanoseconds: 100_000_000)
        await m.reload()
        await slow
        XCTAssertNotNil(m.shown, "the older 'alone' answer must not overwrite the newer group")
    }
}
