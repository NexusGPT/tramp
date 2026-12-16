import Foundation
import Observation

/// Matched's one state object: the month's list from `listMovements`, the call in flight, and the two
/// filters (a day chip, the search words). The list on screen stays while a new month loads (never blank).
@MainActor @Observable
final class MatchedModel {
    enum Load: Equatable { case idle, loading, failed(String) }

    let entityId: String?
    let today: String
    private(set) var data: ListMovementsResponse?
    /// Settable so previews and snapshot tests can show the loading and failed states.
    var load: Load = .idle
    /// The month asked for; nil = the service's current month.
    private(set) var month: String?
    /// The newest month of the picker: the first month the service answered with.
    private(set) var latestMonth: String?
    var day: String?
    var query = ""
    var searching = false

    private let api: TrampClient
    private var ticket = 0

    init(api: TrampClient, entityId: String?, month: String?, today: String = MatchedDates.today(),
         data: ListMovementsResponse? = nil) {
        self.api = api
        self.entityId = entityId
        self.month = month
        self.today = today
        self.data = data
        self.latestMonth = data?.month
    }

    var shownMonth: String? { data?.month ?? month }
    var chips: [MatchedDayChip] { data.map { MatchedFilter.chips($0, today: today) } ?? [] }
    var rows: [MovementRow] {
        MatchedFilter.rows(data?.items ?? [], day: day, query: searching ? query : "", today: today)
    }
    var isFiltered: Bool { day != nil || (searching && !MatchedFilter.fold(query).isEmpty) }
    var errorText: String? { if case .failed(let text) = load { return text } else { return nil } }
    var pickerMonths: [String] {
        guard let last = latestMonth ?? shownMonth else { return [] }
        return MatchedDates.months(endingAt: last)
    }

    /// Reads the month; an answer that arrives after a newer request is dropped.
    func reload() async {
        ticket += 1
        let mine = ticket
        load = .loading
        do {
            let answer = try await api.listMovements(entityId: entityId, month: month)
            guard mine == ticket else { return }
            data = answer
            if latestMonth == nil || answer.month > (latestMonth ?? "") { latestMonth = answer.month }
            if let day, !answer.missingDays.contains(where: { $0.date == day }) { self.day = nil }
            load = .idle
        } catch {
            guard mine == ticket else { return }
            load = .failed(Self.wording(error))
        }
    }

    func show(month next: String) async {
        guard next != shownMonth else { return }
        month = next
        day = nil
        await reload()
    }

    /// Tapping the chip already chosen goes back to all payments.
    func pick(day next: String?) { day = (next == day) ? nil : next }

    func closeSearch() {
        query = ""
        searching = false
    }

    static func wording(_ error: Error) -> String {
        (error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal")
    }
}
