import SwiftUI

/// The threshold track (mockup `.tk`): an 8-point track, the cyan fill, a white knob with a cyan halo,
/// the value in a dark bubble above it, and the €0 · middle · top scale under it. €50 steps.
struct RulesThresholdSlider: View {
    let cents: Int
    let editable: Bool
    var save: (Int) -> Void = { _ in }
    /// The value under the finger while dragging; nil shows the stored value.
    @State private var dragged: Int?

    private var shown: Int { dragged ?? cents }
    private var top: Int { RulesPeopleRules.scaleTop(cents) }
    private static let fill = Color(trampHex: "2FC9E8")

    var body: some View {
        VStack(spacing: 1) { // the drawn 10 between track and scale, less the knob's 9 over the 8-point track
            GeometryReader { geo in
                let width = geo.size.width
                let x = width * CGFloat(shown) / CGFloat(top)
                ZStack(alignment: .leading) {
                    Capsule().fill(TrampColor.track).frame(height: 8)
                    Capsule().fill(Self.fill).frame(width: max(8, x), height: 8)
                    Circle().fill(Color.white).frame(width: 26, height: 26)
                        .shadow(color: Color(trampHex: "10182840"), radius: 4, y: 2)
                        .overlay(Circle().stroke(Self.fill.opacity(0.25), lineWidth: 4).padding(-4))
                        .opacity(editable ? 1 : 0.85)
                        .offset(x: x - 13)
                    Text(RulesPeopleCopy.euros(shown))
                        .font(TrampFont.font(12.5, .semibold, relativeTo: .subheadline))
                        .foregroundColor(TrampColor.background).monospacedDigit()
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(TrampColor.text))
                        .fixedSize()
                        .position(x: min(max(x, 30), width - 30), y: -18)
                }
                .frame(height: 26)
                .contentShape(Rectangle())
                .gesture(editable ? drag(width: width) : nil)
            }
            .frame(height: 26)
            .padding(.top, 21) // with the card's 14: the drawn 44 above the track, less the knob's 9
            .padding(.horizontal, 6)
            HStack {
                Text("€0"); Spacer(); Text(RulesPeopleCopy.euros(top / 2)); Spacer(); Text(RulesPeopleCopy.euros(top))
            }
            .font(TrampFont.font(11, .regular, relativeTo: .caption2)).foregroundColor(TrampColor.muted)
            .accessibilityHidden(true)
        }
        .onChange(of: cents) { dragged = nil }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(RulesPeopleCopy.thresholdHeading)
        .accessibilityValue(RulesPeopleCopy.euros(shown))
        .accessibilityAdjustableAction { direction in
            guard editable else { return }
            let next = direction == .increment ? cents + 5_000 : cents - 5_000
            save(min(top, max(0, next)))
        }
        .accessibilityIdentifier(RulesID.slider)
    }

    private func drag(width: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { v in
                dragged = RulesPeopleRules.snapped(Double(v.location.x / max(width, 1)) * Double(top), top: top)
            }
            .onEnded { _ in
                // The knob stays under the finger until the stored value moves (saved, or put back).
                if let value = dragged { if value == cents { dragged = nil } else { save(value) } }
            }
    }
}
