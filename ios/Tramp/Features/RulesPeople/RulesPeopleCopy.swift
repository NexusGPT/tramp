import Foundation

/// Every word of Rules and people (mockups/tramp-12-screens.html#zs12, mockups/org-parts.html#o4).
/// "parent finance" is the drawn name for a finance lead (PRD "## Organisation model").
enum RulesPeopleCopy {
    static let back = "Back"
    static let more = "More"
    static func title(_ entity: String) -> String { "Rules · \(entity)" }
    static let thresholdHeading = "Second approval from"
    static let thresholdLead = "Bills at or above this amount also go to parent finance"
    static let loneLead = "Off while one person approves. Invite a second approver to require two."
    static let oneApproval = "One approval"
    static let needsSecondLead = "Needs a second finance lead"
    static let everyBill = "Every bill"
    static let youAlone = "You approve alone"
    static func aloneOther(_ name: String) -> String { "\(firstName(name)) approves alone" }
    static func under(_ cents: Int) -> String { "Under \(euros(cents))" }
    static func andMore(_ cents: Int) -> String { "\(euros(cents)) and more" }
    static let chaseHeading = "Chasing a missing document"
    static let edit = "Edit"
    static let readOnly = "Only a finance lead changes these rules."
    static let people = "People"
    static let invite = "Invite"
    static let add = "Add"
    static let retry = "Try again"
    static let working = "…"
    static let close = "Close"

    /// "€500", "€1,000": whole euros, as the drawing writes a threshold.
    static func euros(_ cents: Int) -> String {
        let parts = EuroParts(cents: cents)
        return parts.cents == ".00" ? parts.whole : parts.full
    }

    static func firstName(_ name: String) -> String {
        String(name.split(separator: " ").first ?? Substring(name))
    }

    /// "Camille, then Marc"; several on one step read "Camille or Sofia".
    static func steps(_ first: [PersonView], _ second: [PersonView]) -> String {
        let one = first.map { firstName($0.name) }.joined(separator: " or ")
        let two = second.filter { p in !(first.count == 1 && first[0].id == p.id) }
            .map { firstName($0.name) }.joined(separator: " or ")
        return two.isEmpty ? one : "\(one), then \(two)"
    }

    /// "Ask the next day, remind every 5 days, hand it to parent finance on day 14."
    static func chaseSentence(every: Int, handOver: Int) -> String {
        let remind = RulesPeopleRules.reminderDays(every: every, handOver: handOver).isEmpty
            ? "no reminder" : "remind every \(days(every))"
        return "Ask the next day, \(remind), hand it to parent finance on day \(handOver)."
    }

    static func days(_ n: Int) -> String { n == 1 ? "1 day" : "\(n) days" }

    /// The line under a name: the job title, then where the person works.
    static func personDetail(_ p: PersonView, entityId: String, wordPlural: String) -> String {
        let role = RulesPeopleRules.role(p)
        let title = p.jobTitle ?? roleName(role)
        if p.status == .invited { return "\(title) · invited" }
        switch role {
        case .accountant: return title.contains("·") ? title : "\(title) · reads only"
        case .financeLead: return "\(title) · all \(wordPlural.lowercased())"
        case .member: return "\(title) · notified"
        }
    }

    static func roleName(_ r: Role) -> String {
        switch r {
        case .member: return "Member"
        case .financeLead: return "Finance lead"
        case .accountant: return "Accountant"
        }
    }

    /// "BNP 2204 · aurore@ · 2 people" under an entity name.
    static func entityDetail(bank: ConnectionView?, mailbox: ConnectionView?, people: Int) -> String {
        var parts: [String] = []
        if let bank { parts.append("\(bankName(bank.provider)) \(String(bank.label.filter(\.isNumber).suffix(4)))") }
        if let mailbox { parts.append(mailbox.label) }
        parts.append(people == 1 ? "1 person" : "\(people) people")
        return parts.joined(separator: " · ")
    }

    static func bankName(_ p: ConnectionViewProvider) -> String {
        switch p {
        case .belfius: return "Belfius"
        case .bnpParibasFortis: return "BNP"
        case .kbc: return "KBC"
        case .ing: return "ING"
        case .gmail: return "Gmail"
        case .outlook: return "Outlook"
        }
    }

    /// "AU" for "Centre Aurore": the organisation's own word is left out of the initials.
    static func entityInitials(_ name: String, word: String) -> String {
        let rest = name.hasPrefix(word + " ") ? String(name.dropFirst(word.count + 1)) : name
        return String(rest.filter(\.isLetter).prefix(2)).uppercased()
    }
}
