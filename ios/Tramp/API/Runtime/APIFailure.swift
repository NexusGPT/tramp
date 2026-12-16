import Foundation

/// A refused or failed call. `code` is the contract's error code (docs/CONTRACT.md "## Errors");
/// a screen shows `wording`, never `message` (which is for logs and support).
public struct APIFailure: Error, Hashable, Sendable {
    public struct FieldProblem: Hashable, Sendable {
        public let path: String
        public let problem: String
    }

    public let status: Int
    public let code: String
    public let message: String
    public var fields: [FieldProblem] = []
    public var retryAfterSeconds: Int?

    /// The phone has no connection: the call never reached tramp's service.
    public var isOffline: Bool { code == APIFailure.offlineCode }

    /// The words a screen shows for this failure.
    public var wording: String {
        isOffline ? APIFailure.offlineWording : ErrorWording.text(for: code)
    }

    /// Not a contract code: the phone itself is offline, so no answer exists to carry one.
    public static let offlineCode = "offline"
    public static let offlineWording = "You are offline. Try again when you have a connection."

    static func offline(_ error: URLError) -> APIFailure {
        APIFailure(status: 0, code: offlineCode, message: "no connection: \(error.code.rawValue)")
    }

    /// Reads the contract's error body; an unreadable body still yields a code from the status.
    /// The version 2 body is read: it is version 1's plus the code `needs_ai_key` and an optional `errorId`.
    static func from(status: Int, data: Data) -> APIFailure {
        if let body = try? JSONDecoder().decode(V2ApiError.self, from: data) {
            let e = body.error
            return APIFailure(status: status, code: e.code.rawValue, message: e.message,
                              fields: (e.fields ?? []).map { FieldProblem(path: $0.path, problem: $0.problem) },
                              retryAfterSeconds: e.retryAfterSeconds.map { Int($0) })
        }
        let code: String
        switch status {
        case 400: code = "invalid"
        case 401: code = "signed_out"
        case 403: code = "not_allowed"
        case 404: code = "not_found"
        case 409: code = "conflict"
        case 501: code = "not_built"
        case 502: code = "upstream_down"
        default: code = "internal"
        }
        return APIFailure(status: status, code: code, message: "HTTP \(status) without a contract error body")
    }
}
