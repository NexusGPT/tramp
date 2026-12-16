import SwiftUI

/// One line of a list (mockup `.item`): initials circle, a title on up to two lines, a detail line, and
/// on the right the amount with its state ("31 days late"). At accessibility text sizes the amount moves
/// under the title so no amount is ever cut.
struct ItemRow: View {
    /// The state under the amount, drawn as a dot and a word (`.wl .cardrow .r>.late::before`): red only
    /// for late; waiting and done are grey words after an amber or green dot.
    enum Status { case late, waiting, ok, neutral
        /// The colour of the state's word: the late red, else the muted grey.
        var color: Color { self == .late ? TrampColor.late : TrampColor.muted }

        var label: StateLabel.Kind {
            switch self {
            case .late: return .late
            case .waiting: return .waiting
            case .ok: return .ok
            case .neutral: return .neutral
            }
        }
    }

    let title: String
    var detail: String?
    var cents: Int?
    var status: String?
    var statusKind: Status = .neutral
    var orbTone: Orb.Tone?
    var orbInitials: String?

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(alignment: typeSize.isAccessibilitySize ? .top : .center, spacing: TrampMetrics.Space.l) {
            Orb(initials: orbInitials ?? Orb.initials(of: title), tone: orbTone ?? .forName(title))
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 4) {
                    titleBlock
                    trailing(alignment: .leading)
                }
            } else {
                titleBlock // fills the width itself: one 16-point gap to the amount, as drawn (.item gap:16px)
                trailing(alignment: .trailing)
            }
        }
        .padding(.vertical, 10)
        .frame(minHeight: TrampMetrics.minTap)
        .accessibilityElement(children: .combine)
    }

    private var titleBlock: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(TrampType.rowTitle)
                .foregroundColor(TrampColor.text)
                .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                .fixedSize(horizontal: false, vertical: true)
            if let detail {
                Text(detail)
                    .font(TrampType.rowDetail)
                    .foregroundColor(TrampColor.muted)
                    .lineLimit(typeSize.isAccessibilitySize ? nil : 2) // wraps like the drawing's <small>; never cut
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private func trailing(alignment: HorizontalAlignment) -> some View {
        if cents != nil || status != nil {
            VStack(alignment: alignment, spacing: 2) {
                if let cents { MoneyText(cents: cents) }
                if let status { StateLabel(text: status, kind: statusKind.label) }
            }
            .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
            .layoutPriority(1)
        }
    }
}

/// An ItemRow on its own card (`.wl .cardrow`): the one card of the web look, radius 20, one shadow.
struct CardRow<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        content()
            .padding(.horizontal, TrampMetrics.Space.l)
            .padding(.vertical, 4)
            .modifier(WebCard())
    }
}
