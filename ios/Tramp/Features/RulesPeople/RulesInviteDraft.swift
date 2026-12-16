import Foundation

/// What the Invite panel collects: name, email, job title, role and scope. It builds the generated
/// `InvitePersonBody`; the service decides whether the inviter may send it.
struct RulesInviteDraft: Equatable {
    var name = ""
    var email = ""
    var jobTitle = ""
    var role: Role = .member
    /// A member's scope: the whole organisation, or the named entities.
    var allEntities = false
    var entityIds: Set<String> = []

    /// A finance lead and an accountant always reach every entity (PRD "## Organisation model").
    var scopeApplies: Bool { role == .member }

    var trimmedEmail: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }
    var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// The first thing still missing, in the order of the panel; nil when it can be sent.
    var problem: String? {
        if trimmedName.isEmpty { return "Add the person's name." }
        let parts = trimmedEmail.split(separator: "@", omittingEmptySubsequences: false)
        if parts.count != 2 || parts[0].isEmpty || !parts[1].contains(".") || trimmedEmail.contains(" ") {
            return "Add an email address like name@company.test."
        }
        if scopeApplies && !allEntities && entityIds.isEmpty { return "Pick where this person works." }
        return nil
    }

    var access: Access {
        switch role {
        case .financeLead: return .financeLead(AccessFinanceLead(scope: AccessFinanceLeadScope()))
        case .accountant: return .accountant(AccessAccountant(scope: AccessAccountantScope()))
        case .member:
            return .member(AccessMember(scope: allEntities
                ? .organisation(ScopeOrganisation())
                : .entities(ScopeEntities(entityIds: entityIds.sorted()))))
        }
    }

    var body: InvitePersonBody {
        let job = jobTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        return InvitePersonBody(name: trimmedName, email: trimmedEmail, access: access, jobTitle: job.isEmpty ? nil : job)
    }
}
