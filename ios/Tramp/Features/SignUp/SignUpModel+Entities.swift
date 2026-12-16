import Foundation

/// The entities a group adds after its organisation exists, and how a failed call is worded.
extension SignUpModel {
    /// After a partial failure: try the missing entities again, or go on without them.
    func retryMissing() async {
        guard case .entitiesMissing(let names, let token) = status else { return }
        status = .working
        let still = await add(names, token: token)
        if still.isEmpty { status = .idle; await signIn(token) } else { status = .entitiesMissing(still, token: token) }
    }

    func continueWithoutMissing() async {
        guard case .entitiesMissing(_, let token) = status else { return }
        status = .idle
        await signIn(token)
    }

    /// One call per entity, in order; returns the names that failed.
    func add(_ names: [String], token: String) async -> [String] {
        let client = makeClient(token)
        var failed: [String] = []
        for name in names {
            do { _ = try await client.addEntity(body: AddEntityBody(name: name, mailbox: nil)) } catch { failed.append(name) }
        }
        return failed
    }

    /// A wrong or expired code, or an address locked after too many wrong codes. Read the way Sign-in
    /// reads them (docs/lanes/wave-3.notes.md): `invalid` on the code or `not_found`, and the lock.
    static func isCodeProblem(_ failure: APIFailure) -> Bool {
        (failure.code == "invalid" && failure.fields.contains { $0.path == "code" || $0.path == "/code" || $0.path.hasSuffix(".code") || $0.path.hasSuffix("/code") })
            || failure.code == "not_found"
            || (failure.code == "not_allowed" && failure.retryAfterSeconds != nil)
    }

    static func wording(_ error: Error) -> String {
        (error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal")
    }
}

extension SignUpModel.Status {
    /// Create cannot succeed again with this code: only Sign-in can give a new one.
    var needsSignIn: Bool { if case .signInAgain = self { return true } else { return false } }
}
