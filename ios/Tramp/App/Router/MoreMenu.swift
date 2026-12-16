import SwiftUI

/// The places behind the pill's More slot, on a frosted card above the pill.
/// Everything behind it is darkened and blurred; a tap outside closes it.
struct MoreMenu: View {
    let tabs: [ShellTab]
    let selected: ShellTab
    let onSelect: (ShellTab) -> Void
    let onClose: () -> Void

    var body: some View {
        ZStack(alignment: .bottom) {
            Rectangle().fill(.ultraThinMaterial).overlay(Color.black.opacity(0.35))
                .ignoresSafeArea()
                .onTapGesture(perform: onClose)
                .accessibilityLabel("Close menu")
                .accessibilityAddTraits(.isButton)
            VStack(spacing: 4) {
                ForEach(tabs, id: \.self) { tab in row(tab) }
            }
            .padding(10)
            .background(RoundedRectangle(cornerRadius: 28, style: .continuous).fill(ShellPalette.glass))
            .background(RoundedRectangle(cornerRadius: 28, style: .continuous).fill(.ultraThinMaterial))
            .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous).stroke(Color.white.opacity(0.08)))
            .padding(.horizontal, 22)
            .padding(.bottom, 92)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier(ShellID.moreMenu)
        }
    }

    private func row(_ tab: ShellTab) -> some View {
        Button { onSelect(tab) } label: {
            HStack(spacing: 14) {
                NavIconView(icon: tab.icon, size: 20)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(tab == selected ? ShellPalette.navOn : ShellPalette.nav.opacity(0.08)))
                    .foregroundStyle(tab == selected ? ShellPalette.navOnText : ShellPalette.text)
                Text(tab.title).font(.custom("Outfit", size: 14.1).weight(.medium))
                    .foregroundStyle(ShellPalette.text)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 6)
            .frame(minHeight: 52)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(tab.title)
        .accessibilityIdentifier(tab.navID)
        .accessibilityAddTraits(tab == selected ? .isSelected : [])
    }
}
