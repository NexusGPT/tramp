import SwiftUI

/// One centre (mockup #zs11 `.gr`): the matched ring, the name on up to two lines, who works it and what
/// waits, the waiting amount in whole euros and a state tag. A tap opens the centre's To do; the Renew
/// tag opens Connections.
struct GroupRow: View {
    let item: GetGroupResponseShownEntitiesItem
    /// The centre's colour, the same as its share in the hero's bar.
    var color: Color = TrampColor.cyanDeep
    var open: () -> Void = {}
    var renew: () -> Void = {}

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let tag = GroupText.tag(item)
        HStack(alignment: typeSize.isAccessibilitySize ? .top : .center, spacing: 14) {
            // The ring has a fixed size, so its number does too (at the largest text it read "9…").
            MonthRing(percent: item.matched.percent, size: .small, color: color).dynamicTypeSize(...DynamicTypeSize.large)
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 6) {
                    words
                    trailing(tag, alignment: .leading)
                }
            } else {
                words
                Spacer(minLength: TrampMetrics.Space.s)
                trailing(tag, alignment: .trailing)
            }
        }
        .padding(.horizontal, TrampMetrics.Space.l)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: TrampMetrics.Radius.row, style: .continuous).fill(TrampColor.card))
        .trampCardShadow()
        .contentShape(RoundedRectangle(cornerRadius: TrampMetrics.Radius.row, style: .continuous))
        // The row is one control (its tag, when Renew, is a second one inside it).
        .onTapGesture(perform: open)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(GroupText.rowLabel(item))
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default, open)
        .accessibilityActions {
            if tag.kind == .renew || tag.kind == .connect { Button(tag.text, action: renew) }
        }
        .accessibilityIdentifier(GroupID.row)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(item.entity.name)
                .font(TrampFont.font(15, .medium, relativeTo: .body))
                .foregroundColor(TrampColor.text)
                .lineLimit(3)
                .fixedSize(horizontal: false, vertical: true)
            Text(GroupText.detail(item))
                .font(TrampType.detail)
                .foregroundColor(TrampColor.muted)
                .lineLimit(2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .layoutPriority(1)
    }

    private func trailing(_ tag: (text: String, kind: GroupText.TagKind), alignment: HorizontalAlignment) -> some View {
        VStack(alignment: alignment, spacing: 6) {
            Text(EuroParts(cents: item.waiting.total.cents).whole)
                .font(TrampFont.font(17, .semibold, relativeTo: .body))
                .foregroundColor(TrampColor.text)
                .monospacedDigit()
                .lineLimit(1)
                .fixedSize()
            if tag.kind == .renew || tag.kind == .connect {
                Button(action: renew) { StateTag(text: tag.text, kind: .waiting) }
                    .buttonStyle(TrampPressStyle())
                    .frame(minHeight: 24)
                    .contentShape(Rectangle().inset(by: -10))
                    .accessibilityIdentifier(GroupID.renew)
            } else {
                StateTag(text: tag.text, kind: tag.kind == .late ? .late : .ok)
            }
        }
    }
}
