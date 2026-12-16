import SwiftUI

/// Ask supplier (AppRoute.askSupplier): the request email shown as a real email, editable, sent only
/// on the person's tap of Send. Cancel goes back and writes nothing. After a send the screen shows
/// "Asked today", then returns to the payment, which shows the same chase state.
struct AskSupplierScreen: View {
    let movementId: String

    @Environment(\.api) private var api
    @Environment(Router.self) private var router
    @State private var model: AskSupplierModel?

    /// How long "Asked today" stays on screen before the payment comes back.
    static let sentPause: Duration = .milliseconds(1200)

    init(movementId: String) {
        self.movementId = movementId
    }

    var body: some View {
        Group {
            if let model {
                AskSupplierView(
                    model: model,
                    onCancel: { router.back() },
                    onSend: { Task { await sendThenReturn(model) } },
                    onRetry: { Task { await model.load() } }
                )
            } else {
                TrampScreenBackground().accessibilityIdentifier(A11yID.Ask.screen)
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
        .task(id: movementId) {
            let fresh = AskSupplierModel(movementId: movementId, client: api)
            model = fresh
            await fresh.load()
        }
    }

    private func sendThenReturn(_ model: AskSupplierModel) async {
        await model.send()
        guard case .sent = model.phase else { return }
        try? await Task.sleep(for: Self.sentPause)
        router.back()
    }
}
