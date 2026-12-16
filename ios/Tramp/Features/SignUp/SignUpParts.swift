import SwiftUI

/// The bar of a sign-up step (mockup `.top3`): a back button or an empty 40-point slot, the centred
/// title, and "1 of 3" on the right.
struct SignUpBar: View {
    let title: String
    var position: Int?
    var onBack: (() -> Void)?

    var body: some View {
        ZStack {
            Text(title).font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .accessibilityAddTraits(.isHeader)
            HStack {
                if let onBack {
                    RoundIconButton(icon: .arrowLeft, label: "Back", diameter: 40, action: onBack)
                        .accessibilityIdentifier(SignUpID.back)
                } else {
                    Color.clear.frame(width: 40, height: 1)
                }
                Spacer()
                if let position {
                    Text(SignUpCopy.position(position))
                        .font(TrampFont.font(13, .regular, relativeTo: .footnote))
                        .foregroundColor(TrampColor.muted)
                        .accessibilityIdentifier(SignUpID.stepCount)
                }
            }
        }
        // As drawn (`.top3`): a bar with no back button is only as tall as its title.
        .frame(minHeight: onBack == nil ? 20 : TrampMetrics.minTap)
        .padding(.top, 13)
    }
}

/// A labelled text field on a card (mockup `.fld`): the small grey label above the typed value.
struct SignUpField: View {
    let label: String
    @Binding var text: String
    var placeholder = ""
    var id: String
    var content: UITextContentType?
    var keyboard: UIKeyboardType = .default
    var capitalization: TextInputAutocapitalization = .words
    var onSubmit: () -> Void = {}

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(TrampFont.font(11.5, .regular, relativeTo: .caption)).foregroundColor(TrampColor.muted)
            TextField("", text: $text, prompt: Text(placeholder).foregroundColor(TrampColor.muted))
                .font(TrampFont.font(15, .medium, relativeTo: .body))
                .foregroundColor(TrampColor.text)
                .textContentType(content)
                .keyboardType(keyboard)
                .textInputAutocapitalization(capitalization)
                .autocorrectionDisabled()
                .submitLabel(.continue)
                .onSubmit(onSubmit)
                .accessibilityLabel(label)
                .accessibilityIdentifier(id)
        }
        .padding(.horizontal, 16).padding(.vertical, 12)
        .frame(maxWidth: .infinity, minHeight: 58, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(TrampColor.card))
        .trampCardShadow()
    }
}

/// A step's big question and its grey explanation (drawn 24/600 and 13.5/400).
struct SignUpQuestion: View {
    let title: String
    let detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(TrampFont.font(24, .semibold, relativeTo: .title)).tracking(-0.48)
                .foregroundColor(TrampColor.text).accessibilityAddTraits(.isHeader)
            Text(detail).font(TrampType.body).foregroundColor(TrampColor.muted).lineSpacing(4)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
    }
}

/// The error line under a step's main button; announced, and never only a colour.
struct SignUpErrorLine: View {
    let text: String?

    var body: some View {
        if let text {
            HStack(alignment: .top, spacing: 8) {
                TrampIcon(name: .circleAlert, size: TrampMetrics.Size.iconSmall)
                Text(text).font(TrampType.detail).fixedSize(horizontal: false, vertical: true)
            }
            .foregroundColor(TrampColor.late)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier(SignUpID.error)
        }
    }
}

/// The primary button of a step, dimmed while it cannot be used or a call is in flight.
struct SignUpPrimary: View {
    let title: String
    let id: String
    var enabled = true
    var working = false
    let action: () -> Void

    var body: some View {
        TrampButton(title: working ? "…" : title, action: action)
            .disabled(!enabled || working)
            .opacity(enabled ? 1 : 0.45)
            .accessibilityLabel(title)
            .accessibilityValue(working ? "Working" : "")
            .accessibilityIdentifier(id)
    }
}
