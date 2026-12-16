import XCTest
@testable import Tramp

/// RULES-060…069: the back button moves the router.
@MainActor
final class RulesPeopleNavigationTests: XCTestCase {
    func test_RULES060_backOnTheTabRootReturnsToToDo() {
        let router = Router()
        router.select(.rules)
        RulesPeopleNavigation.back(router)
        XCTAssertEqual(router.tab, .toDo)
    }

    func test_RULES061_backAbovePushedScreensPopsOne() {
        let router = Router()
        router.select(.rules)
        router.open(.rulesPeople(entityId: "ent_lumen001"))
        RulesPeopleNavigation.back(router)
        XCTAssertEqual(router.tab, .rules)
        XCTAssertTrue(router.path(.rules).isEmpty)
    }
}
