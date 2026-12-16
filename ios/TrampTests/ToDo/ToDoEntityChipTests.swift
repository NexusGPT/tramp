import SwiftUI
import XCTest
@testable import Tramp

/// TODO-045…TODO-049: the centre chip and filter follow the contract: shown with two or more entities
/// in scope, never with one. Fixture: getTodo.camille with a second centre (ToDoFixtures.twoCentres).
@MainActor
final class ToDoEntityChipTests: XCTestCase {
    private func load(_ todo: GetTodoResponse) async throws -> ToDoLoader {
        StubProtocol.answer = .json(200, try JSONEncoder().encode(todo))
        let loader = ToDoLoader()
        await loader.load(ToDoFixtures.client())
        return loader
    }

    func test_TODO045_oneCentreShowsNoChip() async throws {
        let loader = try await load(try ToDoFixtures.todo())
        XCTAssertFalse(loader.showsEntities)
    }

    func test_TODO046_twoCentresShowTheChipWithCounts() async throws {
        let loader = try await load(try ToDoFixtures.twoCentres())
        XCTAssertTrue(loader.showsEntities)
        XCTAssertEqual(loader.allEntities.map(\.name), ["Centre Aurore", "Centre Lumen"])
        XCTAssertEqual(loader.countsByEntity, ["ent_aurore01": 4, "ent_lumen001": 2])
        XCTAssertEqual(loader.allCount, 6)
        let filter = filter(loader.allEntities, selected: nil)
        XCTAssertEqual(filter.title(nil), "All centres")
        XCTAssertEqual(filter.title("ent_lumen001"), "Lumen")
    }

    func test_TODO047_pickingACentreAsksForIt() async throws {
        let loader = try await load(try ToDoFixtures.twoCentres())
        await loader.filter("ent_lumen001", api: ToDoFixtures.client())
        XCTAssertEqual(StubProtocol.seen.last?.url?.query, "entityId=ent_lumen001")
        XCTAssertTrue(loader.showsEntities, "the chip stays while one centre is shown")
        await loader.filter(nil, api: ToDoFixtures.client())
        XCTAssertNil(StubProtocol.seen.last?.url?.query)
    }

    func test_TODO048_twoCentresCaptures() throws {
        let todo = try ToDoFixtures.twoCentres()
        let entities = todo.entities
        for (selected, tag) in [(nil, "all"), ("ent_lumen001", "lumen")] as [(String?, String)] {
            for dark in [false, true] {
                let view = ToDoContent(todo: todo, greeting: "Good morning", filter: filter(entities, selected: selected),
                                       actions: ToDoSnapshotTests.actions(todo, offline: false), open: { _ in })
                    .fixedSize(horizontal: false, vertical: true).padding(.top, 54)
                    .frame(width: 390, height: 844, alignment: .top).clipped()
                    .background(TrampScreenBackground())
                try DSRenderer.snapshot(view, name: "todo-two-centres-\(tag)-\(dark ? "dark" : "light")", width: 390, dark: dark)
            }
        }
    }

    private func filter(_ entities: [EntityRef], selected: String?) -> ToDoEntityFilter {
        ToDoEntityFilter(entities: entities, counts: ["ent_aurore01": 4, "ent_lumen001": 2], allCount: 6,
                         selected: selected, kindWord: ("Centre", "Centres"), onSelect: { _ in })
    }
}
