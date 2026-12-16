import XCTest

/// What a person does with the screen itself: scroll to a control, and the step screenshots.
extension Journey {
    /// Scrolls the screen as a person would until the element can be touched (it may sit below the fold).
    /// Bounded: at most 8 slow swipes up, then 8 down; the caller's hittable check still decides.
    static func reveal(_ element: XCUIElement) {
        guard element.exists, !element.isHittable else { return }
        let app = XCUIApplication()
        let surface = app.scrollViews.firstMatch.exists ? app.scrollViews.firstMatch : app.windows.firstMatch
        for _ in 0..<8 where !element.isHittable { surface.swipeUp(velocity: .slow) }
        for _ in 0..<8 where !element.isHittable { surface.swipeDown(velocity: .slow) }
    }

    /// A screenshot kept in the result bundle for each step, named by journey and step.
    static func shot(_ app: XCUIApplication, _ name: String, in test: XCTestCase) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        test.add(attachment)
    }
}
