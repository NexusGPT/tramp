import XCTest
@testable import Tramp

/// PAIDTWICE-060…069: the bar's back and more buttons move the router.
@MainActor
final class PaidTwiceNavigationTests: XCTestCase {
    func test_PAIDTWICE060_backOnTheTabRootReturnsToToDo() {
        let router = Router()
        router.select(.paidTwice)
        PaidTwiceNavigation.back(router)
        XCTAssertEqual(router.tab, .toDo)
    }

    func test_PAIDTWICE061_backAbovePushedScreensPopsOne() {
        let router = Router()
        router.select(.paidTwice)
        router.open(.payment(movementId: "mv_lp20261110"))
        router.open(.payment(movementId: "mv_lp20261112"))
        PaidTwiceNavigation.back(router)
        XCTAssertEqual(router.tab, .paidTwice)
        XCTAssertEqual(router.path(.paidTwice), [.payment(movementId: "mv_lp20261110")])
    }

    func test_PAIDTWICE062_moreOpensThePaymentChosen() {
        let router = Router()
        router.select(.paidTwice)
        PaidTwiceNavigation.openPayment("mv_lp20261112", router)
        XCTAssertEqual(router.path(.paidTwice), [.payment(movementId: "mv_lp20261112")])
    }
}
