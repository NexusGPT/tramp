import SwiftUI

/// A filter or picker chip in the web look (`.wl .chip`): a white capsule with the small raised shadow,
/// at the 44-point tap floor. `selected` takes the selection ink (`--sel`, white text in light, near-black
/// in dark): the chosen value reads on the control itself. `.entity` is the company picker: the same white
/// chip with the tramp mark in the text colour (the web look draws no dark chip).
struct Chip: View {
    enum Style { case plain, entity }

    let title: String
    var selected = false
    var style: Style = .plain
    var leadingDot: Color?
    var count: String?
    var trailingIcon: TrampIconName?
    var action: () -> Void = {}

    var body: some View {
        Button(action: action) {
            HStack(spacing: TrampMetrics.Space.s) {
                if style == .entity { TrampMark(width: 26) }
                if let leadingDot { Circle().fill(leadingDot).frame(width: 8, height: 8) }
                if let count { Text(count).font(TrampFont.font(12.5, .semibold, relativeTo: .subheadline)) }
                Text(title).font(TrampType.chip).lineLimit(1).fixedSize()
                if let trailingIcon { TrampIcon(name: trailingIcon, size: TrampMetrics.Size.iconSmall) }
            }
            .padding(.horizontal, 14)
            .frame(minHeight: TrampMetrics.Size.chip)
            .foregroundColor(selected ? TrampColor.selectionText : TrampColor.text)
            .background(Capsule().fill(selected ? TrampColor.selection : TrampColor.card))
            .modifier(RaisedUnlessSelected(selected: selected))
            .contentShape(Capsule())
        }
        .buttonStyle(TrampPressStyle())
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// The small raised shadow of a white chip; a selected chip is ink and needs none.
private struct RaisedUnlessSelected: ViewModifier {
    let selected: Bool
    func body(content: Content) -> some View {
        if selected { content } else { content.trampShadow(.raised) }
    }
}
