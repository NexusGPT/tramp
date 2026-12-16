import SwiftUI

/// Sign-in (R-018): the work email, then the 6-digit code sent to it. Invited people only: the service
/// answers the same for every address, so the screen never says whether an address is known.
/// Calls `requestCode` and `openSession` of the generated client, and for a second step `secondStep`,
/// `sendSecondStepCode` and `getSignInApprovalState`; the token goes to `Session.signIn`.
struct SignInScreen: View {
    @Environment(\.api) private var api
    @Environment(Session.self) private var session
    @Environment(Router.self) private var router
    @State private var model: SignInModel
    @FocusState private var codeFocused: Bool

    init() { _model = State(initialValue: SignInModel()) }

    /// Previews and tests start from a given state.
    init(model: SignInModel) { _model = State(initialValue: model) }

    var body: some View {
        screen
            .onChange(of: model.step) { refocus() }
            .onChange(of: model.secondCodeKind) { refocus() }
            .onChange(of: model.code) { if model.codeComplete { check() } }
            .onChange(of: model.secondCode) { if model.secondCodeComplete { checkSecond() } }
    }

    /// The code boxes take the focus on the code step, and on the second step once it has boxes.
    private func refocus() {
        switch model.step {
        case .email: codeFocused = false
        case .code: codeFocused = true
        case .secondStep: codeFocused = model.secondCodeKind != nil
        }
    }

    private var screen: some View {
        ZStack(alignment: .top) {
            TrampScreenBackground()
            ScrollView {
                stepView
                    .padding(.horizontal, TrampMetrics.screenMargin)
                    .padding(.bottom, TrampMetrics.Space.section)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
        }
        .toolbar(.hidden, for: .navigationBar)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(A11yID.SignIn.screen)
    }

    @ViewBuilder private var stepView: some View {
        switch model.step {
        case .email: SignInEmailStep(model: model, send: send)
        case .code: SignInCodeStep(model: model, focused: $codeFocused, resend: resend)
        case .secondStep:
            SignInSecondStepView(model: model, focused: $codeFocused, sendEmail: sendSecondEmail,
                                 checkApproval: checkApproval)
        }
    }

    private func send() {
        Task { await model.sendCode(api: api) }
    }

    private func resend() {
        Task { await model.resend(api: api) }
    }

    private func sendSecondEmail() {
        Task { await model.sendSecondStepEmail(api: api) }
    }

    private func checkSecond() {
        let session = session
        Task { await model.checkSecondCode(api: api, signIn: { await session.signIn(token: $0) }) }
    }

    private func checkApproval() {
        let session = session
        Task { await model.checkApproval(api: api, signIn: { await session.signIn(token: $0) }) }
    }

    private func check() {
        let session = session
        let router = router
        Task {
            await model.checkCode(api: api, signIn: { await session.signIn(token: $0) },
                                  needsOrganisation: { email, code in
                                      SignUpStart.begin(email: email, code: code)
                                      router.open(.signUp, signedIn: false)
                                  })
        }
    }
}

#Preview("Email, light") {
    SignInScreen(model: SignInModel(email: "camille@centres-example.test"))
        .environment(Session(keychain: Keychain(service: "org.tramp.preview", account: "p"),
                             config: LaunchConfig(apiURL: LaunchConfig.localService, uiTestSession: nil, isUITest: false)))
        .environment(Router())
}

#Preview("Code, dark") {
    let model = SignInModel(email: "camille@centres-example.test")
    model.step = .code
    return SignInScreen(model: model)
        .environment(Session(keychain: Keychain(service: "org.tramp.preview", account: "p"),
                             config: LaunchConfig(apiURL: LaunchConfig.localService, uiTestSession: nil, isUITest: false)))
        .environment(Router())
        .preferredColorScheme(.dark)
}
