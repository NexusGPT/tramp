import XCTest

/// Driving helpers for the iPhone steps of the 23 version 2 journeys (docs/JOURNEYS.md, "Version 2").
/// One test method per iPhone step, ids P2J-001 to P2J-039 (P2J-STEPS.tsv). Each test starts from the
/// seed checkpoint its row names, arrives by the step's named control, does the step, and asserts
/// the step's "visible result" cell. Every identifier read here is listed in JOURNEYS-V2-PHONE.md.
///
/// The runner (run-v2-phone.sh) passes its settings through xcodebuild's TEST_RUNNER_ prefix:
/// TEST_RUNNER_TRAMP_SESSION_NORA reaches this process as TRAMP_SESSION_NORA.
enum V2 {
    static let timeout: TimeInterval = 15

    /// The people of the version 2 journeys. The runner mints one session per person with
    /// `$TRAMP_SESSION_CMD <name>` against the seeded local service.
    enum Person: String {
        case camille = "CAMILLE"   // member, centre manager of Centre Aurore
        case marc = "MARC"         // finance lead
        case lucas = "LUCAS"       // employee of Centre Lumen (EXP-1)
        case ines = "INES"         // Inès Lambert, employee of Centre Aurore (PAY-1, APP-1)
        case nora = "NORA"         // member, budget owner of Aurore / 6130 Transport (BUD-2)
        case julie = "JULIE"       // member of Centre Lumen (PUR-2)
    }

    /// How the step reaches its first screen.
    enum Arrival {
        /// "opens the app": the app's first screen (Home, version 1's To do widened).
        case app
        /// "notice › …": the app opens the person's newest notice exactly as a tap on its push would
        /// (launch setting TRAMP_UITEST_OPEN_NEWEST_NOTICE=YES; JOURNEYS-V2-PHONE.md "Launch settings").
        case newestNotice
    }

    static func env(_ name: String) -> String? {
        let value = ProcessInfo.processInfo.environment[name]
        return (value?.isEmpty == false) ? value : nil
    }

    /// Opens the app signed in as `person`. `camera` names the shutter's fixture photo and `photoLibrary`
    /// the camera-roll fixture (test builds only). Fails the test, never skips, when a setting is missing.
    static func launch(_ person: Person, arrival: Arrival = .app, camera: String? = nil, photoLibrary: String? = nil,
                       file: StaticString = #filePath, line: UInt = #line) -> XCUIApplication {
        let app = XCUIApplication()
        guard let api = env("TRAMP_API_URL") else {
            XCTFail("TRAMP_API_URL missing: start the steps through ios/TrampUITests/JourneysV2/run-v2-phone.sh",
                    file: file, line: line)
            return app
        }
        guard let token = env("TRAMP_SESSION_\(person.rawValue)") else {
            XCTFail("TRAMP_SESSION_\(person.rawValue) missing: run-v2-phone.sh mints it with TRAMP_SESSION_CMD",
                    file: file, line: line)
            return app
        }
        app.launchEnvironment["TRAMP_API_URL"] = api
        app.launchEnvironment["TRAMP_UITEST_SESSION"] = token
        if let camera { app.launchEnvironment["TRAMP_UITEST_CAMERA_FIXTURE"] = camera }
        if let photoLibrary { app.launchEnvironment["TRAMP_UITEST_PHOTO_LIBRARY_FIXTURE"] = photoLibrary }
        if case .newestNotice = arrival { app.launchEnvironment["TRAMP_UITEST_OPEN_NEWEST_NOTICE"] = "YES" }
        app.launchArguments += ["-TrampUITest", "YES"]
        app.launch()
        return app
    }

    // MARK: elements

    static func el(_ app: XCUIApplication, _ id: String) -> XCUIElement { Journey.el(app, id) }

    static func row(_ app: XCUIApplication, _ id: String, containing text: String) -> XCUIElement {
        Journey.row(app, id, containing: text)
    }

    /// The first element with this identifier whose label contains every one of `texts`.
    static func row(_ app: XCUIApplication, _ id: String, containingAll texts: [String]) -> XCUIElement {
        let preds = [NSPredicate(format: "identifier == %@", id)]
            + texts.map { NSPredicate(format: "label CONTAINS %@", $0) }
        return app.descendants(matching: .any)
            .matching(NSCompoundPredicate(andPredicateWithSubpredicates: preds)).firstMatch
    }

    /// How many elements carry this identifier.
    static func count(_ app: XCUIApplication, _ id: String) -> Int {
        app.descendants(matching: .any).matching(identifier: id).count
    }

    /// The element's accessibility value as text ("done", "pending", "met"): the machine word of a state.
    static func value(_ element: XCUIElement) -> String { (element.value as? String) ?? "" }

    // MARK: waits and checks (each names the step's cell it proves)

    @discardableResult
    static func wait(_ element: XCUIElement, _ what: String, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        Journey.wait(element, what, file: file, line: line)
    }

    static func tap(_ element: XCUIElement, _ what: String, file: StaticString = #filePath, line: UInt = #line) {
        Journey.tap(element, what, file: file, line: line)
    }

    static func screen(_ app: XCUIApplication, _ id: String, _ what: String, file: StaticString = #filePath, line: UInt = #line) {
        Journey.wait(el(app, id), what, file: file, line: line)
    }

    static func expectText(_ element: XCUIElement, _ expected: String, _ what: String,
                           file: StaticString = #filePath, line: UInt = #line) {
        Journey.expectText(element, expected, what, file: file, line: line)
    }

    static func expectContains(_ element: XCUIElement, _ expected: String, _ what: String,
                               file: StaticString = #filePath, line: UInt = #line) {
        Journey.expectContains(element, expected, what, file: file, line: line)
    }

    /// The element's text contains every one of `parts`.
    static func expectContainsAll(_ element: XCUIElement, _ parts: [String], _ what: String,
                                  file: StaticString = #filePath, line: UInt = #line) {
        for part in parts { Journey.expectContains(element, part, what, file: file, line: line) }
    }

    /// The element's text contains at least one of `accepted` (e.g. a minus written − or -).
    static func expectContainsAny(_ element: XCUIElement, _ accepted: [String], _ what: String,
                                  file: StaticString = #filePath, line: UInt = #line) {
        Journey.wait(element, what, file: file, line: line)
        let has = { accepted.contains { Journey.text(element).contains($0) } }
        let deadline = Date().addingTimeInterval(timeout)
        while !has() && Date() < deadline { usleep(200_000) }
        XCTAssertTrue(has(), "\(what): expected one of \(accepted), saw \"\(Journey.text(element))\"", file: file, line: line)
    }

    /// Waits until the element's accessibility value equals `expected` (a state word of the contract).
    static func expectValue(_ element: XCUIElement, _ expected: String, _ what: String,
                            file: StaticString = #filePath, line: UInt = #line) {
        Journey.wait(element, what, file: file, line: line)
        let deadline = Date().addingTimeInterval(timeout)
        while value(element) != expected && Date() < deadline { usleep(200_000) }
        XCTAssertEqual(value(element), expected, "\(what): state", file: file, line: line)
    }

    /// Absence with its positive control: `control` must be on screen, then `gone` must not be.
    static func expectGone(_ gone: XCUIElement, control: XCUIElement, _ what: String,
                           file: StaticString = #filePath, line: UInt = #line) {
        Journey.expectGone(gone, control: control, what, file: file, line: line)
    }

    /// A control that exists but cannot be used (Save while money is left to split).
    static func expectDisabled(_ element: XCUIElement, _ what: String, file: StaticString = #filePath, line: UInt = #line) {
        Journey.wait(element, what, file: file, line: line)
        XCTAssertFalse(element.isEnabled, "\(what): must be disabled", file: file, line: line)
    }

    static func type(_ element: XCUIElement, _ text: String, _ what: String, file: StaticString = #filePath, line: UInt = #line) {
        Journey.tap(element, what, file: file, line: line)
        element.typeText(text)
    }

    /// Clears a field, then types (an amount already filled by the app).
    static func replace(_ element: XCUIElement, with text: String, _ what: String,
                        file: StaticString = #filePath, line: UInt = #line) {
        Journey.tap(element, what, file: file, line: line)
        let current = value(element)   // a field's text is its value; its label is its name
        if !current.isEmpty {
            element.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count))
        }
        element.typeText(text)
    }

    static func shot(_ app: XCUIApplication, _ name: String, in test: XCTestCase) { Journey.shot(app, name, in: test) }

    // MARK: arrivals shared by several steps

    /// Home (version 1's To do, widened): the first screen of the iPhone app.
    static func home(_ app: XCUIApplication, _ who: String, file: StaticString = #filePath, line: UInt = #line) {
        Journey.wait(el(app, "todo.screen"), "Home (\(who))", file: file, line: line)
    }

    /// The first Home row of this To do kind (docs/spec/mobile-app.md 4.2): a row's accessibility value is its kind.
    static func rowOfKind(_ app: XCUIApplication, _ kind: String) -> XCUIElement {
        app.descendants(matching: .any)
            .matching(NSPredicate(format: "identifier == %@ AND value == %@", "todo.row", kind)).firstMatch
    }

    /// Exactly `n` elements carry this identifier with every one of `texts` in their label.
    static func expectEqualCount(_ app: XCUIApplication, _ id: String, containingAll texts: [String], _ n: Int,
                                 _ what: String, file: StaticString = #filePath, line: UInt = #line) {
        let preds = [NSPredicate(format: "identifier == %@", id)] + texts.map { NSPredicate(format: "label CONTAINS %@", $0) }
        let q = app.descendants(matching: .any).matching(NSCompoundPredicate(andPredicateWithSubpredicates: preds))
        XCTAssertEqual(q.count, n, what, file: file, line: line)
    }

    /// Home › the row whose label contains every one of `texts`; the row must exist before the tap.
    static func openHomeRow(_ app: XCUIApplication, _ texts: [String], _ what: String,
                            file: StaticString = #filePath, line: UInt = #line) {
        let r = row(app, "todo.row", containingAll: texts)
        Journey.wait(r, "Home: \(what)", file: file, line: line)
        Journey.tap(r, "Home: \(what)", file: file, line: line)
    }
}
