import SwiftUI

/// One "Needs you" card (mockup `.k`): the coloured tile, the stage total, the stage name, one line of
/// what waits, a tick bar and the foot ("2 late · of 3"). Tapping it opens the stage's first item.
struct ToDoStageCard: View {
    let model: ToDoCardModel
    let open: (AppRoute) -> Void

    var body: some View {
        Button { if let route = model.route { open(route) } } label: { content }
            .buttonStyle(TrampPressStyle())
            .disabled(model.route == nil)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel([model.title, EuroParts(cents: model.cents).full, model.subtitle,
                                 model.footLeft, model.footRight].filter { !$0.isEmpty }.joined(separator: ", "))
            .accessibilityAddTraits(.isButton)
            .accessibilityIdentifier(ToDoID.card(model.kind))
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                TrampIcon(name: model.tile.icon, size: TrampMetrics.Size.iconSmall)
                    .foregroundColor(model.tile.ink ? TrampColor.ink : .white)
                    .frame(width: 38, height: 38)
                    .background(RoundedRectangle(cornerRadius: 11, style: .continuous).fill(model.tile.color))
                Spacer(minLength: 6)
                MoneyText(cents: model.cents, font: TrampFont.font(13.6, .semibold, relativeTo: .body), baseSize: 13.6)
            }
            Text(model.title)
                .font(TrampFont.font(13.6, .semibold, relativeTo: .body))
                .foregroundColor(TrampColor.text)
                .padding(.top, 21)
            Text(model.subtitle)
                .font(TrampFont.font(11.4, .regular, relativeTo: .caption))
                .foregroundColor(TrampColor.muted)
                .lineSpacing(2)
                .lineLimit(3)
                .frame(maxWidth: .infinity, minHeight: 32, alignment: .topLeading)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 4)
            Spacer(minLength: 0)
            ToDoTicks(fill: model.fill, color: model.barColor).padding(.top, 14)
            HStack {
                Text(model.footLeft).foregroundColor(model.footLeftKind.color)
                Spacer(minLength: 4)
                Text(model.footRight).foregroundColor(TrampColor.muted)
            }
            .font(TrampFont.font(11.4, .medium, relativeTo: .caption))
            .lineLimit(1)
            .padding(.top, 10)
        }
        .padding(.horizontal, 16).padding(.top, 18).padding(.bottom, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(RoundedRectangle(cornerRadius: 24, style: .continuous).fill(TrampColor.card))
        .trampCardShadow()
    }
}

/// The tick bar of a stage card: a filled part, then thin ticks for the rest (mockup `.ticks`).
struct ToDoTicks: View {
    let fill: Double
    let color: Color

    var body: some View {
        GeometryReader { geo in
            let filled = geo.size.width * min(1, max(0, fill))
            let ticks = max(0, Int((geo.size.width - filled) / 9))
            HStack(spacing: 3) {
                if filled > 0 {
                    RoundedRectangle(cornerRadius: 5, style: .continuous).fill(color).frame(width: max(14, filled - 3))
                }
                ForEach(0..<ticks, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: 3, style: .continuous).fill(TrampColor.track)
                }
            }
        }
        .frame(height: 14)
        .accessibilityHidden(true)
    }
}
