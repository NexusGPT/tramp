import SwiftUI

/// Identifiers this screen adds under its own prefix (FeatureRegistry: "<prefix>.<name>").
enum CheckDocumentID {
    static let retake = "check.retake"
    static let retakePrimary = "check.retakePrimary"
    static let seeDifferences = "check.seeDifferences"
    static let matchError = "check.matchError"
    static let error = "check.error"
    static let retry = "check.retry"
    static let loading = "check.loading"
}

/// Match and close (primary) beside Retake, 1.5 : 1 as `TrampButtonPair`, stacked at accessibility
/// sizes. Composed here because `TrampButtonPair` cannot carry the `check.matchAndClose` identifier.
struct CheckDocumentActions: View {
    let content: CheckDocumentContent
    let match: CheckDocumentModel.Match
    let onMatch: () -> Void
    let onRetake: () -> Void
    let onCompare: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(spacing: TrampMetrics.Space.m) {
            if content.verdict == .unreadable {
                primary
            } else if typeSize.isAccessibilitySize {
                VStack(spacing: 10) { primary; retake }
            } else {
                GeometryReader { geo in
                    HStack(spacing: 10) {
                        primary.frame(width: (geo.size.width - 10) * 0.6)
                        retake
                    }
                }
                .frame(height: TrampMetrics.Size.button)
            }
            if case .failed(let wording) = match {
                Text(wording).font(TrampType.detail).foregroundColor(TrampColor.late)
                    .multilineTextAlignment(.center)
                    .accessibilityIdentifier(CheckDocumentID.matchError)
            }
        }
    }

    @ViewBuilder private var primary: some View {
        switch content.verdict {
        case .match:
            let busy = match == .matching || match == .done
            TrampButton(title: busy ? "Matching…" : "Match and close", icon: .check, kind: .primary, action: onMatch)
                .disabled(busy)
                .opacity(busy ? 0.7 : 1)
                .accessibilityIdentifier(A11yID.Check.matchAndClose)
        case .differs:
            TrampButton(title: "See the differences", icon: .eye, kind: .primary, action: onCompare)
                .accessibilityIdentifier(CheckDocumentID.seeDifferences)
        case .unreadable:
            TrampButton(title: "Retake", icon: .refresh, kind: .primary, action: onRetake)
                .accessibilityIdentifier(CheckDocumentID.retakePrimary)
        }
    }

    private var retake: some View {
        TrampButton(title: "Retake", icon: .refresh, kind: .secondary, action: onRetake)
            .accessibilityIdentifier(CheckDocumentID.retake)
    }
}

/// No check to show: the reason in the contract's words, and the way back to the camera.
struct CheckDocumentFailure: View {
    let wording: String
    let onRetry: () -> Void
    let onRetake: () -> Void

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
                TrampIcon(name: .fileQuestion).foregroundColor(TrampColor.muted)
                Text("The check of this document is not available")
                    .font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                Text(wording).font(TrampType.detail).foregroundColor(TrampColor.muted)
                    .accessibilityIdentifier(CheckDocumentID.error)
                VStack(spacing: 10) {
                    TrampButton(title: "Try again", icon: .refresh, kind: .primary, action: onRetry)
                        .accessibilityIdentifier(CheckDocumentID.retry)
                    TrampButton(title: "Retake", icon: .camera, kind: .secondary, action: onRetake)
                }
                .padding(.top, TrampMetrics.Space.xs)
            }
        }
        .padding(.top, 14)
    }
}
