import SwiftUI

/// The floating menu in the web look (`.wl .nav`, phone-web.js line 86-90): a white pill with the
/// floating shadow, 64 high with 6 of padding; every item is a fixed 78 x 52 slot with its icon (18) over
/// its word (11/500). The open page sits on the grey chip pill in the text colour; the others are muted.
/// The geometry never changes with the open page, so no item moves when the page changes.
/// The shell owns which tabs exist and their identifiers (`nav.*`); this view only draws them.
struct PillNav: View {
    struct Item: Identifiable, Hashable {
        let id: String           // the accessibility identifier, e.g. "nav.todo"
        let title: String
        let icon: TrampIconName
    }

    let items: [Item]
    @Binding var selection: String

    var body: some View {
        HStack(spacing: TrampMetrics.Space.xxs) {
            ForEach(items) { item in
                let on = item.id == selection
                Button { selection = item.id } label: { slot(for: item, on: on) }
                    .buttonStyle(TrampPressStyle())
                    .accessibilityLabel(item.title)
                    .accessibilityIdentifier(item.id)
                    .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(TrampMetrics.Size.navPadding)
        .frame(height: TrampMetrics.Size.navHeight)
        .background(Capsule().fill(TrampColor.nav))
        .trampShadow(.floating)
        .animation(.easeOut(duration: 0.2), value: selection)
    }

    private func slot(for item: Item, on: Bool) -> some View {
        VStack(spacing: 3) {
            TrampIcon(name: item.icon, size: TrampMetrics.Size.navIcon)
            Text(item.title)
                .font(TrampType.navLabel)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .dynamicTypeSize(...DynamicTypeSize.xLarge) // a fixed slot: the word may not push its neighbours
        }
        .frame(width: TrampMetrics.Size.navItemWidth, height: TrampMetrics.Size.navItem)
        .foregroundColor(on ? TrampColor.navOnText : TrampColor.navOff)
        .background(Capsule().fill(on ? TrampColor.navOn : Color.clear))
        .contentShape(Capsule())
    }
}

extension PillNav.Item {
    /// The four tabs as drawn in the web look (To do, Bills, Matched, More with the grid glyph,
    /// rough.js line 177), with gallery identifiers. The shell builds its own list with the `nav.*`
    /// identifiers it owns (FeatureRegistry.swift `A11yID.Nav`).
    static let drawn: [PillNav.Item] = [
        .init(id: "gallery.nav.todo", title: "To do", icon: .listChecks),
        .init(id: "gallery.nav.bills", title: "Bills", icon: .receipt),
        .init(id: "gallery.nav.matched", title: "Matched", icon: .link),
        .init(id: "gallery.nav.more", title: "More", icon: .layoutGrid),
    ]
}
