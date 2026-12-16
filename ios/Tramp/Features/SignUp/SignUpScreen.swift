import SwiftUI

/// First set-up (AppRoute.signUp, pushed above Sign-in). Reached by signing in with an email no
/// organisation knows (lead's ruling, 15 Dec 2026): Sign-in's email and code arrive through
/// `SignUpStart`. Steps: set-up 1, 2, 3 of 3; the last creates the organisation and hands its token to
/// the session, and the shell then shows To do.
struct SignUpScreen: View {
    @Environment(\.api) private var api
    @Environment(Session.self) private var session

    var body: some View {
        SignUpHost(api: api, start: SignUpStart.take(), signIn: { token in await session.signIn(token: token) })
            .accessibilityIdentifier(A11yID.SignUp.screen)
    }
}

/// Owns the model, created once with the environment's client, so the first frame already has it.
private struct SignUpHost: View {
    @State private var model: SignUpModel
    @Environment(\.dismiss) private var dismiss

    init(api: TrampClient, start: SignUpStart.Credentials?, signIn: @escaping (String) async -> Void) {
        let form = SignUpForm(email: start?.email ?? "", code: start?.code ?? "")
        _model = State(initialValue: SignUpModel(api: api, form: form, signIn: signIn))
    }

    var body: some View {
        SignUpContent(model: model, onClose: { dismiss() })
    }
}

/// The steps over the screen ground. Takes a model so previews and snapshot tests can seed any state.
struct SignUpContent: View {
    @Bindable var model: SignUpModel
    var onClose: () -> Void = {}

    var body: some View {
        ScrollView {
            step
                .padding(.horizontal, TrampMetrics.screenMargin)
                .padding(.bottom, 40)
                .frame(maxWidth: .infinity, alignment: .top)
                .animation(.easeOut(duration: 0.2), value: model.step)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(TrampScreenBackground())
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
    }

    @ViewBuilder private var step: some View {
        switch model.step {
        case .shape: SignUpShapeStep(model: model)
        case .names: SignUpNamesStep(model: model)
        case .person: SignUpPersonStep(model: model, onClose: onClose)
        }
    }
}

#if DEBUG
#Preview("Set-up 1 of 3 · group") {
    SignUpContent(model: SignUpModel(
        api: TrampClient(baseURL: LaunchConfig.localService, token: { nil }, signedOut: {}),
        form: SignUpForm(shape: .group, entities: ["Centre Aurore", "Centre Lumen", "Centre Cobalt"]),
        signIn: { _ in }))
}
#endif
