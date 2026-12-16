import Foundation

/// Accessibility identifiers of Sign-up, under its own prefix `signup.` (docs/DIGEST.md "Identifier
/// allocation"). The screen root keeps `A11yID.SignUp.screen` from FeatureRegistry.swift.
enum SignUpID {
    static let back = "signup.back"
    /// "1 of 3", "2 of 3", "3 of 3" on the set-up steps.
    static let stepCount = "signup.stepCount"
    static let optionOne = "signup.option.one"
    static let optionGroup = "signup.option.group"
    /// One per entity name already listed.
    static let entity = "signup.entity"
    static let entityAdd = "signup.entity.add"
    static let entityField = "signup.entity.field"
    static let organisationName = "signup.organisationName"
    /// `signup.word.centres`, `signup.word.companies`, …
    static func word(_ plural: String) -> String { "signup.word." + plural.lowercased() }
    static let personName = "signup.personName"
    static let summary = "signup.summary"
    static let `continue` = "signup.continue"
    static let create = "signup.create"
    static let backToSignIn = "signup.backToSignIn"
    /// The line that says what went wrong, on every step.
    static let error = "signup.error"
}
