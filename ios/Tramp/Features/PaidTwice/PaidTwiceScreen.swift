import SwiftUI

/// Paid twice (AppRoute.paidTwice, behind More): one payment that left the bank two times, the
/// details both payments share, and the verdict, Double payment or Two purchases. The approved drawing
/// is mockups/tramp-12-screens.html#zs6. A verdict takes the pair out of To do (server, decideDuplicate).
struct PaidTwiceScreen: View {
    let entityId: String?
    @Environment(\.api) private var api
    @Environment(Router.self) private var router

    init(entityId: String? = nil) {
        self.entityId = entityId
    }

    var body: some View {
        PaidTwiceHost(api: api, entityId: entityId, router: router)
            .accessibilityIdentifier(A11yID.PaidTwice.screen)
    }
}

/// Owns the model, created once with the environment's client, so the first frame already has it.
private struct PaidTwiceHost: View {
    @State private var model: PaidTwiceModel
    let router: Router

    init(api: TrampClient, entityId: String?, router: Router) {
        _model = State(initialValue: PaidTwiceModel(api: api, entityId: entityId))
        self.router = router
    }

    var body: some View {
        PaidTwiceContent(model: model, onBack: { PaidTwiceNavigation.back(router) },
                         onOpenPayment: { PaidTwiceNavigation.openPayment($0, router) })
        .task { await model.load() }
        .refreshable { await model.load() }
    }
}

/// Where the bar's two buttons go.
@MainActor
enum PaidTwiceNavigation {
    /// Paid twice is its own tab's root (opened from More, or from To do's card): back then returns to
    /// To do; pushed above another screen, back pops it.
    static func back(_ router: Router) {
        if router.path(router.tab).isEmpty { router.select(.toDo) } else { router.back() }
    }

    static func openPayment(_ movementId: String, _ router: Router) {
        router.open(.payment(movementId: movementId))
    }
}

/// The screen over its ground. Takes a model so previews and snapshot tests can seed any state.
struct PaidTwiceContent: View {
    @Bindable var model: PaidTwiceModel
    var onBack: () -> Void = {}
    var onOpenPayment: (String) -> Void = { _ in }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                PaidTwiceBar(payments: model.current?.payments ?? [], onBack: onBack, onOpenPayment: onOpenPayment)
                if let outcome = model.outcome {
                    PaidTwiceNotice(text: outcome.text, kind: .done).padding(.top, TrampMetrics.Space.l)
                }
                main.padding(.top, 14)
            }
            .padding(.horizontal, TrampMetrics.screenMargin)
            .padding(.bottom, 100) // clear of the floating pill
            .animation(.easeOut(duration: 0.2), value: model.items.map(\.id))
        }
        .background(TrampScreenBackground())
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
    }

    @ViewBuilder private var main: some View {
        switch model.status {
        case .loading:
            PaidTwiceLoading()
        case .failed(let text):
            PaidTwiceFailed(text: text) { Task { await model.load() } }
        case .ready:
            if let pair = model.current { PaidTwicePair(pair: pair, model: model) } else { PaidTwiceEmpty() }
        }
    }
}

/// One pair, in the drawn order: summary, payments, what is the same, the refund line, the verdict.
private struct PaidTwicePair: View {
    let pair: DuplicateView
    @Bindable var model: PaidTwiceModel

    var body: some View {
        VStack(spacing: 0) {
            PaidTwiceSummary(pair: pair)
            PaidTwicePayments(pair: pair).padding(.top, TrampMetrics.Space.l)
            PaidTwiceSame(fields: pair.sharedFields).padding(.top, TrampMetrics.Space.m)
            PaidTwiceRefundLine(cents: PaidTwiceCopy.refundCents(pair)).padding(.top, TrampMetrics.Space.m)
            PaidTwiceDecision(deciding: model.deciding) { verdict in Task { await model.decide(verdict) } }
                .padding(.top, TrampMetrics.Space.xl)
            if let error = model.decisionError {
                PaidTwiceNotice(text: error, kind: .problem).padding(.top, TrampMetrics.Space.m)
            }
        }
        .id(pair.id)
    }
}
