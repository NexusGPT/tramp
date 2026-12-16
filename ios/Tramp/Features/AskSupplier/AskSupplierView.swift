import SwiftUI

/// The Ask supplier screen without its wiring: a mail composer bar (Cancel, title, Send), the email
/// card, and one line on what happens next. Loading, failure and sent states each render here.
struct AskSupplierView: View {
    @Bindable var model: AskSupplierModel
    let onCancel: () -> Void
    let onSend: () -> Void
    let onRetry: () -> Void

    private var sent: Bool { if case .sent = model.phase { return true } else { return false } }

    var body: some View {
        ZStack(alignment: .top) {
            TrampScreenBackground()
            // The bar stays put while the email scrolls under it, as in a mail app: Cancel and Send
            // are always in reach, and the scroll view's edge effect never blurs them.
            VStack(spacing: 0) {
                mailBar.padding(.horizontal, TrampMetrics.screenMargin)
                ScrollView {
                    content
                        .padding(.top, TrampMetrics.Space.l)
                        .padding(.horizontal, TrampMetrics.screenMargin)
                        .padding(.bottom, 96)
                }
                .scrollDismissesKeyboard(.interactively)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(A11yID.Ask.screen)
    }

    private var mailBar: some View {
        HStack {
            Button(AskSupplierText.cancel, action: onCancel)
                .font(TrampFont.font(14, .medium, relativeTo: .body))
                .foregroundColor(TrampColor.muted)
                .frame(minWidth: TrampMetrics.minTap, minHeight: TrampMetrics.minTap)
                .disabled(model.isSending)
                .accessibilityIdentifier(A11yID.Ask.cancel)
            Spacer()
            Text(AskSupplierText.title)
                .font(TrampFont.font(15, .semibold, relativeTo: .headline))
                .foregroundColor(TrampColor.text)
                .lineLimit(1).minimumScaleFactor(0.8)
                .accessibilityAddTraits(.isHeader)
            Spacer()
            MailSendButton(enabled: model.canSend, busy: model.isSending, done: sent, action: onSend)
        }
        .padding(.top, 13)
    }

    @ViewBuilder
    private var content: some View {
        switch model.phase {
        case .loading:
            loadingCard
        case .failed(let words):
            failureCard(words)
        case .ready, .sent:
            if let draft = model.draft {
                MailComposerCard(model: model, draft: draft, editable: !sent && !model.isSending)
                statusLine.padding(.top, 14)
            }
        }
    }

    @ViewBuilder
    private var statusLine: some View {
        if case .sent(let askedLine) = model.phase {
            StateTag(text: askedLine, kind: .ok, icon: .circleCheck)
                .accessibilityIdentifier(A11yID.Ask.sent)
        } else if let error = model.sendError {
            note(error, color: TrampColor.late).accessibilityIdentifier(A11yID.Ask.error)
        } else if !model.to.isEmpty && !model.toIsValid {
            note(AskSupplierText.toInvalid, color: TrampColor.late)
        } else {
            note(AskSupplierText.footnote, color: TrampColor.muted)
        }
    }

    private func note(_ text: String, color: Color) -> some View {
        Text(text).font(TrampType.detail).foregroundColor(color)
            .multilineTextAlignment(.center).frame(maxWidth: .infinity)
    }

    private var loadingCard: some View {
        TrampCard(cornerRadius: 24, padding: TrampMetrics.Space.l) {
            VStack(alignment: .leading, spacing: 14) {
                ForEach([0.8, 0.6, 0.7, 1.0, 0.9, 0.5], id: \.self) { width in
                    Capsule().fill(TrampColor.track).frame(height: 12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .scaleEffect(x: width, anchor: .leading)
                }
            }
        }
        .redacted(reason: .placeholder)
        .accessibilityLabel("Preparing the email")
    }

    private func failureCard(_ words: String) -> some View {
        TrampCard(cornerRadius: 24, padding: TrampMetrics.Space.l) {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
                Text(words).font(TrampType.body).foregroundColor(TrampColor.text)
                    .accessibilityIdentifier(A11yID.Ask.error)
                TrampButton(title: "Try again", icon: .refresh, kind: .secondary, action: onRetry)
            }
        }
    }
}
