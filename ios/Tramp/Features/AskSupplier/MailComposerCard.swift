import SwiftUI

/// The email as a mail app shows it (mockup `.mailc`): the payment it is about, To, From, Subject,
/// the body the person can rewrite, the signature, and the attached expected-document PDF.
struct MailComposerCard: View {
    @Bindable var model: AskSupplierModel
    let draft: DraftRequestResponse
    let editable: Bool

    private var supplierName: String { model.context?.supplierName ?? draft.to }
    private var initials: String { Orb.initials(of: model.context?.supplierName ?? draft.to) }
    /// The same supplier keeps the same tone on every screen (Payment, Check document use `forName`).
    private var tone: Orb.Tone { .forName(supplierName) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let context = model.context { contextLine(context) }
            MailFieldRow(label: "To") {
                RecipientField(initials: initials, tone: tone, address: $model.to,
                               isValid: model.to.isEmpty || model.toIsValid, editable: editable)
            }
            MailFieldRow(label: "From") {
                Text(draft.from).font(TrampFont.font(14, .regular, relativeTo: .body))
                    .foregroundColor(TrampColor.text).lineLimit(1).truncationMode(.middle)
                    .accessibilityLabel(draft.from)
                    .accessibilityHint("From")
                    .accessibilityIdentifier(A11yID.Ask.from)
            }
            MailFieldRow(label: "Subject") {
                TextField("Subject", text: $model.subject, axis: .vertical)
                    .font(TrampFont.font(14, .semibold, relativeTo: .body))
                    .foregroundColor(TrampColor.text)
                    .disabled(!editable)
                    .accessibilityLabel(model.subject)
                    .accessibilityHint("Subject")
                    .accessibilityIdentifier(A11yID.Ask.subject)
            }
            bodyArea
            PdfAttachmentTile(fileName: draft.attachment.fileName,
                              detail: AskSupplierText.attachmentDetail(pages: draft.attachment.pages))
                .padding(.horizontal, TrampMetrics.Space.l)
                .padding(.top, TrampMetrics.Space.m)
                .padding(.bottom, TrampMetrics.Space.l)
        }
        .background(TrampColor.card)
        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        .trampCardShadow()
    }

    private func contextLine(_ context: AskSupplierModel.Context) -> some View {
        HStack(spacing: 10) {
            Orb(initials: initials, tone: tone, size: TrampMetrics.Size.orbMini)
            (Text(AskSupplierText.contextLead)
                + Text(EuroParts(cents: context.cents).full).font(TrampFont.font(12.5, .medium, relativeTo: .footnote))
                    .foregroundColor(TrampColor.text)
                + Text(AskSupplierText.contextTail(paidOn: context.paidOn)))
                .font(TrampFont.font(12.5, .regular, relativeTo: .footnote))
                .foregroundColor(TrampColor.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, TrampMetrics.Space.l)
        .padding(.vertical, TrampMetrics.Space.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(TrampColor.cardSecondary)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(supplierName). \(AskSupplierText.contextLead)\(EuroParts(cents: context.cents).full)\(AskSupplierText.contextTail(paidOn: context.paidOn))")
        .accessibilityIdentifier(A11yID.Ask.context)
    }

    private var bodyArea: some View {
        VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
            TextField("Message", text: $model.body.message, axis: .vertical)
                .font(TrampFont.font(14.5, .regular, relativeTo: .body))
                .lineSpacing(6)
                .foregroundColor(TrampColor.text)
                .disabled(!editable)
                .accessibilityLabel(model.body.joined)
                .accessibilityHint("Message")
                .accessibilityIdentifier(A11yID.Ask.body)
            if !model.body.signature.isEmpty {
                Text(model.body.signature)
                    .font(TrampFont.font(13.5, .regular, relativeTo: .body))
                    .lineSpacing(4)
                    .foregroundColor(TrampColor.muted)
                    .accessibilityLabel("Signature, \(model.body.signature)")
            }
        }
        .padding(.horizontal, TrampMetrics.Space.l)
        .padding(.top, TrampMetrics.Space.l)
        .padding(.bottom, 6)
    }
}
