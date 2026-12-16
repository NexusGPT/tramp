import SwiftUI

/// Connections (AppRoute.connections): each company's bank account and mailbox, their state and when
/// each bank link ends. Renew renews a bank's consent (`renewConnection`), Connect starts a missing link
/// (`startConnection`); either opens the bank's or mailbox's consent page when the service returns one,
/// then the list reads again. Read again reloads `listConnections`.
struct ConnectionsScreen: View {
    @Environment(\.api) private var api
    @Environment(\.openURL) private var openURL
    @State private var model: ConnectionsModel?

    var body: some View {
        Group {
            if let model {
                ConnectionsView(model: model, actions: .init(
                    act: { connection, entityId in
                        Task {
                            if let url = await model.act(on: connection, entityId: entityId) { openURL(url) }
                        }
                    },
                    retry: { Task { await model.load() } }))
            } else {
                TrampScreenBackground().accessibilityIdentifier(A11yID.Connections.screen)
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .task {
            let fresh = ConnectionsModel(client: api)
            model = fresh
            await fresh.load()
        }
    }
}
