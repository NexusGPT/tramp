import Foundation

/// Reads where a notification leads. The service puts the notice's target (server/src/ports/connectors.ts
/// `PushNotice.target`) under the key "target" of the notification:
///   {"aps": {...}, "target": {"kind": "movement", "movementId": "mv_…"}}   → Payment
///   {"aps": {...}, "target": {"kind": "bill", "billId": "bill_…"}}         → Bill
/// Anything else, or an id with the wrong prefix, opens nothing.
enum PushPayload {
    static let targetKey = "target"

    static func route(from userInfo: [AnyHashable: Any]) -> AppRoute? {
        guard let target = userInfo[targetKey] as? [String: Any],
              let kind = target["kind"] as? String else { return nil }
        switch kind {
        case "movement":
            guard let id = target["movementId"] as? String, isId(id, prefix: "mv_") else { return nil }
            return .payment(movementId: id)
        case "bill":
            guard let id = target["billId"] as? String, isId(id, prefix: "bill_") else { return nil }
            return .bill(billId: id)
        default:
            return nil
        }
    }

    /// docs/CONTRACT.md "## Ids": the prefix, then 6 to 40 lowercase letters or digits.
    static func isId(_ value: String, prefix: String) -> Bool {
        guard value.hasPrefix(prefix) else { return false }
        let rest = value.dropFirst(prefix.count)
        return (6...40).contains(rest.count) && rest.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) }
    }
}
