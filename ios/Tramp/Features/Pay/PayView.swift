import SwiftUI

/// What the Pay screen's controls do; the screen wires them, tests pass empty ones.
struct PayActions {
    var cancel: () -> Void = {}
    var info: () -> Void = {}
    var pay: () -> Void = {}
    var openBank: () -> Void = {}
    var copyReference: () -> Void = {}
    var copyDetails: () -> Void = {}
    var retry: () -> Void = {}
}

/// The Pay screen without its wiring (mockup #zs10, "Confirm payment"): close and safety buttons, the
/// amount, From and To, the reference, the balance after, Pay with your bank, and one line on what
/// happens next. Loading, failure, waiting-for-approval, with-the-bank, refused and paid render here.
struct PayView: View {
    let model: PayModel
    var copied = false
    var actions = PayActions()

    var body: some View {
        ZStack(alignment: .top) {
            TrampScreenBackground()
            VStack(spacing: 0) {
                topBar.padding(.horizontal, TrampMetrics.screenMargin)
                ScrollView {
                    content
                        .padding(.horizontal, TrampMetrics.screenMargin)
                        .padding(.bottom, 96)
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(A11yID.Pay.screen)
    }

    private var topBar: some View {
        HStack {
            RoundIconButton(icon: .x, label: PayText.cancel, diameter: 40, action: actions.cancel)
                .accessibilityIdentifier(A11yID.Pay.cancel)
            Spacer()
            Text(PayText.title).font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .lineLimit(1).minimumScaleFactor(0.8).accessibilityAddTraits(.isHeader)
            Spacer()
            RoundIconButton(icon: .shieldCheck, label: PayText.infoTitle, diameter: 40, action: actions.info)
                .accessibilityIdentifier(A11yID.Pay.info)
        }
        .padding(.top, 11)
    }

    @ViewBuilder
    private var content: some View {
        switch model.phase {
        case .loading:
            PayLoadingCard().padding(.top, 22)
        case .failed(let words):
            PayFailureCard(words: words, onRetry: actions.retry).padding(.top, 22)
        case .ready:
            if let bill = model.bill { ready(bill) }
        }
    }

    @ViewBuilder
    private func ready(_ bill: BillDetail) -> some View {
        let preview = bill.payment
        VStack(spacing: 0) {
            PayAmountHeader(amount: PayText.amount(bill), summary: PayText.summary(bill))
                .padding(.top, 22)
            if case .refused(let details) = model.handOff {
                PayCopyDetailsCard(details: details).padding(.top, 20)
            } else {
                accounts(bill).padding(.top, 20)
                if let reference = preview?.reference ?? bill.reference {
                    PayReferenceCard(reference: reference, onCopy: actions.copyReference).padding(.top, 10)
                }
                // No balance after a payment whose euro amount is not known.
                if let balance = preview?.balanceAfter, bill.amount != nil,
                   model.handOff == .none || model.handOff == .paying {
                    PayBalanceBar(cents: balance.cents).padding(.top, 12)
                }
            }
            PayActionArea(model: model, actions: actions).padding(.top, 18)
            if showsFootnote { footnote.padding(.top, 12) }
        }
    }

    private func accounts(_ bill: BillDetail) -> some View {
        let from = bill.payment?.from, to = bill.payment?.to
        return PayCard {
            VStack(spacing: 0) {
                PayAccountRow(label: PayText.from, initials: PayText.entityInitials(from?.entityName ?? bill.entity.name),
                              tone: .cyan, name: from?.entityName ?? bill.entity.name,
                              detail: from.map { PayText.account($0.account) } ?? PayText.accountLater,
                              identifier: A11yID.Pay.from)
                Divider().overlay(TrampColor.separator)
                let supplier = to?.supplierName ?? bill.supplier.name
                PayAccountRow(label: PayText.to, initials: Orb.initials(of: supplier), tone: .violet,
                              name: supplier, detail: to?.iban ?? bill.iban ?? BillMissing.bankAccount,
                              identifier: A11yID.Pay.to)
            }
        }
    }

    /// The "your bank app asks you to confirm" line holds until the bank refused or the payment is seen.
    private var showsFootnote: Bool {
        switch model.handOff {
        case .refused, .paid: return copied
        default: return true
        }
    }

    private var footnote: some View {
        Text(copied ? PayText.copied : PayText.footnote)
            .font(TrampType.detail).foregroundColor(copied ? TrampColor.ok : TrampColor.muted)
            .multilineTextAlignment(.center).frame(maxWidth: .infinity)
            .accessibilityIdentifier(copied ? A11yID.Pay.copied : "")
    }
}

/// The amount, centred and large, with the bill line under it (mockup `.rev`).
struct PayAmountHeader: View {
    let amount: BillAmount
    let summary: String

    var body: some View {
        VStack(spacing: 6) {
            BillAmountView(amount: amount, font: TrampFont.font(44, .semibold, relativeTo: .largeTitle),
                           baseSize: 44, centsScale: 0.55, minimumScale: 0.5, alignment: .center, noteSize: 15)
                .accessibilityIdentifier(A11yID.Pay.amount)
            Text(summary).font(TrampFont.font(13, .regular, relativeTo: .subheadline)).foregroundColor(TrampColor.muted)
                .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier(A11yID.Pay.summary)
        }
        .frame(maxWidth: .infinity)
    }
}
