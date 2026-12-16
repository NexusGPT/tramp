import SwiftUI

/// The first load: the hero and three rows in their real shape, greyed; never a lone word.
struct GroupSkeleton: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            GlassCard {
                VStack(alignment: .leading, spacing: 10) {
                    Text("WAITING IN 0 CENTRES · 00 ITEMS").font(TrampType.label)
                    Text("€00,000.00").font(TrampType.heroAmount)
                    Capsule().fill(TrampColor.track).frame(height: 8)
                    Text("Centre 00% · Centre 00%").font(TrampType.caption)
                }
            }
            .padding(.top, 20)
            SectionHeader(title: "Centres").padding(.top, 18)
            VStack(spacing: 10) {
                ForEach(0..<3, id: \.self) { _ in
                    RoundedRectangle(cornerRadius: TrampMetrics.Radius.row, style: .continuous)
                        .fill(TrampColor.card).frame(height: 74)
                }
            }
        }
        .redacted(reason: .placeholder)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading the group")
    }
}

/// The call failed and nothing is on screen yet: the contract's wording and Try again.
struct GroupFailure: View {
    let text: String
    let retry: () -> Void

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
                HStack(spacing: TrampMetrics.Space.s) {
                    TrampIcon(name: .circleAlert, size: TrampMetrics.Size.iconSmall).foregroundColor(TrampColor.late)
                    Text("The group did not load").font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                }
                Text(text).font(TrampType.body).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier(GroupID.error)
                TrampButton(title: "Try again", icon: .refresh, kind: .secondary, action: retry)
                    .accessibilityIdentifier(GroupID.retry)
            }
        }
        .padding(.top, 20)
    }
}

/// A reload failed while the group is on screen: one line above the kept content.
struct GroupFailureLine: View {
    let text: String
    let retry: () -> Void

    var body: some View {
        HStack(spacing: TrampMetrics.Space.s) {
            TrampIcon(name: .circleAlert, size: TrampMetrics.Size.iconSmall).foregroundColor(TrampColor.late)
            Text(text).font(TrampType.detail).foregroundColor(TrampColor.text)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier(GroupID.error)
            Spacer(minLength: 4)
            Button("Try again", action: retry)
                .font(TrampType.chip).foregroundColor(TrampColor.cyanText)
                .frame(minHeight: TrampMetrics.minTap)
                .accessibilityIdentifier(GroupID.retry)
        }
        .padding(.top, 10)
    }
}

/// The organisation has one entity: the group view does not apply (the menu hides it; a deep link lands here).
struct GroupNotShown: View {
    let organisation: String?

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.s) {
                Text("No group view").font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                Text("\(organisation ?? "Your organisation") has one company. The group view appears when it has two or more.")
                    .font(TrampType.body).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.top, 20)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(GroupID.notShown)
    }
}
