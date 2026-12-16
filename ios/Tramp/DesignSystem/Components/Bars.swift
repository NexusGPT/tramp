import SwiftUI

/// A section heading with an optional link on the right ("Needs you" … "See all", `.sec`). The heading
/// is 15/500 in the text colour. The link is an action and looks like one: it wears a chevron and a 44-point
/// tap area round the whole label (`.sec .lnk`: chevron 14, gap 2, min-height 44; drawn "4 more >" on To do).
/// A plain fact on the right ("1", "4 items") is `fact`: the same grey, no chevron, not a button.
struct SectionHeader: View {
    let title: String
    var linkTitle: String?
    var fact: String?
    var action: () -> Void = {}

    var body: some View {
        HStack(alignment: .center) {
            Text(title).font(TrampType.section).foregroundColor(TrampColor.text)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: TrampMetrics.Space.s)
            if let linkTitle {
                SectionLink(title: linkTitle, action: action)
            } else if let fact {
                Text(fact).font(TrampFont.font(12, .regular, relativeTo: .caption)).foregroundColor(TrampColor.muted) // .sec .fact
            }
        }
        .frame(minHeight: TrampMetrics.minTap)
    }
}

/// A text action beside a heading, as drawn (`.sec a`: 13.2 in the muted grey; `.sec .lnk .i`: a 14-point
/// chevron): the chevron marks it as an action, and its tap area is at least 44 x 44 round the whole label.
struct SectionLink: View {
    let title: String
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: TrampMetrics.Space.xxs) {
                Text(title).font(TrampFont.font(13.2, .regular, relativeTo: .subheadline))
                TrampIcon(name: .chevronRight, size: 14)
            }
            .foregroundColor(TrampColor.muted)
            .padding(.leading, TrampMetrics.Space.s)
            .frame(minWidth: TrampMetrics.minTap, minHeight: TrampMetrics.minTap, alignment: .trailing)
            .contentShape(Rectangle())
        }
        .buttonStyle(TrampPressStyle())
    }
}

/// The bar of a pushed screen (`.top3`): a round back (or close) button on the left, the title centred
/// in 15/500, an optional round button on the right. The title wraps to two lines at accessibility sizes.
/// When there is no right button an empty 44-point space keeps the title centred.
struct TopBar<Trailing: View>: View {
    enum Leading { case back, close }

    let title: String
    var leading: Leading = .back
    var leadingLabel: String?
    var onLeading: () -> Void
    let trailing: Trailing
    @Environment(\.dynamicTypeSize) private var typeSize

    init(title: String, leading: Leading = .back, leadingLabel: String? = nil, onLeading: @escaping () -> Void,
         @ViewBuilder trailing: () -> Trailing) {
        self.title = title
        self.leading = leading
        self.leadingLabel = leadingLabel
        self.onLeading = onLeading
        self.trailing = trailing()
    }

    var body: some View {
        HStack(spacing: TrampMetrics.Space.xs) {
            RoundIconButton(icon: leading == .back ? .arrowLeft : .x,
                            label: leadingLabel ?? (leading == .back ? "Back" : "Close"),
                            diameter: 40, action: onLeading)
            Text(title).font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .lineLimit(typeSize.isAccessibilitySize ? 2 : 1).minimumScaleFactor(0.85)
                .multilineTextAlignment(.center).frame(maxWidth: .infinity)
                .accessibilityAddTraits(.isHeader)
            trailing.frame(minWidth: TrampMetrics.minTap, minHeight: TrampMetrics.minTap)
        }
        .padding(.top, 11) // 13 drawn, less the 2 points the 44 tap area adds round a 40 circle
    }
}

extension TopBar where Trailing == EmptyView {
    init(title: String, leading: Leading = .back, leadingLabel: String? = nil, onLeading: @escaping () -> Void) {
        self.init(title: title, leading: leading, leadingLabel: leadingLabel, onLeading: onLeading) { EmptyView() }
    }
}
