import SwiftUI

/// The floating navigation pill (mockups/tramp-12-screens.html `.nav`): the shown place is a filled
/// capsule with its icon and name; the others are 52-point circles with their icon only.
/// Values are the mockup's `.light`/`.dark` tokens; ios-design-system's PillNav replaces this view in wave 2.
struct PillBar: View {
    let selected: ShellTab
    let groupShown: Bool
    let onSelect: (ShellTab) -> Void
    let onMore: () -> Void

    private var moreTabs: [ShellTab] { ShellTab.more(groupShown: groupShown) }
    private var moreIsOn: Bool { !ShellTab.pill.contains(selected) }

    var body: some View {
        HStack(spacing: 8) {
            ForEach(ShellTab.pill, id: \.self) { tab in
                slot(icon: tab.icon, title: tab.title, on: tab == selected, id: tab.navID) { onSelect(tab) }
            }
            slot(icon: moreIsOn ? selected.icon : .user, title: moreIsOn ? selected.title : "More",
                 on: moreIsOn, id: ShellID.more, action: onMore)
        }
        .padding(7)
        .background(Capsule().fill(ShellPalette.nav))
        .shadow(color: .black.opacity(0.35), radius: 17, x: 0, y: 14)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(ShellID.pill)
    }

    private func slot(icon: NavIcon, title: String, on: Bool, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            if on {
                HStack(spacing: 10) {
                    NavIconView(icon: icon, size: 18)
                    Text(title).font(.custom("Outfit", size: 14.1).weight(.medium)).lineLimit(1)
                }
                .padding(.leading, 16).padding(.trailing, 20)
                .frame(height: 52)
                .foregroundStyle(ShellPalette.navOnText)
                .background(Capsule().fill(ShellPalette.navOn))
            } else {
                NavIconView(icon: icon, size: 20)
                    .frame(width: 52, height: 52)
                    .foregroundStyle(ShellPalette.navOff)
                    .contentShape(Circle())
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityIdentifier(id)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// The shell's own colours, read from the mockup's tokens (`--nav`, `--navon`, `--navontx`, `--navoff`, `--bg`).
enum ShellPalette {
    static let nav = pair(light: 0x0E1116, dark: 0x1A1E25)
    static let navOn = pair(light: 0xFFFFFF, dark: 0x6AE6F9)
    static let navOnText = pair(light: 0x0B0C10, dark: 0x08090C)
    static let navOff = pair(light: 0x8B93A1, dark: 0x7D8592)
    static let background = pair(light: 0xEEF0F3, dark: 0x07080B)
    static let text = pair(light: 0x0B0C10, dark: 0xF5F7FA)
    static let muted = pair(light: 0x7A7F89, dark: 0x7D8592)
    static let glass = Color(UIColor { $0.userInterfaceStyle == .dark
        ? UIColor(red: 20 / 255, green: 24 / 255, blue: 30 / 255, alpha: 0.6)
        : UIColor(white: 1, alpha: 0.62) })

    private static func pair(light: UInt32, dark: UInt32) -> Color {
        Color(UIColor { $0.userInterfaceStyle == .dark ? rgb(dark) : rgb(light) })
    }

    private static func rgb(_ hex: UInt32) -> UIColor {
        UIColor(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
                blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}
