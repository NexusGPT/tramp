import SwiftUI

/// Step 1 (mockup #n1): logo and tagline, the work-email card, "Send me a code", the hint.
struct SignInEmailStep: View {
    @Bindable var model: SignInModel
    var send: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            VStack(spacing: 14) {
                SignInLogo()
                Text(SignInWording.tagline)
                    .font(TrampType.body).foregroundColor(TrampColor.muted)
                    .multilineTextAlignment(.center).lineSpacing(3)
                    .frame(maxWidth: 260)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.top, 70)
            SignInEmailField(email: $model.email, onSubmit: send).padding(.top, 34)
            TrampButton(title: SignInWording.sendCode, action: send)
                .disabled(!model.canSendCode)
                .opacity(model.canSendCode || model.busy ? 1 : 0.55)
                .accessibilityIdentifier(SignInID.sendCode)
                .padding(.top, 14)
            if let notice = model.notice {
                SignInNoticeLine(notice: notice, now: model.clock()).padding(.top, 14)
            }
            Text(SignInWording.emailHint)
                .font(SignInType.hint).foregroundColor(TrampColor.muted)
                .multilineTextAlignment(.center).lineSpacing(3)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, TrampMetrics.Space.l)
        }
    }
}

/// Step 2 (mockup #n2): back and "Check your email", the mail tile, where the code went, six boxes,
/// the error or lock line, the code's lifetime and "Send a new code" with its wait.
struct SignInCodeStep: View {
    @Bindable var model: SignInModel
    var focused: FocusState<Bool>.Binding
    var resend: () -> Void

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { _ in
            let now = model.clock()
            VStack(spacing: 0) {
                topBar.padding(.top, 13)
                sentTo.padding(.top, 40)
                CodeBoxes(code: model.code, wrong: model.notice == .wrongCode,
                          disabled: model.isLocked(at: now) || model.busy, focused: focused,
                          onChange: model.setCode)
                    .padding(.top, 22)
                if let notice = model.notice {
                    SignInNoticeLine(notice: notice, now: now).padding(.top, 14)
                }
                hint(now).padding(.top, TrampMetrics.Space.l)
            }
        }
    }

    private var topBar: some View {
        HStack {
            RoundIconButton(icon: .arrowLeft, label: SignInWording.back, diameter: 40) { model.backToEmail() }
                .accessibilityIdentifier(SignInID.back)
            Spacer(minLength: TrampMetrics.Space.s)
            Text(SignInWording.codeTitle).font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .lineLimit(1).minimumScaleFactor(0.7)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: TrampMetrics.Space.s)
            Color.clear.frame(width: TrampMetrics.minTap, height: 1)
        }
    }

    private var sentTo: some View {
        VStack(spacing: 14) {
            TrampIcon(name: .mail, size: 28)
                .foregroundColor(TrampColor.text)
                .frame(width: 72, height: 72)
                .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(TrampColor.card))
                .trampCardShadow()
                .accessibilityHidden(true)
            VStack(spacing: 2) {
                Text(SignInWording.sentTo).foregroundColor(TrampColor.muted)
                Text(model.trimmedEmail).fontWeight(.medium).foregroundColor(TrampColor.text)
                    .lineLimit(2).minimumScaleFactor(0.8)
            }
            .font(TrampType.body)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier(SignInID.sentTo)
        }
    }

    @ViewBuilder
    private func hint(_ now: Date) -> some View {
        let wait = model.secondsUntilResend(at: now)
        VStack(spacing: 2) {
            Text(SignInWording.codeLifetime).font(SignInType.hint).foregroundColor(TrampColor.muted)
            if wait > 0 {
                (Text(SignInWording.resend).font(SignInType.hintStrong).foregroundColor(TrampColor.text)
                 + Text(" in \(SignInWording.countdown(wait))").font(SignInType.hint).foregroundColor(TrampColor.muted))
                    .accessibilityIdentifier(SignInID.resend)
            } else {
                Button(SignInWording.resend, action: resend)
                    .font(SignInType.hintStrong).foregroundColor(TrampColor.text)
                    .frame(minHeight: TrampMetrics.minTap)
                    .disabled(model.busy)
                    .accessibilityIdentifier(SignInID.resend)
            }
        }
        .multilineTextAlignment(.center)
    }
}
