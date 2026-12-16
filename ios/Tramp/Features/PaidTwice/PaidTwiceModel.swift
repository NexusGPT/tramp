import Foundation
import Observation

/// Paid twice's one state object: the open pairs, the state of the list, and the decision in flight.
/// Calls go through the generated client only: listDuplicates (open only), decideDuplicate.
@MainActor @Observable
final class PaidTwiceModel {
    enum Status: Equatable { case loading, ready, failed(String) }

    /// What the last decision recorded, shown until the next one.
    struct Outcome: Equatable {
        let verdict: DecideDuplicateBodyVerdict
        let supplier: String
        let refundCents: Int
        var text: String { PaidTwiceCopy.result(verdict, supplier: supplier, refundCents: refundCents) }
    }

    var status: Status
    /// Undecided pairs, oldest second payment first. The screen shows the first one.
    var items: [DuplicateView]
    var deciding: DecideDuplicateBodyVerdict?
    var decisionError: String?
    var outcome: Outcome?

    private let api: TrampClient
    let entityId: String?

    init(api: TrampClient, entityId: String? = nil, status: Status = .loading, items: [DuplicateView] = []) {
        self.api = api
        self.entityId = entityId
        self.status = status
        self.items = items
    }

    var current: DuplicateView? { items.first }

    /// Reads the open pairs. Pairs already on screen stay visible while it runs (never blank).
    func load() async {
        if items.isEmpty { status = .loading }
        do {
            let answer = try await api.listDuplicates(entityId: entityId, open: .true)
            items = answer.items.filter { $0.verdict == nil }
                .sorted { ($0.payments.last?.date ?? "") < ($1.payments.last?.date ?? "") }
            status = .ready
        } catch {
            if items.isEmpty { status = .failed(Self.wording(error)) } else { decisionError = Self.wording(error) }
        }
    }

    /// Records the verdict on the pair shown. One decision at a time; a second tap while one is in
    /// flight does nothing, so the same pair is never decided twice.
    func decide(_ verdict: DecideDuplicateBodyVerdict) async {
        guard deciding == nil, let pair = current else { return }
        deciding = verdict
        decisionError = nil
        defer { deciding = nil }
        do {
            let answer = try await api.decideDuplicate(duplicateId: pair.id, body: DecideDuplicateBody(verdict: verdict))
            items.removeAll { $0.id == pair.id }
            outcome = Outcome(verdict: verdict, supplier: pair.supplier.name,
                              refundCents: answer.refundToAsk || verdict == .doublePayment ? PaidTwiceCopy.refundCents(pair) : 0)
        } catch {
            decisionError = Self.wording(error)
        }
    }

    static func wording(_ error: Error) -> String {
        (error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal")
    }
}
