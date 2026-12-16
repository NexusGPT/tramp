import Foundation

/// The two decisions of Sign-in that need no screen: is an address plausible, and what a refusal means.
enum SignInRules {
    /// A plausible address: one "@", text before it, a dot after it, no space.
    static func emailLooksRight(_ email: String) -> Bool {
        let parts = email.split(separator: "@", omittingEmptySubsequences: false)
        guard parts.count == 2, !parts[0].isEmpty, !email.contains(" ") else { return false }
        let domain = parts[1]
        return domain.contains(".") && !domain.hasPrefix(".") && !domain.hasSuffix(".")
    }

    /// A lock is `not_allowed` with `retryAfterSeconds` (docs/CONTRACT.md "## Errors"); a wrong or
    /// expired code is refused as `invalid` or `not_found`; anything else shows the contract's wording.
    static func notice(for failure: APIFailure, now: Date) -> SignInModel.Notice {
        if failure.code == "not_allowed", let seconds = failure.retryAfterSeconds {
            return .locked(until: now.addingTimeInterval(TimeInterval(seconds)))
        }
        if failure.code == "invalid" || failure.code == "not_found" { return .wrongCode }
        return .failure(failure.wording)
    }
}
