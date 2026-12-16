import Foundation

/// The pure reading of the service's answers this screen shows: who is in an entity, who approves
/// each step, which days the chase acts on. It decides no right: rights come from `Me.rights`.
enum RulesPeopleRules {
    /// A person still in the organisation (removed people are not shown).
    static func isPresent(_ p: PersonView) -> Bool { p.status != .removed }

    static func role(_ p: PersonView) -> Role {
        switch p.access {
        case .member: return .member
        case .financeLead: return .financeLead
        case .accountant: return .accountant
        }
    }

    /// Does this person's access reach the entity? Finance leads and accountants reach every entity.
    static func reaches(_ p: PersonView, _ entityId: String) -> Bool {
        guard case .member(let m) = p.access else { return true }
        switch m.scope {
        case .organisation: return true
        case .entities(let e): return e.entityIds.contains(entityId)
        }
    }

    /// The people of one entity, in the drawn order: members, then finance leads, then accountants.
    static func people(of entityId: String, in all: [PersonView]) -> [PersonView] {
        let order: [Role: Int] = [.member: 0, .financeLead: 1, .accountant: 2]
        return all.enumerated()
            .filter { isPresent($0.element) && reaches($0.element, entityId) }
            .sorted { (order[role($0.element)] ?? 3, $0.offset) < (order[role($1.element)] ?? 3, $1.offset) }
            .map(\.element)
    }

    /// People who work the entity (members and finance leads): the count on an entity row.
    static func workers(of entityId: String, in all: [PersonView]) -> Int {
        people(of: entityId, in: all).filter { role($0) != .accountant }.count
    }

    /// Who may give step 1 of the entity's bills: its members; with none, its finance leads.
    static func firstStep(of entityId: String, in all: [PersonView]) -> [PersonView] {
        let shown = people(of: entityId, in: all)
        let members = shown.filter { role($0) == .member }
        return members.isEmpty ? shown.filter { role($0) == .financeLead } : members
    }

    /// Who may give step 2: the finance leads.
    static func secondStep(of entityId: String, in all: [PersonView]) -> [PersonView] {
        people(of: entityId, in: all).filter { role($0) == .financeLead }
    }

    /// Two steps need two different people with a finance lead among them (domain-approval's rule).
    static func hasSecondApprover(_ first: [PersonView], _ second: [PersonView]) -> Bool {
        guard let lead = second.first else { return false }
        return first.contains { $0.id != lead.id } || second.count > 1
    }

    /// The chase days, counted from the payment: the ask on day 1, a reminder every N days while
    /// before the hand-over day (server/src/domain/chase/rhythm.ts `reminderDates`), the hand-over.
    static func reminderDays(every: Int, handOver: Int) -> [Int] {
        guard every >= 1, handOver >= 1 else { return [] }
        return stride(from: every, to: handOver, by: every).filter { $0 > 1 }
    }

    /// At most four reminder dots fit the card: past that, the first three and a "+N" dot.
    enum Dot: Equatable { case ask, remind(Int), more(Int), handOver(Int) }

    static func dots(every: Int, handOver: Int) -> [Dot] {
        let days = reminderDays(every: every, handOver: handOver)
        var out: [Dot] = [.ask]
        if days.count <= 4 { out += days.map { .remind($0) } } else {
            out += days.prefix(3).map { .remind($0) }
            out.append(.more(days.count - 3))
        }
        return out + [.handOver(handOver)]
    }

    /// The slider's scale: €0 to €2,000 as drawn, wider when the stored threshold is above it.
    static func scaleTop(_ cents: Int) -> Int { max(200_000, ((cents + 99_999) / 100_000) * 100_000) }

    /// A dragged threshold, kept on €50 steps inside the scale.
    static func snapped(_ cents: Double, top: Int) -> Int {
        let step = 5_000.0
        return Int(min(Double(top), max(0, (cents / step).rounded() * step)))
    }
}
