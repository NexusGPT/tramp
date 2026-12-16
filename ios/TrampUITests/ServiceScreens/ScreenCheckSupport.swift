import XCTest

/// Helpers for the screen checks that waited on the service (journeys/screens.sh runs them, one class per
/// check, each on a fresh seed). They reuse the journey helpers of Journeys/JourneySupport.swift.
enum ScreenCheck {
    /// The test address journeys/screens.sh plants the sign-in code for (never a real mailbox: the sender is the sink).
    static let signUpEmail = "test.signup@journeys.example"
    /// The code journeys/screens.sh writes into the service's code table for that address while the check runs.
    static let signUpCode = "246810"

    /// Opens the app with no session (journeys/screens.sh uninstalled it first, so the Keychain is empty).
    static func launchSignedOut() -> XCUIApplication {
        let app = XCUIApplication()
        if let api = Journey.env("TRAMP_API_URL") { app.launchEnvironment["TRAMP_API_URL"] = api }
        app.launchArguments += ["-TrampUITest", "YES"]
        app.launch()
        return app
    }

    /// A place of the navigation pill, or behind its More slot.
    static func open(_ app: XCUIApplication, _ navID: String, file: StaticString = #filePath, line: UInt = #line) {
        let direct = Journey.el(app, navID)
        if direct.waitForExistence(timeout: 3), direct.isHittable {
            direct.tap()
            return
        }
        Journey.tap(Journey.el(app, "nav.more"), "Navigation: More", file: file, line: line)
        Journey.tap(Journey.el(app, navID), "Navigation: \(navID)", file: file, line: line)
    }

    /// Types into a field found by identifier (a text field, or the element wrapping one).
    static func type(_ app: XCUIApplication, _ id: String, _ text: String, file: StaticString = #filePath, line: UInt = #line) {
        let field = app.textFields.matching(identifier: id).firstMatch
        let target = field.waitForExistence(timeout: 3) ? field : Journey.el(app, id)
        Journey.tap(target, "field \(id)", file: file, line: line)
        target.typeText(text)
    }
}
