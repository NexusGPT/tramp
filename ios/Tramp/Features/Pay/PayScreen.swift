import SwiftUI
import UIKit

/// Pay (AppRoute.pay, "Confirm payment"): the approved bill's payment before it leaves. Pay with your
/// bank creates the bill's one payment order and opens the bank's approval link; nothing leaves until
/// the person confirms in their bank app. A refused order shows the details to copy. Close goes back.
struct PayScreen: View {
    let billId: String

    @Environment(\.api) private var api
    @Environment(Router.self) private var router
    @Environment(\.openURL) private var openURL
    @State private var model: PayModel?
    @State private var copied = false
    @State private var showsInfo = false

    /// How long "Copied" replaces the footnote.
    static let copiedPause: Duration = .milliseconds(1600)

    init(billId: String) {
        self.billId = billId
    }

    var body: some View {
        Group {
            if let model {
                PayView(model: model, copied: copied, actions: actions(model))
            } else {
                TrampScreenBackground().accessibilityIdentifier(A11yID.Pay.screen)
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
        .alert(PayText.infoTitle, isPresented: $showsInfo) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(PayText.infoBody)
        }
        .task(id: billId) {
            let fresh = PayModel(billId: billId, client: api)
            model = fresh
            await fresh.load()
        }
    }

    private func actions(_ model: PayModel) -> PayActions {
        PayActions(
            cancel: { router.back() },
            info: { showsInfo = true },
            pay: { Task { if let link = await model.pay() { openURL(link) } } },
            openBank: {
                if case .withBank(let link) = model.handOff, let url = PayModel.safeURL(link) { openURL(url) }
            },
            copyReference: { copy(model.bill?.payment?.reference ?? model.bill?.reference) },
            copyDetails: {
                if case .refused(let details) = model.handOff { copy(PayText.clipboard(details)) }
            },
            retry: { Task { await model.load() } }
        )
    }

    private func copy(_ text: String?) {
        guard let text, !text.isEmpty else { return }
        UIPasteboard.general.string = text
        copied = true
        Task {
            try? await Task.sleep(for: Self.copiedPause)
            copied = false
        }
    }
}
