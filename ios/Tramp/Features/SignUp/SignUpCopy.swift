import Foundation

/// Every word First set-up shows. Step 1 of 3 is the approved drawing's copy, verbatim
/// (mockups/signin.html#n3); steps 2 and 3 are not drawn.
enum SignUpCopy {
    // Code problems at Create: only Sign-in can send a new code
    static let codeExpired = "Your sign-in code is no longer valid. Go back and sign in again for a new code."
    static let codeLocked = "Too many wrong codes. Wait 15 minutes, then sign in again."
    static let signInFirst = "Sign in with your work email first, then set up tramp."
    static let backToSignIn = "Back to sign in"

    // Set-up header
    static let setUpTitle = "Set up tramp"
    static func position(_ n: Int) -> String { "\(n) of 3" }

    // Step 1 of 3 (drawn)
    static let shapeTitle = "How is your company set up?"
    static let shapeBody = "Each company gets its own bank accounts, mailbox and approval rules. You can add companies later."
    static let oneTitle = "One company"
    static let oneBody = "You alone, or a small team. One set of bank accounts."
    static let groupTitle = "A group with subsidiaries"
    static let groupBody = "A parent company and the companies it owns, such as centres or shops."
    static let add = "+ Add"
    static let entityPlaceholder = "Name, e.g. Centre Aurore"
    static let continueTitle = "Continue"

    // Step 2 of 3
    static let namesTitleOne = "What is your company called?"
    static let namesBodyOne = "Its legal name, as it appears on your invoices."
    static let namesTitleGroup = "What is your group called?"
    static let namesBodyGroup = "The parent company's name. Then pick the word your team uses for its companies."
    static let companyName = "Company name"
    static let groupName = "Group name"
    static let wordLabel = "We call them"

    // Step 3 of 3
    static let personTitle = "Who are you?"
    static let personBody = "Your name, as your colleagues and suppliers see it."
    static let personName = "Your name"
    static let summaryLabel = "You are creating"
    static let alone = "You approve alone until a second approver joins. You can invite people later."
    static let create = "Create organisation"
    static func missing(_ names: [String]) -> String {
        "Your organisation is ready, but \(names.joined(separator: ", ")) could not be added yet."
    }
    static let retry = "Try again"
    /// Short on purpose: it shares a row with "Try again" and must never shrink.
    static let skip = "Add later"
}
