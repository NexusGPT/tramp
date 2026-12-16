import Foundation

/// Every word of Group, from the contract's numbers (mockup #zs11). Pure functions, tested alone.
enum GroupText {
    typealias Item = GetGroupResponseShownEntitiesItem
    typealias Alert = GetGroupResponseShownEntitiesItemConnectionAlert

    private static let months = ["January", "February", "March", "April", "May", "June", "July",
                                 "August", "September", "October", "November", "December"]
    private static let shortMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct",
                                      "Nov", "Dec"]

    /// "2026-11" → "November".
    static func monthName(_ month: String) -> String {
        let parts = month.split(separator: "-")
        guard parts.count >= 2, let m = Int(parts[1]), (1...12).contains(m) else { return month }
        return months[m - 1]
    }

    /// "2026-11-22" → "22 Nov".
    static func day(_ date: String) -> String {
        let parts = date.split(separator: "-")
        guard parts.count == 3, let m = Int(parts[1]), let d = Int(parts[2]), (1...12).contains(m) else { return date }
        return "\(d) \(shortMonths[m - 1])"
    }

    static func firstName(_ name: String) -> String {
        String(name.split(separator: " ").first ?? Substring(name))
    }

    /// "Centre Aurore" → "Aurore" with the organisation's word "Centre"; any other name stays whole.
    static func shortName(_ name: String, kindWord: String?) -> String {
        guard let word = kindWord, !word.isEmpty else { return name }
        let prefix = word + " "
        guard name.lowercased().hasPrefix(prefix.lowercased()), name.count > prefix.count else { return name }
        return String(name.dropFirst(prefix.count))
    }

    static func items(_ n: Int) -> String { n == 1 ? "1 item" : "\(n) items" }

    /// "Waiting in 3 centres", with the organisation's own word.
    static func waitingLabel(entities: Int, plural: String?, singular: String?) -> String {
        let word = entities == 1 ? (singular ?? "entity") : (plural ?? "entities")
        return "Waiting in \(entities) \(word.lowercased())"
    }

    /// "Parent finance", "Accountant", "Member".
    static func role(_ access: Access?) -> String {
        switch access {
        case .financeLead: return "Parent finance"
        case .accountant: return "Accountant"
        case .member: return "Member"
        case nil: return ""
        }
    }

    /// "bank link ends 22 Nov", "mailbox link ended 2 Nov", "bank not connected".
    static func alert(_ a: Alert) -> String {
        let what = a.kind == .bank ? "bank" : "mailbox"
        switch a.state {
        case .notConnected: return "\(what) not connected"
        case .endsSoon: return "\(what) link ends" + (a.on.map { " " + day($0) } ?? " soon")
        case .expired: return "\(what) link ended" + (a.on.map { " " + day($0) } ?? "")
        }
    }

    /// "Camille · 6 items · 1 paid twice"; with a link alert: "Sofia · bank link ends 22 Nov".
    static func detail(_ item: Item) -> String {
        var parts: [String] = []
        if let first = item.people.first {
            parts.append(firstName(first.name) + (item.people.count > 1 ? " +\(item.people.count - 1)" : ""))
        }
        if let alert = item.connectionAlert {
            parts.append(Self.alert(alert))
        } else {
            parts.append(items(item.waiting.count))
            if item.paidTwiceCount > 0 { parts.append("\(item.paidTwiceCount) paid twice") }
        }
        return parts.joined(separator: " · ")
    }

    enum TagKind: Equatable { case late, renew, connect, onTime }

    /// Late items first; then a link to renew or connect; else "On time".
    static func tag(_ item: Item) -> (text: String, kind: TagKind) {
        if item.waiting.lateCount > 0 { return ("\(item.waiting.lateCount) late", .late) }
        if let alert = item.connectionAlert {
            return alert.state == .notConnected ? ("Connect", .connect) : ("Renew", .renew)
        }
        return ("On time", .onTime)
    }

    /// The row's visible words joined, its whole amount included (identifier `group.row`).
    static func rowLabel(_ item: Item) -> String {
        let percent = item.matched.percent.map { "\($0)% matched" } ?? "nothing to match"
        return [item.entity.name, percent, detail(item), EuroParts(cents: item.waiting.total.cents).full, tag(item).text]
            .joined(separator: ", ")
    }
}
