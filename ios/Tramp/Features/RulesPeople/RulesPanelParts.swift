import SwiftUI

/// A panel rising over the screen (mockup org-parts `.sheet`): the grab bar, a title, its content.
/// The screen behind is darkened and blurred (popups darken and blur everything behind).
struct RulesPanel<Content: View>: View {
    let title: String
    let close: () -> Void
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Capsule().fill(TrampColor.track).frame(width: 40, height: 5)
                .frame(maxWidth: .infinity).padding(.top, 8)
            HStack {
                Text(title).font(TrampFont.font(17, .semibold, relativeTo: .headline)).foregroundColor(TrampColor.text)
                    .accessibilityAddTraits(.isHeader)
                Spacer()
                Button(action: close) {
                    TrampIcon(name: .x, size: 16).foregroundColor(TrampColor.muted)
                        .frame(width: TrampMetrics.minTap, height: TrampMetrics.minTap)
                }
                .accessibilityLabel(RulesPeopleCopy.close)
                .accessibilityIdentifier(RulesID.sheetClose)
            }
            .padding(.top, 6)
            content()
        }
        .padding(.horizontal, 22).padding(.bottom, 34)
        .background(UnevenRoundedRectangle(topLeadingRadius: 30, topTrailingRadius: 30, style: .continuous)
            .fill(TrampColor.card).ignoresSafeArea(edges: .bottom))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(RulesID.sheet)
    }
}

/// A labelled text field on the panel (mockup `.fld`): small label, the value under it.
struct RulesField: View {
    let label: String
    @Binding var text: String
    var placeholder = ""
    let id: String
    var keyboard: UIKeyboardType = .default
    var content: UITextContentType?
    var capitalization: TextInputAutocapitalization = .words

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(TrampFont.font(11.5, .regular, relativeTo: .caption)).foregroundColor(TrampColor.muted)
            TextField("", text: $text, prompt: Text(placeholder).foregroundColor(TrampColor.muted))
                .font(TrampFont.font(15, .medium, relativeTo: .body)).foregroundColor(TrampColor.text)
                .keyboardType(keyboard).textContentType(content)
                .textInputAutocapitalization(capitalization).autocorrectionDisabled()
                .accessibilityLabel(label).accessibilityIdentifier(id)
        }
        .padding(.horizontal, 18).padding(.vertical, 10)
        .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(TrampColor.cardSecondary))
    }
}

/// Three choices in one track, the chosen one raised (mockup `.seg3`).
struct RulesSegments<Value: Hashable>: View {
    let options: [(Value, String)]
    @Binding var selection: Value
    let id: String

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.0) { value, title in
                let on = value == selection
                Button { selection = value } label: {
                    Text(title).font(TrampFont.font(13, on ? .medium : .regular, relativeTo: .subheadline))
                        .foregroundColor(on ? TrampColor.text : TrampColor.muted)
                        .lineLimit(1).minimumScaleFactor(0.8)
                        .frame(maxWidth: .infinity, minHeight: 38)
                        .background(Capsule().fill(on ? TrampColor.pill : .clear).modifier(RaisedIf(on: on)))
                        .contentShape(Capsule())
                }
                .buttonStyle(TrampPressStyle())
                .frame(minHeight: TrampMetrics.minTap)
                .accessibilityAddTraits(on ? .isSelected : [])
                .accessibilityIdentifier("\(id).\(value)")
            }
        }
        .padding(3)
        .background(Capsule().fill(TrampColor.cardSecondary))
    }

    private struct RaisedIf: ViewModifier {
        let on: Bool
        func body(content: Content) -> some View { if on { content.trampCardShadow() } else { content } }
    }
}

/// A tick box and its label (mockup `.chk`), the whole row a 44-point target.
struct RulesCheckRow: View {
    let title: String
    let on: Bool
    let id: String
    let toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            HStack(spacing: 12) {
                RoundedRectangle(cornerRadius: 7, style: .continuous)
                    .fill(on ? TrampColor.cyan : Color.clear)
                    .overlay(RoundedRectangle(cornerRadius: 7, style: .continuous)
                        .strokeBorder(on ? Color.clear : TrampColor.track, lineWidth: 2))
                    .overlay(TrampIcon(name: .check, size: 14).foregroundColor(TrampColor.ink).opacity(on ? 1 : 0))
                    .frame(width: 24, height: 24)
                Text(title).font(TrampFont.font(14, .regular, relativeTo: .body)).foregroundColor(TrampColor.text)
                    .lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(minHeight: TrampMetrics.minTap)
            .contentShape(Rectangle())
        }
        .buttonStyle(TrampPressStyle())
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier(id)
    }
}
