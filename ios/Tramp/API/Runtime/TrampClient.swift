import Foundation

/// The one door to tramp's service. Its operations are generated (API/Generated/Operations) from
/// contracts/openapi.json; this file is the transport they share: base URL, bearer session, JSON, errors.
/// Screens read it from the environment: `@Environment(\.api) private var api`.
public final class TrampClient: @unchecked Sendable {
    /// Who signs a call. `.open` sends no token; `.session` sends the signed-in person's session token;
    /// `.scheme(name)` sends the bearer token of another security scheme of the contract (version 2:
    /// "devToken", "scimToken", "portalSession", "pendingSignIn"), read from `schemeToken`.
    public enum Auth: Sendable, Equatable { case open, session, scheme(String) }

    public let baseURL: URL
    private let token: @Sendable () -> String?
    private let signedOut: @Sendable () -> Void
    private let schemeToken: @Sendable (String) -> String?
    private let urlSession: URLSession

    /// - token: the session token, read at each call (the Keychain holds it, never this object).
    /// - signedOut: called when a session route answers 401, so the shell routes to sign-in.
    /// - schemeToken: the token of another security scheme by its contract name; none by default, so a
    ///   call that needs one fails with `signed_out` before it leaves the phone.
    public init(baseURL: URL, urlSession: URLSession = .shared,
                token: @escaping @Sendable () -> String?, signedOut: @escaping @Sendable () -> Void,
                schemeToken: @escaping @Sendable (String) -> String? = { _ in nil }) {
        self.baseURL = baseURL
        self.urlSession = urlSession
        self.token = token
        self.signedOut = signedOut
        self.schemeToken = schemeToken
    }

    /// A path segment with every reserved character escaped (an id never changes the route).
    static func segment(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-._~"))) ?? value
    }

    func send<Body: Encodable, Response: Decodable>(
        _ method: String, _ path: String, query: [URLQueryItem], body: Body?,
        auth: Auth, expect: Int, as type: Response.Type
    ) async throws -> Response {
        let request = try makeRequest(method, path, query: query, body: body, auth: auth)
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await urlSession.data(for: request)
        } catch let error as URLError {
            throw APIFailure.offline(error)
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let failure = APIFailure.from(status: status, data: data)
            if failure.code == "signed_out" && auth == .session { signedOut() }
            throw failure
        }
        do {
            return try JSONDecoder().decode(Response.self, from: data)
        } catch {
            throw APIFailure(status: status, code: "internal",
                             message: "\(method) \(path): the answer does not match the contract (\(error))")
        }
    }

    private func makeRequest<Body: Encodable>(
        _ method: String, _ path: String, query: [URLQueryItem], body: Body?, auth: Auth
    ) throws -> URLRequest {
        var components = URLComponents(url: baseURL.appendingPathComponent(""), resolvingAgainstBaseURL: false)
        let basePath = components?.percentEncodedPath ?? ""
        components?.percentEncodedPath = basePath.hasSuffix("/") ? String(basePath.dropLast()) + path : basePath + path
        components?.queryItems = query.isEmpty ? nil : query
        guard let url = components?.url else {
            throw APIFailure(status: 0, code: "invalid", message: "bad URL for \(path)")
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = try JSONEncoder().encode(body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        switch auth {
        case .open:
            break
        case .session:
            guard let token = token() else {
                signedOut()
                throw APIFailure(status: 401, code: "signed_out", message: "no session token")
            }
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        case .scheme(let name):
            guard let token = schemeToken(name) else {
                throw APIFailure(status: 401, code: "signed_out", message: "no \(name) token")
            }
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return request
    }
}

/// The body of an operation that sends none.
public struct EmptyBody: Encodable, Sendable {}
