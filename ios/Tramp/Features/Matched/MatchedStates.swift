import SwiftUI

/// The first load: the ring and four rows in their real shape, greyed, so the screen never reads as a word.
struct MatchedSkeleton: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            MonthRing(percent: 0, label: "Centre · Month", caption: "00 of 00 payments have an invoice")
                .padding(.top, 18)
            HStack(spacing: TrampMetrics.Space.s) {
                ForEach(0..<3, id: \.self) { _ in Capsule().fill(TrampColor.card).frame(width: 88, height: 34) }
            }
            .padding(.top, 21)
            MatchedListHeader(count: nil)
            VStack(spacing: TrampMetrics.Space.s) {
                ForEach(0..<4, id: \.self) { i in
                    RoundedRectangle(cornerRadius: 20, style: .continuous).fill(TrampColor.card)
                        .frame(height: i == 1 ? 82 : 66)
                }
            }
        }
        .redacted(reason: .placeholder)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading the month's payments")
    }
}

/// The call failed and nothing is on screen yet: the contract's wording and Try again.
struct MatchedFailure: View {
    let text: String
    let retry: () -> Void

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
                HStack(spacing: TrampMetrics.Space.s) {
                    TrampIcon(name: .circleAlert, size: TrampMetrics.Size.iconSmall).foregroundColor(TrampColor.late)
                    Text("The payments did not load").font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                }
                Text(text).font(TrampType.body).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier(MatchedID.error)
                TrampButton(title: "Try again", icon: .refresh, kind: .secondary, action: retry)
                    .accessibilityIdentifier(MatchedID.retry)
            }
        }
        .padding(.top, 18)
    }
}

/// A new month failed while an older one is on screen: one line above the kept list.
struct MatchedFailureLine: View {
    let text: String
    let retry: () -> Void

    var body: some View {
        HStack(spacing: TrampMetrics.Space.s) {
            TrampIcon(name: .circleAlert, size: TrampMetrics.Size.iconSmall).foregroundColor(TrampColor.late)
            Text(text).font(TrampType.detail).foregroundColor(TrampColor.text)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier(MatchedID.error)
            Spacer(minLength: 4)
            Button("Try again", action: retry)
                .font(TrampType.chip).foregroundColor(TrampColor.cyanText)
                .frame(minHeight: TrampMetrics.minTap)
                .accessibilityIdentifier(MatchedID.retry)
        }
        .padding(.top, 10)
    }
}

/// No row to show: either the month has none, or the filters hide them all (then Clear brings them back).
struct MatchedEmpty: View {
    let filtered: Bool
    let query: String
    let monthName: String
    let clear: () -> Void

    var body: some View {
        VStack(spacing: TrampMetrics.Space.m) {
            Text(message).font(TrampType.body).foregroundColor(TrampColor.muted)
                .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier(MatchedID.empty)
            if filtered {
                Chip(title: "Show all payments", action: clear).accessibilityIdentifier(MatchedID.clearFilters)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 28).padding(.horizontal, TrampMetrics.Space.l)
        .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(TrampColor.card))
        .trampCardShadow()
    }

    private var message: String {
        let words = query.trimmingCharacters(in: .whitespaces)
        if filtered, !words.isEmpty { return "No payment matches “\(words)”." }
        if filtered { return "No payment on this day." }
        return "No payment in \(monthName) yet."
    }
}
