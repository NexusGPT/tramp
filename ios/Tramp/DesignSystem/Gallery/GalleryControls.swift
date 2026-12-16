import SwiftUI

/// The states: tags (a short label on a pale ground) and the dot-and-word line of a row.
struct GalleryTags: View {
    var body: some View {
        VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
            HStack(spacing: TrampMetrics.Space.s) {
                StateTag(text: "Waiting", kind: .waiting)
                StateTag(text: "Matched", kind: .ok)
                StateTag(text: "Late", kind: .late)
                StateTag(text: "You", kind: .cyan)
                StateTag(text: "Next")
            }
            HStack(spacing: TrampMetrics.Space.l) {
                StateLabel(text: "31 days late", kind: .late)
                StateLabel(text: "Due tomorrow", kind: .waiting)
                StateLabel(text: "Matched", kind: .ok)
                StateLabel(text: "Draft")
            }
        }
    }
}

/// Every button kind and size.
struct GalleryButtons: View {
    var body: some View {
        VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
            TrampButtonPair(primary: TrampButton(title: "Approve", icon: .check, kind: .primary) {},
                            secondary: TrampButton(title: "Reject", kind: .secondary) {})
            TrampButton(title: "Send back", kind: .secondary) {}
            TrampButton(title: "Cancel", kind: .ghost) {}
            HStack(spacing: TrampMetrics.Space.s) {
                TrampButton(title: "Invite", icon: .userPlus, size: .compact) {}
                TrampButton(title: "Renew", kind: .secondary, size: .compact) {}
                Spacer(minLength: 0)
                RoundIconButton(icon: .bell, label: "Notifications", showsDot: true)
                RoundIconButton(icon: .search, label: "Search", diameter: 40)
            }
        }
    }
}

/// The bar of a pushed screen and the section heading, with a link and with a plain fact.
struct GalleryBars: View {
    var body: some View {
        VStack(alignment: .leading, spacing: TrampMetrics.Space.s) {
            TopBar(title: "Approve a bill", onLeading: {}) {
                RoundIconButton(icon: .image, label: "Open the bill's file", diameter: 40)
            }
            TopBar(title: "Ask the supplier", leading: .close, onLeading: {})
            SectionHeader(title: "Needs you", linkTitle: "See all")
            SectionHeader(title: "Up next", fact: "4 items")
        }
    }
}

/// The controls in their held state, as a finger on them shows it.
struct GalleryPressed: View {
    var body: some View {
        VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
            HStack(spacing: TrampMetrics.Space.s) {
                Chip(title: "All", selected: true)
                Chip(title: "Late")
                Chip(title: "Aurore", style: .entity, trailingIcon: .chevronDown)
            }
            TrampButtonPair(primary: TrampButton(title: "Approve", icon: .check) {},
                            secondary: TrampButton(title: "Reject", kind: .secondary) {})
            SectionHeader(title: "Needs you", linkTitle: "See all")
            PillNav(items: PillNav.Item.drawn, selection: .constant(PillNav.Item.drawn[1].id))
                .frame(maxWidth: .infinity)
        }
        .environment(\.trampShowsPressed, true)
    }
}
