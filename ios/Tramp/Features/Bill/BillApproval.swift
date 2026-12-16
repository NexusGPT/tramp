import SwiftUI

/// The approval part of the Bill screen, in one of three forms the service decides:
/// the steps (mockup `.appr`), "You approve alone" (org-parts 2), or the steps with the waiting
/// banner and Invite when a second finance lead is missing (org-parts 3).
struct BillApproval: View {
    let bill: BillDetail
    var onInvite: () -> Void

    var body: some View {
        if BillText.isLone(bill) && bill.stage == .toApprove {
            lone
        } else {
            VStack(spacing: 14) {
                steps
                if BillText.isBlocked(bill) { blockedBanner }
            }
        }
    }

    /// The design system draws the rows; each row is also given to accessibility as its own element
    /// with the identifier the journeys read (`bill.step.1`, `bill.step.2`).
    private var steps: some View {
        let lines = BillSteps.lines(bill)
        return ApprovalSteps(steps: lines.map(Self.step))
            .accessibilityElement(children: .contain)
            .accessibilityChildren {
                ForEach(lines, id: \.id) { line in
                    Text(line.accessibilityLabel).accessibilityIdentifier(line.accessibilityID ?? line.id)
                }
            }
    }

    private static func step(_ line: BillSteps.Line) -> ApprovalSteps.Step {
        let state: ApprovalSteps.Step.State
        switch line.state {
        case .now: state = .now
        case .next: state = .next
        case .done: state = .done
        case .waiting: state = .waiting
        case .payment: state = .payment
        }
        let tone: Orb.Tone
        switch line.tone {
        case .cyan: tone = .cyan
        case .violet: tone = .violet
        case .amber: tone = .amber
        case .green: tone = .green
        }
        return .init(id: line.id, name: line.name, detail: line.detail, state: state, tag: line.tag, tone: tone)
    }

    private var lone: some View {
        HStack(spacing: TrampMetrics.Space.m) {
            Orb(initials: Orb.initials(of: bill.entity.name), tone: .cyan, size: TrampMetrics.Size.orbSmall)
            VStack(alignment: .leading, spacing: 2) {
                Text("You approve alone").font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                Text(BillText.loneDetail(bill)).font(TrampType.detail).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, TrampMetrics.Space.l)
        .padding(.vertical, 14)
        .background(RoundedRectangle(cornerRadius: TrampMetrics.Radius.row, style: .continuous).fill(TrampColor.card))
        .trampCardShadow()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("bill.alone")
    }

    private var blockedBanner: some View {
        let missingLead = bill.approval?.mode == .blockedNeedsSecondFinanceLead
        return HStack(spacing: TrampMetrics.Space.m) {
            Text(missingLead ? BillText.blockedLine : BillText.blockedNoApproverLine)
                .font(TrampFont.font(13, .regular, relativeTo: .subheadline))
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("bill.blocked")
            Button(action: onInvite) {
                Text("Invite").font(TrampFont.font(12.5, .medium, relativeTo: .subheadline))
                    .foregroundColor(TrampColor.ink)
                    .padding(.horizontal, 14).frame(height: 36)
                    .background(Capsule().fill(TrampColor.cyan))
                    .frame(minHeight: TrampMetrics.minTap)
                    .contentShape(Rectangle())
            }
            .buttonStyle(TrampPressStyle())
            .accessibilityIdentifier("bill.invite")
        }
        .foregroundColor(.trampDynamic(light: "7A4800", dark: "FFC247"))
        .padding(.horizontal, TrampMetrics.Space.l)
        .padding(.vertical, 4)
        .background(RoundedRectangle(cornerRadius: TrampMetrics.Radius.row, style: .continuous)
            .fill(Color.trampDynamic(light: "FFF1D6", dark: "2B2110")))
    }
}
