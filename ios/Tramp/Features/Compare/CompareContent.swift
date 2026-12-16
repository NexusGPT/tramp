import SwiftUI

/// The Compare screen drawn from its state (no environment, no call): used by the screen, the previews
/// and the snapshot tests alike.
struct CompareContent: View {
    let phase: CompareModel.Phase
    var matching = false
    var matchFailure: String?
    var back: () -> Void = {}
    var close: () -> Void = {}
    var accept: () -> Void = {}
    var retake: () -> Void = {}
    var retry: () -> Void = {}
    /// False only to measure the natural height of the page (tests): the screen always scrolls when needed.
    var scrolls = true

    var body: some View {
        VStack(spacing: 0) {
            // The bar stays put above the scrolling page (inside a scroll view, iOS blurs its top edge).
            CompareTopBar(back: back, close: close)
                .padding(.top, 13).padding(.horizontal, TrampMetrics.screenMargin)
            if scrolls { ScrollView { page }.scrollBounceBehavior(.basedOnSize) } else { page }
        }
        .frame(maxHeight: scrolls ? .infinity : nil, alignment: .top)
        .background(TrampScreenBackground())
        .accessibilityIdentifier(CompareID.screen)
    }

    private var page: some View {
        content
            .padding(.top, 14)
            .padding(.horizontal, TrampMetrics.screenMargin)
            .padding(.bottom, 24)
    }

    @ViewBuilder
    private var content: some View {
        switch phase {
        case .loading:
            CompareLoading()
        case let .ready(sheet):
            VStack(alignment: .leading, spacing: 0) {
                ComparePaymentCard(sheet: sheet)
                CompareDiffList(sheet: sheet).padding(.top, 14)
                TrampButtonPair(
                    primary: TrampButton(title: CompareText.accept, icon: .check, kind: .primary, action: accept),
                    secondary: TrampButton(title: CompareText.retake, icon: .refresh, kind: .secondary, action: retake))
                    .padding(.top, 22)
                    .disabled(matching)
                    .opacity(matching ? 0.6 : 1)
                if let matchFailure { failureLine(matchFailure) }
            }
        case let .failed(wording):
            CompareMessage(text: wording, buttonTitle: "Try again", icon: .refresh, action: retry)
        }
    }

    private func failureLine(_ text: String) -> some View {
        Text(text).font(TrampType.detail).foregroundColor(TrampColor.late)
            .frame(maxWidth: .infinity).multilineTextAlignment(.center).padding(.top, 12)
            .accessibilityIdentifier(CompareID.failure)
    }
}

/// The waiting shape: the card and the list as quiet blocks, never a lone word.
private struct CompareLoading: View {
    var body: some View {
        VStack(spacing: 14) {
            RoundedRectangle(cornerRadius: TrampMetrics.Radius.hero, style: .continuous)
                .fill(TrampColor.glass).frame(height: 380)
            RoundedRectangle(cornerRadius: TrampMetrics.Radius.card, style: .continuous)
                .fill(TrampColor.card.opacity(0.7)).frame(height: 96)
        }
        .redacted(reason: .placeholder)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading the comparison")
    }
}

/// A failure or a missing check: the words, and the one thing to do next.
private struct CompareMessage: View {
    let text: String
    let buttonTitle: String
    let icon: TrampIconName
    let action: () -> Void

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.l) {
                Text(text).font(TrampType.body).foregroundColor(TrampColor.text)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier(CompareID.failure)
                TrampButton(title: buttonTitle, icon: icon, kind: .secondary, action: action)
            }
        }
    }
}
