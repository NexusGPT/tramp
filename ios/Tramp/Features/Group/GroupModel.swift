import Foundation
import Observation

/// Group's one state object: the answer of `getGroup`, the call in flight, the order of the rows, and the
/// month download (`exportMonth`, one zip per centre). What is on screen stays while a reload runs.
@MainActor @Observable
final class GroupModel {
    enum Load: Equatable { case idle, loading, failed(String) }
    enum Order: Equatable { case late, amount }
    enum Export: Equatable {
        case idle
        case working(entity: String)
        case ready(entity: String, url: URL, documents: Int, rows: Int)
        case failed(entity: String, text: String)
    }

    private(set) var data: GetGroupResponse?
    /// Settable so previews and snapshot tests can show every state.
    var load: Load = .idle
    var order: Order = .late
    var export: Export = .idle
    let month: String?

    private let api: TrampClient
    private var ticket = 0

    init(api: TrampClient, month: String?, data: GetGroupResponse? = nil) {
        self.api = api
        self.month = month
        self.data = data
    }

    var shown: GetGroupResponseShown? { if case .shown(let s) = data { return s } else { return nil } }
    var notShown: Bool { if case .notShown = data { return true } else { return false } }
    var errorText: String? { if case .failed(let text) = load { return text } else { return nil } }

    /// The centres in the order picked: late items first (then amount), or amount first.
    var rows: [GetGroupResponseShownEntitiesItem] {
        let items = shown?.entities ?? []
        return items.sorted { a, b in
            let (la, lb) = (a.waiting.lateCount, b.waiting.lateCount)
            let (ca, cb) = (a.waiting.total.cents, b.waiting.total.cents)
            if order == .late, la != lb { return la > lb }
            if ca != cb { return ca > cb }
            return a.entity.name.localizedStandardCompare(b.entity.name) == .orderedAscending
        }
    }

    func toggleOrder() { order = order == .late ? .amount : .late }

    /// Reads the group; an answer that arrives after a newer request is dropped.
    func reload() async {
        ticket += 1
        let mine = ticket
        load = .loading
        do {
            let answer = try await api.getGroup(month: month)
            guard mine == ticket else { return }
            data = answer
            load = .idle
        } catch {
            guard mine == ticket else { return }
            load = .failed(Self.wording(error))
        }
    }

    /// Asks for one centre's zip of the shown month; returns its link to open. A second tap while one
    /// is being made does nothing.
    func download(_ entity: EntityRef) async -> URL? {
        guard let month = shown?.month else { return nil }
        if case .working = export { return nil }
        export = .working(entity: entity.name)
        do {
            let answer = try await api.exportMonth(entityId: entity.id, month: month)
            guard let url = URL(string: answer.download.url) else {
                export = .failed(entity: entity.name, text: ErrorWording.text(for: "internal"))
                return nil
            }
            export = .ready(entity: entity.name, url: url, documents: answer.documents, rows: answer.rows)
            return url
        } catch {
            export = .failed(entity: entity.name, text: Self.wording(error))
            return nil
        }
    }

    static func wording(_ error: Error) -> String {
        (error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal")
    }
}
