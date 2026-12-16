import SwiftUI

extension SignInID {
    static let secondStep = "signin.secondStep"
    static let secondStepLine = "signin.secondStep.line"
    static let secondStepNumber = "signin.secondStep.number"
    static let sendSecondCode = "signin.secondStep.email"
    static let checkApproval = "signin.secondStep.approved"
    static let approvalState = "signin.secondStep.approvalState"
}

/// Step 3, when the service asks a second step (not drawn yet; the code step's parts): what it asks in plain
/// words, then each way the phone can finish it: the iPhone approval with its number, the authenticator code,
/// a code by email. A passkey the app cannot use is said, and the email code is offered when the answer allows it.
struct SignInSecondStepView: View {
    @Bindable var model: SignInModel
    var focused: FocusState<Bool>.Binding
    var sendEmail: () -> Void
    var checkApproval: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            topBar.padding(.top, 13)
            if let ask = model.ask {
                intro(ask).padding(.top, 34)
                if ask.offersIphone { iphone(ask).padding(.top, 22) }
                if let kind = model.secondCodeKind { codeEntry(kind).padding(.top, 22) }
                if ask.offersEmailCode, model.secondCodeKind != .emailCode {
                    TrampButton(title: SignInWording.sendSecondCode, icon: .mail, kind: .secondary, action: sendEmail)
                        .disabled(model.busy)
                        .accessibilityIdentifier(SignInID.sendSecondCode)
                        .padding(.top, 18)
                }
                if !ask.phoneCanFinish {
                    Text(SignInWording.noWayOnPhone)
                        .font(SignInType.hint).foregroundColor(TrampColor.muted)
                        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 18)
                }
                if let notice = model.notice {
                    SignInNoticeLine(notice: notice, now: model.clock()).padding(.top, 14)
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(SignInID.secondStep)
    }

    private var topBar: some View {
        HStack {
            RoundIconButton(icon: .arrowLeft, label: SignInWording.back, diameter: 40) { model.backToEmail() }
                .accessibilityIdentifier(SignInID.back)
            Spacer(minLength: TrampMetrics.Space.s)
            Text(SignInWording.secondStepTitle).font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .lineLimit(1).minimumScaleFactor(0.7)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: TrampMetrics.Space.s)
            Color.clear.frame(width: TrampMetrics.minTap, height: 1)
        }
    }

    private func intro(_ ask: SignInSecondStepAsk) -> some View {
        VStack(spacing: 14) {
            TrampIcon(name: .shieldCheck, size: 28)
                .foregroundColor(TrampColor.text)
                .frame(width: 72, height: 72)
                .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(TrampColor.card))
                .trampCardShadow()
                .accessibilityHidden(true)
            Text(SignInWording.secondStepIntro).font(TrampType.body).foregroundColor(TrampColor.muted)
                .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            VStack(spacing: 6) {
                ForEach(ask.ways, id: \.self) { way in
                    Text(ask.line(way)).font(TrampType.body).foregroundColor(TrampColor.text)
                        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier(SignInID.secondStepLine)
                }
            }
        }
    }

    private func iphone(_ ask: SignInSecondStepAsk) -> some View {
        VStack(spacing: 12) {
            if let number = ask.number {
                Text("\(number)").font(TrampFont.font(44, .semibold, relativeTo: .largeTitle)).monospacedDigit()
                    .foregroundColor(TrampColor.text)
                    .accessibilityLabel("Number \(number)")
                    .accessibilityIdentifier(SignInID.secondStepNumber)
            }
            TrampButton(title: SignInWording.checkApproval, icon: .check, action: checkApproval)
                .disabled(model.busy)
                .accessibilityIdentifier(SignInID.checkApproval)
            if let state = model.approval, let words = Self.words(state) {
                Text(words).font(SignInType.hintStrong).foregroundColor(TrampColor.muted)
                    .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier(SignInID.approvalState)
            }
        }
    }

    private func codeEntry(_ kind: SignInSecondStepAsk.Way) -> some View {
        VStack(spacing: 12) {
            if kind == .emailCode {
                VStack(spacing: 2) {
                    Text(SignInWording.secondCodeSent).foregroundColor(TrampColor.muted)
                    Text(model.trimmedEmail).fontWeight(.medium).foregroundColor(TrampColor.text)
                        .lineLimit(2).minimumScaleFactor(0.8)
                }
                .font(TrampType.body).multilineTextAlignment(.center)
                .accessibilityElement(children: .combine)
            } else {
                Text(SignInWording.authenticatorLabel).font(TrampType.rowDetail).foregroundColor(TrampColor.muted)
            }
            CodeBoxes(code: model.secondCode, wrong: model.notice == .wrongCode,
                      disabled: model.isLocked(at: model.clock()) || model.busy, focused: focused,
                      onChange: model.setSecondCode)
        }
    }

    /// The approval's answer in words; approved never shows (the session opens).
    static func words(_ state: SignInApprovalAnswer) -> String? {
        switch state {
        case .approved: return nil
        case .waiting: return SignInWording.approvalWaiting
        case .refused: return SignInWording.approvalRefused
        case .expired: return SignInWording.approvalExpired
        }
    }
}
