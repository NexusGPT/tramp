import SwiftUI

/// Identifiers of this screen beyond the frozen ones in A11yID.Ask (prefix "ask.", DIGEST namespaces).
extension A11yID.Ask {
    static let cancel = "ask.cancel"
    static let context = "ask.context"
    static let sent = "ask.sent"
    static let error = "ask.error"
}

/// One header line of the email (mockup `.mailc .f`): a 52-point muted label, then the value,
/// a hairline under it.
struct MailFieldRow<Value: View>: View {
    let label: String
    @ViewBuilder let value: () -> Value

    var body: some View {
        HStack(spacing: 10) {
            Text(label)
                .font(TrampFont.font(13, .regular, relativeTo: .subheadline))
                .foregroundColor(TrampColor.muted)
                .frame(width: 52, alignment: .leading)
                .accessibilityHidden(true)
            value().frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, TrampMetrics.Space.l)
        .padding(.vertical, 11)
        .frame(minHeight: TrampMetrics.minTap)
        .overlay(alignment: .bottom) { Rectangle().fill(TrampColor.separator).frame(height: 1) }
    }
}

/// The recipient as a mail app draws it (mockup `.rcpt`): a cyan-tinted capsule with the supplier's
/// initials. The address inside stays editable.
struct RecipientField: View {
    let initials: String
    let tone: Orb.Tone
    @Binding var address: String
    let isValid: Bool
    let editable: Bool

    private static let placeholder = "supplier@example.com"
    private static let font = TrampFont.font(13, .regular, relativeTo: .subheadline)

    var body: some View {
        HStack(spacing: 7) {
            Orb(initials: initials, tone: tone, size: 22)
            // The capsule hugs the address like a mail app's recipient, and never grows past the row:
            // a hidden copy of the text sets the width (truncated when long), the field sits on it.
            Text(address.isEmpty ? Self.placeholder : address + " ")
                .font(Self.font).lineLimit(1).hidden()
                .overlay(alignment: .leading) {
                    TextField(Self.placeholder, text: $address)
                        .font(Self.font)
                        .foregroundColor(TrampColor.text)
                        .keyboardType(.emailAddress)
                        .textContentType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .disabled(!editable)
                        .accessibilityLabel(address)
                        .accessibilityHint("To")
                        .accessibilityIdentifier(A11yID.Ask.to)
                }
        }
        .padding(.leading, 3).padding(.trailing, 10).padding(.vertical, 3)
        .background(Capsule().fill(isValid ? TrampColor.cyan.opacity(0.16) : TrampColor.late.opacity(0.14)))
    }
}

/// The attached expected-document PDF (mockup `.pdf`): a small page with a red PDF mark, its name
/// and what it holds.
struct PdfAttachmentTile: View {
    let fileName: String
    let detail: String

    var body: some View {
        HStack(spacing: TrampMetrics.Space.m) {
            page
            VStack(alignment: .leading, spacing: 2) {
                Text(fileName).font(TrampFont.font(13, .medium, relativeTo: .subheadline))
                    .foregroundColor(TrampColor.text).lineLimit(1).truncationMode(.middle)
                Text(detail).font(TrampType.rowDetail).foregroundColor(TrampColor.muted)
            }
            Spacer(minLength: 0)
        }
        .padding(10)
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(TrampColor.separator, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Attachment \(fileName), \(detail)")
        .accessibilityIdentifier(A11yID.Ask.attachment)
    }

    private var page: some View {
        ZStack(alignment: .topLeading) {
            RoundedRectangle(cornerRadius: 6, style: .continuous).fill(Color.white)
                .shadow(color: Color(trampHex: "1018281F"), radius: 3, y: 2)
            ForEach(Array([(8.0, 0.6), (15.0, 1.0), (22.0, 0.5)].enumerated()), id: \.offset) { _, line in
                Capsule().fill(Color(trampHex: "DDE2E8")).frame(width: 30 * line.1, height: 3).offset(x: 6, y: line.0)
            }
            Text("PDF").font(.system(size: 8, weight: .bold)).foregroundColor(.white)
                .padding(.horizontal, 3).padding(.vertical, 1)
                .background(RoundedRectangle(cornerRadius: 3).fill(TrampColor.late))
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                .padding(4)
                .dynamicTypeSize(...DynamicTypeSize.large)
        }
        .frame(width: 44, height: 56)
        .accessibilityHidden(true)
    }
}

/// The send control of a mail composer (mockup `.mailbar .snd`): a 44-point cyan circle with an
/// up arrow and a cyan glow; dimmed and inert until the email can leave.
struct MailSendButton: View {
    let enabled: Bool
    let busy: Bool
    let done: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                Circle().fill(TrampColor.cyan)
                    .shadow(color: TrampColor.cyanDeep.opacity(enabled ? 0.4 : 0), radius: 10, y: 8)
                if busy {
                    ProgressView().tint(TrampColor.ink)
                } else {
                    TrampIcon(name: done ? .check : .arrowUp).foregroundColor(TrampColor.ink)
                }
            }
            .frame(width: TrampMetrics.Size.roundButton, height: TrampMetrics.Size.roundButton)
            .opacity(enabled || busy || done ? 1 : 0.4)
            .contentShape(Circle())
        }
        .buttonStyle(TrampPressStyle())
        .disabled(!enabled)
        .accessibilityLabel(done ? AskSupplierText.askedToday : AskSupplierText.send)
        .accessibilityIdentifier(A11yID.Ask.send)
    }
}
