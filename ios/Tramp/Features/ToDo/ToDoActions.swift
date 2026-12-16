import SwiftUI

/// The three quick actions under the amount (mockup `.acts`): Take a photo (the one cyan action),
/// Pay a bill, Ask supplier. An action with nothing to act on is shown dimmed and does nothing.
struct ToDoActions: View {
    struct Action: Identifiable {
        let id: String
        let title: String
        let icon: TrampIconName
        let main: Bool
        let enabled: Bool
        let perform: () -> Void
    }

    let actions: [Action]
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // At accessibility text sizes the three actions stack, each label beside its icon, unbroken.
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10)) : AnyLayout(HStackLayout(alignment: .top, spacing: 13))
        layout {
            ForEach(actions) { action in
                Button(action: action.perform) { label(action) }
                    .buttonStyle(TrampPressStyle())
                    .disabled(!action.enabled)
                    .opacity(action.enabled ? 1 : 0.45)
                    .accessibilityLabel(action.title)
                    .accessibilityIdentifier(action.id)
            }
        }
    }

    private func label(_ action: Action) -> some View {
        let stacked = typeSize.isAccessibilitySize
        let layout = stacked ? AnyLayout(HStackLayout(spacing: 14)) : AnyLayout(VStackLayout(spacing: 10))
        return layout {
            TrampIcon(name: action.icon)
                .foregroundColor(action.main ? TrampColor.ink : TrampColor.text)
                .frame(minWidth: stacked ? 58 : nil, maxWidth: stacked ? 58 : .infinity, minHeight: 58)
                .background(plate(main: action.main))
            Text(action.title)
                .font(TrampFont.font(12.3, .medium, relativeTo: .footnote))
                .foregroundColor(TrampColor.text)
                .multilineTextAlignment(stacked ? .leading : .center)
                .fixedSize(horizontal: false, vertical: true)
            if stacked { Spacer(minLength: 0) }
        }
        .frame(maxWidth: .infinity)
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func plate(main: Bool) -> some View {
        let shape = RoundedRectangle(cornerRadius: 29, style: .continuous)
        if main {
            shape.fill(TrampColor.cyan)
                .shadow(color: TrampColor.cyanDeep.opacity(0.35), radius: 12, y: 10)
        } else {
            shape.fill(TrampColor.pill).trampCardShadow()
        }
    }
}
