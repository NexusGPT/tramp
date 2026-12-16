import XCTest

/// Shared driving helpers for the three signed journeys (docs/JOURNEYS.md).
/// Every identifier used here is listed in journeys/cases/J<n>.md, which the screen builders match.
///
/// The test runner receives its settings from journeys/run.sh through xcodebuild's
/// TEST_RUNNER_ prefix (TEST_RUNNER_TRAMP_API_URL reaches this process as TRAMP_API_URL).
enum Journey {
    static let timeout: TimeInterval = 15

    /// Who the app opens as. run.sh mints one session per person against the seeded local service.
    enum Person: String {
        case camille = "CAMILLE"
        case marc = "MARC"
    }

    static func env(_ name: String) -> String? {
        let value = ProcessInfo.processInfo.environment[name]
        return (value?.isEmpty == false) ? value : nil
    }

    /// Opens the app signed in as `person`, pointed at the seeded local service.
    /// Fails the test (never skips) when run.sh did not provide a setting.
    static func launch(as person: Person, file: StaticString = #filePath, line: UInt = #line) -> XCUIApplication {
        let app = XCUIApplication()
        guard let api = env("TRAMP_API_URL") else {
            XCTFail("TRAMP_API_URL missing: start the journeys through journeys/run.sh", file: file, line: line)
            return app
        }
        guard let token = env("TRAMP_SESSION_\(person.rawValue)") else {
            XCTFail("TRAMP_SESSION_\(person.rawValue) missing: run.sh mints it with TRAMP_SESSION_CMD", file: file, line: line)
            return app
        }
        app.launchEnvironment["TRAMP_API_URL"] = api
        app.launchEnvironment["TRAMP_UITEST_SESSION"] = token
        app.launchEnvironment["TRAMP_UITEST_CAMERA_FIXTURE"] = "garage-nordique-invoice"
        app.launchArguments += ["-TrampUITest", "YES"]
        app.launch()
        return app
    }

    /// The element with this accessibility identifier, of any type.
    static func el(_ app: XCUIApplication, _ id: String) -> XCUIElement {
        app.descendants(matching: .any).matching(identifier: id).firstMatch
    }

    /// The first element with this identifier whose accessibility label contains `text`.
    static func row(_ app: XCUIApplication, _ id: String, containing text: String) -> XCUIElement {
        app.descendants(matching: .any)
            .matching(NSPredicate(format: "identifier == %@ AND label CONTAINS %@", id, text))
            .firstMatch
    }

    /// Waits for the element; fails with the identifier named when it never appears.
    @discardableResult
    static func wait(_ element: XCUIElement, _ what: String, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        if !element.waitForExistence(timeout: timeout) {
            XCTFail("never appeared: \(what)", file: file, line: line)
        }
        return element
    }

    /// The visible text of an element: its label, else its value.
    static func text(_ element: XCUIElement) -> String {
        if !element.label.isEmpty { return element.label }
        return (element.value as? String) ?? ""
    }

    /// Waits until the element's text equals `expected` exactly (the text is live data, so it may load late).
    static func expectText(_ element: XCUIElement, _ expected: String, _ what: String,
                           file: StaticString = #filePath, line: UInt = #line) {
        wait(element, what, file: file, line: line)
        let deadline = Date().addingTimeInterval(timeout)
        while text(element) != expected && Date() < deadline { usleep(200_000) }
        XCTAssertEqual(text(element), expected, what, file: file, line: line)
    }

    /// Waits until the element's text contains `expected`.
    static func expectContains(_ element: XCUIElement, _ expected: String, _ what: String,
                               file: StaticString = #filePath, line: UInt = #line) {
        wait(element, what, file: file, line: line)
        let deadline = Date().addingTimeInterval(timeout)
        while !text(element).contains(expected) && Date() < deadline { usleep(200_000) }
        XCTAssertTrue(text(element).contains(expected),
                      "\(what): expected to contain \"\(expected)\", saw \"\(text(element))\"", file: file, line: line)
    }

    /// Absence with its positive control: `control` must be on screen, then `gone` must not be.
    static func expectGone(_ gone: XCUIElement, control: XCUIElement, _ what: String,
                           file: StaticString = #filePath, line: UInt = #line) {
        wait(control, "positive control for: \(what)", file: file, line: line)
        let deadline = Date().addingTimeInterval(timeout)
        while gone.exists && Date() < deadline { usleep(200_000) }
        XCTAssertFalse(gone.exists, what, file: file, line: line)
    }

    static func tap(_ element: XCUIElement, _ what: String, file: StaticString = #filePath, line: UInt = #line) {
        wait(element, what, file: file, line: line)
        reveal(element)
        XCTAssertTrue(element.isHittable, "not tappable: \(what)", file: file, line: line)
        element.tap()
    }

    /// Step 1 of every journey: To do as seeded on 17 Nov 2026.
    static func expectSeededToDo(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        wait(el(app, "todo.screen"), "To do screen", file: file, line: line)
        expectContains(el(app, "todo.waitingCount"), "6 items", "To do: items waiting", file: file, line: line)
        expectText(el(app, "todo.waitingTotal"), "€7,706.13", "To do: amount waiting", file: file, line: line)
    }

    /// To do → the Garage Nordique row (paid 17 Oct, 31 days late).
    static func garageNordiqueRow(_ app: XCUIApplication) -> XCUIElement {
        row(app, "todo.row", containing: "Garage Nordique")
    }

    /// Step 2 of journeys 1 and 2: the Payment camera for Garage Nordique.
    static func openGarageNordiquePayment(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        let gn = garageNordiqueRow(app)
        expectContains(gn, "31 days late", "To do: Garage Nordique row", file: file, line: line)
        tap(gn, "To do: Garage Nordique row", file: file, line: line)
        wait(el(app, "payment.screen"), "Payment camera screen", file: file, line: line)
        expectText(el(app, "payment.card.supplier"), "Garage Nordique", "Payment card: supplier", file: file, line: line)
        expectText(el(app, "payment.card.amount"), "€1,731.40", "Payment card: amount", file: file, line: line)
        expectContains(el(app, "payment.card.state"), "31 days late", "Payment card: state", file: file, line: line)
        expectContains(el(app, "payment.chase"), "Before it goes to Marc", "Payment card: chase state", file: file, line: line)
    }

    /// To do → Pay a bill → Bills → Delvaux → Bill.
    static func openDelvauxBill(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        tap(el(app, "todo.action.payBill"), "To do: Pay a bill", file: file, line: line)
        wait(el(app, "bills.screen"), "Bills screen", file: file, line: line)
        let delvaux = row(app, "bills.row", containing: "Delvaux")
        wait(delvaux, "Bills: Delvaux row", file: file, line: line)
        tap(delvaux, "Bills: Delvaux row", file: file, line: line)
        wait(el(app, "bill.screen"), "Bill screen", file: file, line: line)
        expectText(el(app, "bill.supplier"), "Delvaux Transport & Logistique BVBA", "Bill: supplier", file: file, line: line)
        expectText(el(app, "bill.amount"), "€1,633.46", "Bill: amount", file: file, line: line)
    }
}
