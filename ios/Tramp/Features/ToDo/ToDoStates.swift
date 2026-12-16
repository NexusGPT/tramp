import SwiftUI

/// The first load: a quiet line in place of the list.
struct ToDoLoadingView: View {
    var body: some View {
        HStack(spacing: TrampMetrics.Space.m) {
            ProgressView().tint(TrampColor.muted)
            Text("Loading your list").font(TrampType.body).foregroundColor(TrampColor.muted)
        }
        .frame(maxWidth: .infinity, minHeight: 200)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(ToDoID.loading)
    }
}

/// Nothing waits on this person: the done state in place of the cards and the list.
struct ToDoDoneCard: View {
    var body: some View {
        GlassCard(cornerRadius: 28, padding: 20) {
            HStack(alignment: .top, spacing: TrampMetrics.Space.l) {
                TrampIcon(name: .circleCheck, size: 26).foregroundColor(TrampColor.ok)
                VStack(alignment: .leading, spacing: 4) {
                    Text("All done").font(TrampFont.font(15.2, .medium, relativeTo: .headline))
                        .foregroundColor(TrampColor.text)
                    Text("Nothing waits for you. tramp tells you when a payment needs a document or a bill needs you.")
                        .font(TrampType.detail).foregroundColor(TrampColor.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(ToDoID.done)
    }
}

/// No list could be loaded: the contract's wording for the failure, and Try again.
struct ToDoErrorCard: View {
    let wording: String
    let retry: () -> Void

    var body: some View {
        GlassCard(cornerRadius: 28, padding: 20) {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.l) {
                HStack(alignment: .top, spacing: TrampMetrics.Space.m) {
                    TrampIcon(name: .circleAlert, size: 22).foregroundColor(TrampColor.late)
                    Text(wording).font(TrampType.body).foregroundColor(TrampColor.text)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier(ToDoID.error)
                }
                TrampButton(title: "Try again", icon: .refresh, kind: .secondary, action: retry)
                    .accessibilityIdentifier(ToDoID.retry)
            }
        }
    }
}

/// The line over a list that is not fresh: offline ("You are offline · list from 09:40"), or a refresh
/// that failed for another reason (the contract's wording).
struct ToDoNoticeLine: View {
    let text: String
    let isOffline: Bool

    var body: some View {
        HStack(spacing: TrampMetrics.Space.s) {
            TrampIcon(name: isOffline ? .triangleAlert : .circleAlert, size: TrampMetrics.Size.iconSmall)
            Text(text).font(TrampType.caption).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .foregroundColor(TrampColor.wait)
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(TrampColor.card))
        .trampCardShadow()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(isOffline ? ToDoID.offline : ToDoID.stale)
    }

    /// "You are offline. Showing the list from 09:40; photos and requests wait for a connection."
    static func offline(listFrom: Date?) -> String {
        guard let listFrom else { return "You are offline. Photos and requests wait for a connection." }
        let f = DateFormatter()
        f.dateFormat = "HH:mm"
        return "You are offline. Showing the list from \(f.string(from: listFrom)); photos and requests wait for a connection."
    }
}
