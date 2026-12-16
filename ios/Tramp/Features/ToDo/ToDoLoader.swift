import Foundation
import Observation

/// Reads To do through the generated client (`getTodo`) and keeps the four states of the screen:
/// loading, the list (possibly empty), an error with the contract's wording, and offline with the last list.
@MainActor @Observable
final class ToDoLoader {
    enum Phase: Equatable {
        /// Nothing loaded yet and a call in flight.
        case loading
        /// The last answer of the service.
        case loaded(GetTodoResponse)
        /// The call failed and no list was ever loaded: the wording of `APIFailure`.
        case failed(APIFailure)
    }

    private(set) var phase: Phase = .loading
    /// Set when the last call failed offline while a list is shown: the list is the last one loaded.
    private(set) var offlineSince: Date?
    /// When the shown list arrived.
    private(set) var loadedAt: Date?
    /// Set when the last call failed for another reason while a list is shown.
    private(set) var refreshFailure: APIFailure?
    /// The entity filter (nil = every entity in scope).
    private(set) var entityId: String?
    /// The entities and per-entity counts of the last unfiltered answer, for the filter row.
    private(set) var allEntities: [EntityRef] = []
    private(set) var countsByEntity: [String: Int] = [:]
    private(set) var allCount = 0

    private var generation = 0

    init(entityId: String? = nil, initial: GetTodoResponse? = nil) {
        self.entityId = entityId
        if let initial { accept(initial) }
    }

    var response: GetTodoResponse? {
        if case .loaded(let r) = phase { return r }
        return nil
    }

    var isOffline: Bool { offlineSince != nil }

    /// The entity chip and filter show only with two or more entities in scope (contract, getTodo.entities).
    var showsEntities: Bool { allEntities.count >= 2 }

    /// Loads (or reloads) the list. An older call answering after a newer one is ignored.
    func load(_ api: TrampClient) async {
        generation += 1
        let mine = generation
        if response == nil { phase = .loading }
        do {
            let answer = try await api.getTodo(entityId: entityId)
            guard mine == generation else { return }
            accept(answer)
        } catch {
            guard mine == generation else { return }
            fail(error as? APIFailure ?? APIFailure(status: 0, code: "internal", message: "\(error)"))
        }
    }

    /// Shows one entity, or all of them with nil, then reloads.
    func filter(_ entity: String?, api: TrampClient) async {
        guard entity != entityId else { return }
        entityId = entity
        await load(api)
    }

    private func accept(_ answer: GetTodoResponse) {
        phase = .loaded(answer)
        ServiceDay.update(answer.today)
        loadedAt = Date()
        offlineSince = nil
        refreshFailure = nil
        if entityId == nil {
            allEntities = answer.entities
            allCount = answer.items.count
            countsByEntity = Dictionary(grouping: answer.items, by: \.entityId).mapValues(\.count)
        }
    }

    private func fail(_ failure: APIFailure) {
        guard response != nil else {
            phase = .failed(failure)
            return
        }
        if failure.isOffline {
            offlineSince = offlineSince ?? Date()
            refreshFailure = nil
        } else {
            refreshFailure = failure
        }
    }
}

extension TodoItem {
    /// The entity the item belongs to.
    var entityId: String {
        switch self {
        case .document(let v): return v.entity.id
        case .bill(let v): return v.entity.id
        case .paidTwice(let v): return v.entity.id
        case .pair(let v): return v.entity.id
        }
    }
}
