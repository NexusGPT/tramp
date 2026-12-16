import Foundation
import Observation

/// The one state of the Connections screen: the list from `listConnections`, and at most one renew or
/// connect in flight. A reload keeps the list already on screen (never blank). Connection state is
/// never cached (PRD: "Never cached: … connection state"), so each visit reads it again.
@MainActor
@Observable
final class ConnectionsModel {
    enum Phase: Equatable {
        case loading
        case failed(String)
        case ready(ListConnectionsResponse)
    }

    private let client: TrampClient
    let now: () -> Date

    private(set) var phase: Phase = .loading
    private(set) var isReloading = false
    /// The connection whose renew or connect is running; a second tap anywhere does nothing.
    private(set) var busyId: String?
    /// A refused renew or connect, shown under its own card: (connection id, words).
    private(set) var actionError: (id: String, words: String)?

    init(client: TrampClient, now: @escaping () -> Date = Date.init) {
        self.client = client
        self.now = now
    }

    var response: ListConnectionsResponse? {
        if case .ready(let r) = phase { return r }
        return nil
    }

    /// No Nexus account behind this copy: photos and files only, no bank or mailbox link offered.
    var isFilesOnly: Bool { response?.dataMode == .photosAndFilesOnly }

    func load() async {
        if response == nil { phase = .loading } else { isReloading = true }
        defer { isReloading = false }
        do {
            phase = .ready(try await client.listConnections())
        } catch {
            if response == nil { phase = .failed(Self.wording(error)) }
        }
    }

    /// Renews a bank's consent (ends soon or ended), or starts a link that does not exist yet. Returns
    /// the consent page to open, when the bank or mailbox asks for one; the list reads again after.
    func act(on connection: ConnectionView, entityId: String) async -> URL? {
        guard busyId == nil, !isFilesOnly else { return nil }
        busyId = connection.id
        actionError = nil
        defer { busyId = nil }
        do {
            let answer: StartConnectionResponse
            switch connection.state {
            case .endsSoon, .expired where connection.kind == .bank:
                answer = try await client.renewConnection(connectionId: connection.id)
            default:
                // Version 1's screen starts a bank or mailbox link of one company: the first shape of the request.
                answer = try await client.startConnection(body: .variant1(StartConnectionBodyVariant1(
                    entityId: entityId,
                    kind: StartConnectionBodyVariant1Kind(rawValue: connection.kind.rawValue) ?? .bank,
                    provider: StartConnectionBodyVariant1Provider(rawValue: connection.provider.rawValue) ?? .belfius)))
            }
            await load()
            let consent: String?
            switch answer {
            case .variant1(let start): consent = start.authorise?.url
            case .variant2(let start): consent = start.authorise?.url
            }
            return consent.flatMap { URL(string: $0) }
        } catch {
            actionError = (connection.id, Self.wording(error))
            return nil
        }
    }

    /// Whether a card shows Renew, Connect or nothing.
    static func action(for c: ConnectionView) -> String? {
        switch c.state {
        case .endsSoon: return ConnectionsText.renew
        case .expired: return c.kind == .bank ? ConnectionsText.renew : ConnectionsText.connect
        case .notConnected: return ConnectionsText.connect
        case .connected, .notAvailable: return nil
        }
    }

    private static func wording(_ error: Error) -> String {
        (error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal")
    }
}
