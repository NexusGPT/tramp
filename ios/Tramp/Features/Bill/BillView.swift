import SwiftUI

/// The Bill screen as drawn (mockup #zs9, org-parts 2 and 3), in order: bar, bill card, approvals,
/// bank account facts, then the actions the service allows this person.
struct BillView: View {
    let model: BillModel
    var actions: BillActions

    var body: some View {
        ZStack(alignment: .top) {
            TrampScreenBackground()
            switch model.phase {
            case .loading: loading
            case .failed(let wording): failed(wording)
            case .ready: if let bill = model.bill { content(bill) }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(A11yID.Bill.screen)
    }

    private func content(_ bill: BillDetail) -> some View {
        ScrollView {
            VStack(spacing: 0) {
                BillTopBar(title: bill.stage == .toApprove ? "Approve a bill" : "Bill",
                           onBack: actions.back, onOpenFile: { actions.openFile(bill) })
                BillHero(bill: bill).padding(.top, 22)
                BillApproval(bill: bill, onInvite: { actions.invite(bill) }).padding(.top, 14)
                BillFacts(bill: bill).padding(.top, 16)
                BillActionRow(model: model, bill: bill, actions: actions).padding(.top, 22)
            }
            .padding(.horizontal, TrampMetrics.screenMargin)
            .padding(.bottom, 32)
        }
        .scrollIndicators(.hidden)
    }

    private var loading: some View {
        VStack(spacing: 0) {
            BillTopBar(title: "Approve a bill", onBack: actions.back, onOpenFile: nil)
            GlassCard {
                Text("Reading the bill…").font(TrampType.detail).foregroundColor(TrampColor.muted)
                    .frame(maxWidth: .infinity, minHeight: 120)
            }
            .padding(.top, 22)
            .accessibilityIdentifier("bill.loading")
        }
        .padding(.horizontal, TrampMetrics.screenMargin)
    }

    private func failed(_ wording: String) -> some View {
        VStack(spacing: 0) {
            BillTopBar(title: "Approve a bill", onBack: actions.back, onOpenFile: nil)
            TrampCard {
                VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
                    Text("The bill could not be opened").font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                    Text(wording).font(TrampType.body).foregroundColor(TrampColor.muted)
                        .accessibilityIdentifier("bill.error")
                    TrampButton(title: "Try again", icon: .refresh, kind: .secondary, action: actions.retry)
                }
            }
            .padding(.top, 22)
        }
        .padding(.horizontal, TrampMetrics.screenMargin)
    }
}

/// What the screen's controls do; the screen wires them to the router and the model.
struct BillActions {
    var back: () -> Void = {}
    var retry: () -> Void = {}
    var openFile: (BillDetail) -> Void = { _ in }
    var invite: (BillDetail) -> Void = { _ in }
    var approve: () -> Void = {}
    var reject: () -> Void = {}
    var correct: () -> Void = {}
    var pay: (BillDetail) -> Void = { _ in }
}

/// Back, the centred title, and the invoice file (mockup `.top3`).
struct BillTopBar: View {
    let title: String
    var onBack: () -> Void
    var onOpenFile: (() -> Void)?

    var body: some View {
        HStack {
            RoundIconButton(icon: .arrowLeft, label: "Back", diameter: 40, action: onBack)
            Spacer()
            Text(title).font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .accessibilityAddTraits(.isHeader)
            Spacer()
            if let onOpenFile {
                RoundIconButton(icon: .image, label: "Open the bill's file", diameter: 40, action: onOpenFile)
                    .accessibilityIdentifier("bill.file")
            } else {
                Color.clear.frame(width: TrampMetrics.minTap, height: TrampMetrics.minTap)
            }
        }
        .padding(.top, 13)
    }
}

/// The bank account of this bill beside the account last paid (mockup `.facts`). The first card is
/// ringed amber while the service warns of a new account.
struct BillFacts: View {
    let bill: BillDetail

    var body: some View {
        // Side by side as drawn; one above the other at accessibility text sizes.
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 10))
                                                  : AnyLayout(HStackLayout(alignment: .top, spacing: 10))
        layout {
            fact(BillText.ibanLabel(bill), BillText.ibanValue(bill), warn: bill.warnings.contains(.newBankAccount), id: "bill.iban")
            if let last = bill.lastPaidIban { fact("Last paid to", last, warn: false, id: "bill.lastPaidIban") }
        }
    }

    @Environment(\.dynamicTypeSize) private var typeSize

    private func fact(_ label: String, _ value: String, warn: Bool, id: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).font(TrampFont.font(11, .regular, relativeTo: .caption)).foregroundColor(TrampColor.muted)
            Text(value).font(TrampFont.font(13.5, .medium, relativeTo: .subheadline))
                .foregroundColor(warn ? TrampColor.wait : TrampColor.text)
                .lineLimit(2).minimumScaleFactor(0.85).fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(TrampColor.card))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous)
            .strokeBorder(Color(trampHex: "FFC247"), lineWidth: warn ? 1.5 : 0))
        .trampCardShadow()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(id)
    }
}
