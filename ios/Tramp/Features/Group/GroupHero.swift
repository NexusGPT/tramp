import SwiftUI

/// The frosted hero (mockup #zs11 `.night`): "WAITING IN 3 CENTRES · 11 ITEMS", the group total, the
/// share of each centre as one bar, and its legend ("Aurore 72%").
struct GroupHero: View {
    let group: GetGroupResponseShown
    let kindWord: (singular: String, plural: String)?

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 0) {
                HeroAmount(label: label, cents: group.waiting.total.cents, amountIdentifier: GroupID.waitingTotal)
                    .accessibilityIdentifier(GroupID.waitingCount)
                GroupShareBar(shares: shares).padding(.top, 14)
                legend.padding(.top, 10)
            }
        }
    }

    private var label: String {
        GroupText.waitingLabel(entities: group.entities.count, plural: kindWord?.plural, singular: kindWord?.singular)
            + " · " + GroupText.items(group.waiting.count)
    }

    private var shares: [GroupShareBar.Share] {
        group.entities.enumerated().map { i, e in
            .init(id: e.entity.id, percent: e.shareOfWaitingPercent, color: GroupPalette.color(i))
        }
    }

    private var legend: some View {
        let words = group.entities.map {
            GroupText.shortName($0.entity.name, kindWord: kindWord?.singular) + " \($0.shareOfWaitingPercent)%"
        }
        let text = { (w: String) in
            Text(w).font(TrampType.caption).fontWeight(.regular).foregroundColor(TrampColor.muted).lineLimit(1)
        }
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 14) { ForEach(words, id: \.self) { text($0).fixedSize() } }
            VStack(alignment: .leading, spacing: 4) { ForEach(words, id: \.self) { text($0).truncationMode(.middle) } }
        }
        .accessibilityElement(children: .combine)
    }
}

/// The colours of the centres, in the order the service lists them (bar segments).
enum GroupPalette {
    static func color(_ index: Int) -> Color {
        let all = [TrampColor.cyanDeep, TrampColor.violet, TrampColor.ok, TrampColor.orange, TrampColor.coral]
        return all[index % all.count]
    }

    /// A centre's colour by its place in the service's list, whatever order the rows are shown in.
    static func color(of entityId: String, in group: GetGroupResponseShown) -> Color {
        color(group.entities.firstIndex { $0.entity.id == entityId } ?? 0)
    }
}

/// One bar split by each centre's share of the waiting total; a track alone when nothing waits.
struct GroupShareBar: View {
    struct Share: Identifiable { let id: String; let percent: Int; let color: Color }
    let shares: [Share]

    var body: some View {
        let shown = shares.filter { $0.percent > 0 }
        let total = CGFloat(shown.reduce(0) { $0 + $1.percent })
        GeometryReader { geo in
            let gaps = CGFloat(max(shown.count - 1, 0)) * 4
            HStack(spacing: 4) {
                if shown.isEmpty { Capsule().fill(TrampColor.track) }
                ForEach(shown) { s in
                    Capsule().fill(s.color)
                        .frame(width: max(8, (geo.size.width - gaps) * CGFloat(s.percent) / max(total, 1)))
                }
            }
        }
        .frame(height: 8)
        .accessibilityHidden(true)
    }
}
