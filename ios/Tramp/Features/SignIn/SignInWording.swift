import SwiftUI

/// Accessibility identifiers of Sign-in, all under the feature's prefix "signin." (docs/DIGEST.md
/// "Accessibility identifiers"). `A11yID.SignIn.screen` stays in FeatureRegistry.swift.
enum SignInID {
    static let email = "signin.email"
    static let sendCode = "signin.sendCode"
    static let back = "signin.back"
    static let code = "signin.code"
    static let resend = "signin.resend"
    static let notice = "signin.notice"
    static let sentTo = "signin.sentTo"
}

/// Every word of the screen. The drawn ones are verbatim from mockups/signin.html #n1 and #n2;
/// the error lines are not drawn (see the lane report).
enum SignInWording {
    static let tagline = "Every payment matched to its invoice, for every company of your group."
    static let emailLabel = "Work email"
    static let emailPlaceholder = "name@company.test"
    static let sendCode = "Send me a code"
    static let emailHint = "We email you a 6-digit code. No password to remember."

    static let codeTitle = "Check your email"
    static let sentTo = "We sent a 6-digit code to"
    static let codeLabel = "6-digit code"
    /// C15 SIGN_IN_CODE_VALID_MINUTES (docs/CONSTANTS.md), as drawn.
    static let codeLifetime = "The code works for 10 minutes."
    static let resend = "Send a new code"
    static let back = "Back"

    /// Not drawn: the line under the boxes after a wrong code.
    static let wrongCode = "This code is not right. Check the email and try again."

    /// Not drawn: the line after 5 wrong codes (C13), for the minutes the service says are left (C14).
    static func locked(minutes: Int) -> String {
        "Too many wrong codes. Try again in \(minutes) \(minutes == 1 ? "minute" : "minutes")."
    }

    /// "0:42"
    static func countdown(_ seconds: Int) -> String {
        String(format: "%d:%02d", seconds / 60, seconds % 60)
    }
}

/// The drawn sizes of this screen that the design system's scale does not name (mockups/signin.html
/// lines 564-574), set on the design system's own font so they follow Dynamic Type.
enum SignInType {
    /// `.hint2` and the error line: 12.5/400.
    static let hint = TrampFont.font(12.5, .regular, relativeTo: .subheadline)
    /// `.hint2 b`: 12.5/500.
    static let hintStrong = TrampFont.font(12.5, .medium, relativeTo: .subheadline)
    /// `.code span`: 22/600.
    static let digit = TrampFont.font(22, .semibold, relativeTo: .title2)
}
