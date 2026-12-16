import SwiftUI

/// The matched share of a month as a ring (Matched: 96-point ring, "94%"; Group rows: 44-point ring with
/// the number inside). `percent` nil = no payment this month: an empty ring and a dash.
struct MonthRing: View {
    enum Size { case large, small }

    let percent: Int?
    var size: Size = .large
    var label: String?
    var caption: String?
    /// The ring's colour: the deep cyan of progress (`.wl .bar .f`). A screen may pass another.
    var color: Color = TrampColor.cyanDeep

    private var diameter: CGFloat { size == .large ? 96 : 44 }
    private var lineWidth: CGFloat { size == .large ? 10 : 5 }
    private var shown: String { percent.map { "\($0)%" } ?? "–" }

    var body: some View {
        HStack(spacing: 18) {
            ring
            if size == .large, label != nil || caption != nil {
                VStack(alignment: .leading, spacing: 4) {
                    if let label {
                        Text(label.uppercased()).font(TrampType.label).tracking(TrampType.labelTracking)
                            .foregroundColor(TrampColor.muted)
                    }
                    Text(shown).font(TrampType.display).tracking(TrampType.displayTracking).foregroundColor(TrampColor.text)
                        .monospacedDigit()
                    if let caption {
                        Text(caption).font(TrampFont.font(12.5, .regular, relativeTo: .subheadline))
                            .foregroundColor(TrampColor.muted)
                    }
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel([label, percent.map { "\($0) percent matched" } ?? "nothing to match", caption]
            .compactMap { $0 }.joined(separator: ", "))
    }

    private var ring: some View {
        ZStack {
            Circle().stroke(TrampColor.track, lineWidth: lineWidth)
            Circle()
                .trim(from: 0, to: CGFloat(min(max(percent ?? 0, 0), 100)) / 100)
                .stroke(color, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round))
                .rotationEffect(.degrees(-90))
            if size == .small {
                Text(shown).font(TrampFont.font(11, .semibold, relativeTo: .caption2)).foregroundColor(TrampColor.text)
                    .monospacedDigit().minimumScaleFactor(0.6).lineLimit(1).padding(4)
            }
        }
        .padding(lineWidth / 2)
        .frame(width: diameter, height: diameter)
    }
}
