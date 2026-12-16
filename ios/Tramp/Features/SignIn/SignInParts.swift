import SwiftUI

/// The tramp logo with its word, as drawn on Sign-in (mockup `#logo`, the view box 0 90 512 330 of
/// docs/design/tramp-logo.svg). Reads the design system's vendored SVG; proposed to ios-design-system
/// as a shared `TrampLogo` (lane report), the design system has the wave mark alone.
struct SignInLogo: View {
    var width: CGFloat = 132

    var body: some View {
        let crop = CGRect(x: 0, y: 90, width: 512, height: 330)
        if let doc = SVGDocument.named("tramp-logo") {
            CroppedSVG(document: doc, box: crop)
                .fill(TrampColor.text)
                .frame(width: width, height: width * crop.height / crop.width)
                .accessibilityElement()
                .accessibilityLabel("tramp")
        }
    }
}

/// An SVG path drawn from a chosen part of its view box.
private struct CroppedSVG: Shape {
    let document: SVGDocument
    let box: CGRect

    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width / box.width, rect.height / box.height)
        var t = CGAffineTransform(translationX: rect.midX - box.width * scale / 2, y: rect.midY - box.height * scale / 2)
        t = t.scaledBy(x: scale, y: scale).translatedBy(x: -box.minX, y: -box.minY)
        return Path(document.path.copy(using: &t) ?? document.path)
    }
}

/// The email field card (mockup `.fld`: card colour, radius 20, padding 12 × 16, label over value).
struct SignInEmailField: View {
    @Binding var email: String
    var onSubmit: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(SignInWording.emailLabel).font(TrampType.rowDetail).foregroundColor(TrampColor.muted)
            TextField("", text: $email, prompt: Text(SignInWording.emailPlaceholder).foregroundColor(TrampColor.muted))
                .font(TrampType.barTitle)
                .foregroundColor(TrampColor.text)
                .textContentType(.emailAddress)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.send)
                .onSubmit(onSubmit)
                .accessibilityLabel(SignInWording.emailLabel)
                .accessibilityIdentifier(SignInID.email)
        }
        .padding(.vertical, 12).padding(.horizontal, TrampMetrics.Space.l)
        .frame(maxWidth: .infinity, minHeight: TrampMetrics.minTap, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(TrampColor.card))
        .trampCardShadow()
    }
}

/// The one line under the controls: a wrong code, a lock, or the contract's wording of a failure.
/// An icon goes with the colour, so the state is never told by colour alone.
struct SignInNoticeLine: View {
    let notice: SignInModel.Notice
    let now: Date
    @ScaledMetric(relativeTo: .subheadline) private var iconSize = TrampMetrics.Size.iconSmall
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // Beside the words at normal sizes; above them at accessibility sizes, so the icon never floats apart.
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 6))
                                                  : AnyLayout(HStackLayout(alignment: .center, spacing: 6))
        layout {
            TrampIcon(name: icon, size: iconSize)
            Text(text).font(SignInType.hintStrong).fixedSize(horizontal: false, vertical: true)
        }
        .foregroundColor(TrampColor.late)
        .frame(maxWidth: .infinity)
        .multilineTextAlignment(.center)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(SignInID.notice)
    }

    private var icon: TrampIconName {
        if case .locked = notice { return .clock }
        return .circleAlert
    }

    private var text: String {
        switch notice {
        case .wrongCode: return SignInWording.wrongCode
        case .locked(let until):
            return SignInWording.locked(minutes: max(1, Int((until.timeIntervalSince(now) / 60).rounded(.up))))
        case .failure(let words): return words
        }
    }
}
