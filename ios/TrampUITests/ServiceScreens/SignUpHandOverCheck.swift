import XCTest

/// Sign-up through Sign-in's needs_organisation hand-over to an empty To do (ios-sign-up, ios-sign-in).
/// A new address signs in; the service answers needs_organisation; First set-up opens with the email and
/// code; the person creates a one-company organisation and lands on To do with nothing waiting.
/// journeys/screens.sh plants the code and checks the written organisation (cases/screens/signup.post.sql).
final class SignUpHandOverCheck: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    func testNewAddressLandsOnEmptyToDo() {
        let app = ScreenCheck.launchSignedOut()
        Journey.wait(Journey.el(app, "signin.screen"), "Sign-in screen")
        ScreenCheck.type(app, "signin.email", ScreenCheck.signUpEmail)
        Journey.tap(Journey.el(app, "signin.sendCode"), "Sign-in: Send code")
        Journey.wait(Journey.el(app, "signin.code"), "Sign-in: code boxes")
        Journey.shot(app, "SU.1 Sign-in code", in: self)
        ScreenCheck.type(app, "signin.code", ScreenCheck.signUpCode)

        // The hand-over: no organisation for this address opens First set-up, 1 of 3.
        Journey.wait(Journey.el(app, "signup.screen"), "First set-up after the code")
        Journey.expectContains(Journey.el(app, "signup.stepCount"), "1 of 3", "Set-up: first step")
        Journey.shot(app, "SU.2 Set-up 1 of 3", in: self)
        Journey.tap(Journey.el(app, "signup.option.one"), "Set-up: one company")
        Journey.tap(Journey.el(app, "signup.continue"), "Set-up: Continue (1)")
        ScreenCheck.type(app, "signup.organisationName", "TEST Atelier Journeys")
        Journey.tap(Journey.el(app, "signup.continue"), "Set-up: Continue (2)")
        ScreenCheck.type(app, "signup.personName", "TEST Rosa Journeys")
        Journey.shot(app, "SU.3 Set-up 3 of 3", in: self)
        Journey.tap(Journey.el(app, "signup.create"), "Set-up: Create")

        // Visible result: To do, signed in, nothing waiting.
        Journey.wait(Journey.el(app, "todo.screen"), "To do after Create")
        let done = Journey.el(app, "todo.done")
        let count = Journey.el(app, "todo.waitingCount")
        let deadline = Date().addingTimeInterval(Journey.timeout)
        while !done.exists && !Journey.text(count).contains("0 items") && Date() < deadline { usleep(200_000) }
        XCTAssertTrue(done.exists || Journey.text(count).contains("0 items"),
                      "To do after Create: empty (todo.done, or 0 items); saw \"\(Journey.text(count))\"")
        XCTAssertFalse(Journey.el(app, "todo.row").exists, "To do after Create: no row")
        Journey.shot(app, "SU result To do", in: self)
    }
}
