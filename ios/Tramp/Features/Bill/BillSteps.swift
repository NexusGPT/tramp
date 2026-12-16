import Foundation

/// The approval chain as the design system's `ApprovalSteps` draws it (mockup `.appr`), built from the
/// service's `ApprovalState` alone. The ring and the "You" tag go to the current step only when the
/// service says this person may give it.
enum BillSteps {
    /// One line plus the accessibility identifier and label the journeys read (`bill.step.1`, …).
    struct Line: Equatable {
        let id: String
        let name: String
        let detail: String
        let state: State
        let tag: String?
        let tone: Tone
        var accessibilityID: String?

        enum State: Equatable { case now, next, done, waiting, payment }
        enum Tone: Equatable { case cyan, violet, amber, green }

        var accessibilityLabel: String { [name, detail, tag].compactMap { $0 }.joined(separator: ", ") }
    }

    static func lines(_ bill: BillDetail) -> [Line] {
        if bill.stage == .toApprove, bill.approval?.mode == .blockedNeedsSecondFinanceLead {
            return blocked(bill)
        }
        // A draft with no total has no approval state yet: only the payment line, no steps.
        guard let approval = bill.approval else { return [payment(bill)] }
        var lines = approval.steps.sorted { $0.step < $1.step }.map { line($0, approval, bill) }
        lines.append(payment(bill))
        return lines
    }

    private static func line(_ step: ApprovalStep, _ approval: ApprovalState, _ bill: BillDetail) -> Line {
        let name = step.by?.name ?? step.expected?.name ?? step.rule
        let isCurrent = bill.stage == .toApprove && approval.currentStep == step.step
        let state: Line.State, tag: String?, detail: String
        switch (step.verdict, isCurrent) {
        case (.approved?, _):
            state = .done; tag = "Approved"; detail = "\(step.rule) · approved"
        case (.rejected?, _):
            state = .waiting; tag = "Rejected"; detail = "\(step.rule) · rejected"
        case (nil, true) where approval.youMayApprove:
            state = .now; tag = "You"; detail = "\(step.rule) · approves now"
        case (nil, true):
            state = .waiting; tag = "Waiting"; detail = "\(step.rule) · approves now"
        case (nil, false):
            state = .next; tag = bill.stage == .toApprove ? "Next" : nil; detail = step.rule
        }
        let tone: Line.Tone = step.step == 1 ? .cyan : .violet
        return Line(id: "step-\(step.step)", name: name, detail: detail, state: state, tag: tag, tone: tone,
                    accessibilityID: "bill.step.\(step.step)")
    }

    /// The last line: where the money leaves from, once every approval is given.
    private static func payment(_ bill: BillDetail) -> Line {
        let from = bill.payment?.from.account.label ?? bill.entity.name
        let detail: String
        switch bill.stage {
        case .paid: detail = "Paid"
        case .rejected: detail = "No payment: the bill is rejected"
        case .toPay: detail = "Ready to pay"
        case .toCheck, .toApprove:
            // No step count when the service gives none (a draft with no total).
            detail = bill.approval.map { $0.stepsTotal >= 2 ? "After both approvals" : "After the approval" } ?? "After approval"
        }
        return Line(id: "payment", name: "Payment from \(from)", detail: detail, state: .payment, tag: nil,
                    tone: .cyan, accessibilityID: "bill.step.payment")
    }

    /// Org-parts drawing 3: the person who added the bill cannot approve it, and no second finance lead
    /// exists. Nobody is ringed; the missing person is named by role.
    private static func blocked(_ bill: BillDetail) -> [Line] {
        var lines: [Line] = []
        if let added = bill.addedBy {
            lines.append(Line(id: "added", name: added.name, detail: "Added this bill · cannot approve it",
                              state: .next, tag: "Added", tone: .violet, accessibilityID: "bill.step.1"))
        }
        let steps = bill.approval?.steps ?? []
        let second = steps.first { $0.step == 2 } ?? steps.last
        let scope = second.flatMap { BillText.ruleScope($0.rule) }.map { "Needed for \($0)" }
        lines.append(Line(id: "missing", name: "Second finance lead", detail: scope ?? "Needed for this bill",
                          state: .waiting, tag: "Missing", tone: .amber, accessibilityID: "bill.step.2"))
        return lines
    }
}
