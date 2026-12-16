import XCTest

/// The review round's step driver (journeys/review/drive.sh). It runs a JSON list of steps against the app on a
/// seat's own simulator and service, and after every step saves a screenshot and the screen's accessibility tree
/// (identifiers, labels, values, frames) to the output folder. It never fails on a missing element: a step that
/// cannot act is written down as `MISS` in steps.log and the run goes on, because a reviewer wants the evidence.
///
/// Settings arrive through xcodebuild's TEST_RUNNER_ prefix:
/// TRAMP_REVIEW_STEPS (the JSON file), TRAMP_REVIEW_OUT (the folder), TRAMP_API_URL,
/// TRAMP_SESSION_<ROLE> (CAMILLE, MARC, SOFIA, ACCOUNTANT, ...).
final class ReviewDriver: XCTestCase {
    private var app = XCUIApplication()
    private var out: URL!
    private var index = 0
    private var log: [String] = []

    override func setUp() {
        continueAfterFailure = true
    }

    func testRunSteps() throws {
        let env = ProcessInfo.processInfo.environment
        guard let stepsPath = env["TRAMP_REVIEW_STEPS"], let outPath = env["TRAMP_REVIEW_OUT"] else {
            XCTFail("TRAMP_REVIEW_STEPS / TRAMP_REVIEW_OUT missing: start through journeys/review/drive.sh")
            return
        }
        out = URL(fileURLWithPath: outPath, isDirectory: true)
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        let data = try Data(contentsOf: URL(fileURLWithPath: stepsPath))
        guard let steps = try JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            XCTFail("the steps file is not a JSON list of objects")
            return
        }
        for step in steps { run(step, env: env) }
        flushLog()
    }

    // MARK: steps

    private func run(_ step: [String: Any], env: [String: String]) {
        let action = (step["do"] as? String) ?? ""
        var note = "OK"
        switch action {
        case "launch":
            let role = ((step["role"] as? String) ?? "camille").uppercased()
            app = XCUIApplication()
            if let api = env["TRAMP_API_URL"] { app.launchEnvironment["TRAMP_API_URL"] = api }
            // "api": "offline" points the app at a port nobody listens on: the service-unreachable state.
            if let api = step["api"] as? String {
                app.launchEnvironment["TRAMP_API_URL"] = api == "offline" ? "http://127.0.0.1:9" : api
            }
            if let token = env["TRAMP_SESSION_\(role)"] {
                app.launchEnvironment["TRAMP_UITEST_SESSION"] = token
            } else if role != "NONE" {
                note = "MISS no session for \(role)"
            }
            if let fixture = step["cameraFixture"] as? String { app.launchEnvironment["TRAMP_UITEST_CAMERA_FIXTURE"] = fixture }
            else { app.launchEnvironment["TRAMP_UITEST_CAMERA_FIXTURE"] = "garage-nordique-invoice" }
            app.launchArguments += ["-TrampUITest", "YES"]
            app.launch()
            _ = app.wait(for: .runningForeground, timeout: 10)
            sleep(2)
        case "terminate":
            app.terminate()
        case "tap":
            if let el = find(step) { reveal(el); if el.isHittable { el.tap() } else { note = "MISS not tappable: \(describe(step))" } }
            else { note = "MISS not found: \(describe(step))" }
        case "type":
            if let el = find(step) {
                reveal(el); el.tap()
                if (step["clear"] as? Bool) == true, let current = el.value as? String, !current.isEmpty {
                    el.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: current.count))
                }
                el.typeText((step["text"] as? String) ?? "")
            } else { note = "MISS not found: \(describe(step))" }
        case "open":
            // The navigation pill: nav.<name> directly, else through nav.more (ScreenCheckSupport does the same).
            let id = "nav." + ((step["nav"] as? String) ?? "todo")
            let direct = app.descendants(matching: .any).matching(identifier: id).firstMatch
            if direct.waitForExistence(timeout: 3) && direct.isHittable { direct.tap() }
            else {
                let more = app.descendants(matching: .any).matching(identifier: "nav.more").firstMatch
                if more.waitForExistence(timeout: 5) && more.isHittable {
                    more.tap()
                    let target = app.descendants(matching: .any).matching(identifier: id).firstMatch
                    if target.waitForExistence(timeout: 5) { reveal(target); target.tap() } else { note = "MISS not in More: \(id)" }
                } else { note = "MISS no navigation: \(id)" }
            }
            sleep(1)
        case "swipe":
            let surface = app.scrollViews.firstMatch.exists ? app.scrollViews.firstMatch : app.windows.firstMatch
            switch (step["direction"] as? String) ?? "up" {
            case "down": surface.swipeDown()
            case "left": surface.swipeLeft()
            case "right": surface.swipeRight()
            default: surface.swipeUp()
            }
        case "reveal":
            if let el = find(step) { reveal(el); if !el.isHittable { note = "MISS still not visible: \(describe(step))" } }
            else { note = "MISS not found: \(describe(step))" }
        case "back":
            let back = app.navigationBars.buttons.element(boundBy: 0)
            if back.exists && back.isHittable { back.tap() }
            else { app.windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.5))
                .press(forDuration: 0.05, thenDragTo: app.windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5))) }
        case "wait":
            let seconds = (step["seconds"] as? Double) ?? 1
            if let el = find(step, timeout: seconds) { _ = el } else if step["id"] != nil || step["label"] != nil { note = "MISS never appeared: \(describe(step))" }
            else { usleep(UInt32(seconds * 1_000_000)) }
        case "shot":
            break
        default:
            note = "MISS unknown step \(action)"
        }
        index += 1
        let name = (step["name"] as? String) ?? action
        save(name: name)
        log.append(String(format: "%03d %@ %@ -> %@", index, action, describe(step), note))
        flushLog()
    }

    // MARK: finding elements

    /// `id` (accessibility identifier), optionally with `containing` (text inside its label), or `label` (exact,
    /// then contains). The first match wins.
    private func find(_ step: [String: Any], timeout: Double = 8) -> XCUIElement? {
        let any = app.descendants(matching: .any)
        var query: XCUIElement?
        if let id = step["id"] as? String {
            if let text = step["containing"] as? String {
                query = any.matching(NSPredicate(format: "identifier == %@ AND label CONTAINS %@", id, text)).firstMatch
            } else {
                query = any.matching(identifier: id).firstMatch
            }
        } else if let label = step["label"] as? String {
            let exact = any.matching(NSPredicate(format: "label == %@", label)).firstMatch
            query = exact.waitForExistence(timeout: min(timeout, 3)) ? exact
                : any.matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
        }
        guard let el = query else { return nil }
        return el.waitForExistence(timeout: timeout) ? el : nil
    }

    /// Scrolls as a person would until the element can be touched. "Touchable" means hittable AND its centre above
    /// the floating navigation bar (the bottom 150 points), because a hittable row whose centre sits under the bar
    /// takes the tap on the bar: at most 6 slow swipes up for that, then 8 down while it is not hittable at all.
    private func reveal(_ el: XCUIElement) {
        guard el.exists else { return }
        let window = app.windows.firstMatch.frame
        let clear = { el.isHittable && el.frame.midY < window.maxY - 150 }
        guard !clear() else { return }
        let surface = app.scrollViews.firstMatch.exists ? app.scrollViews.firstMatch : app.windows.firstMatch
        for _ in 0..<6 where !clear() && el.frame.midY > window.midY { surface.swipeUp(velocity: .slow) }
        for _ in 0..<8 where !el.isHittable { surface.swipeDown(velocity: .slow) }
    }

    private func describe(_ step: [String: Any]) -> String {
        var parts: [String] = []
        for key in ["role", "nav", "id", "label", "containing", "text", "direction", "seconds", "name"] {
            if let v = step[key] { parts.append("\(key)=\(v)") }
        }
        return parts.joined(separator: " ")
    }

    // MARK: evidence

    private func save(name: String) {
        let base = String(format: "%03d-%@", index, safe(name))
        usleep(400_000)
        let png = XCUIScreen.main.screenshot().pngRepresentation
        try? png.write(to: out.appendingPathComponent(base + ".png"))
        let tree = app.state == .runningForeground ? app.debugDescription : "app not in the foreground"
        try? tree.write(to: out.appendingPathComponent(base + ".txt"), atomically: true, encoding: .utf8)
    }

    private func flushLog() {
        try? (log.joined(separator: "\n") + "\n").write(to: out.appendingPathComponent("steps.log"), atomically: true, encoding: .utf8)
    }

    private func safe(_ s: String) -> String {
        String(s.map { $0.isLetter || $0.isNumber || $0 == "-" || $0 == "_" ? $0 : "-" })
    }
}
