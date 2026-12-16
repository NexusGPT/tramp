import Foundation
import Observation

/// The one state of the Bills screen: the month's bills from `listBills`, the stage filter, the search
/// text, and an upload in flight. A reload keeps the bills already on screen (never blank).
@MainActor
@Observable
final class BillsModel {
    enum Phase: Equatable {
        case loading
        case failed(String)
        case ready(ListBillsResponse)
    }

    /// A bill file the person picked or photographed, before it is sent.
    struct Picked: Equatable {
        let fileName: String
        let contentType: AddBillBodyFileContentType
        let data: Data
        let source: AddBillBodySource
    }

    let entityId: String?
    let month: String?
    private let client: TrampClient

    private(set) var phase: Phase = .loading
    private(set) var isReloading = false
    private(set) var stage: ListBillsStage?
    private(set) var isAdding = false
    private(set) var addError: String?
    var query = ""

    init(entityId: String?, month: String?, client: TrampClient) {
        self.entityId = entityId
        self.month = month
        self.client = client
    }

    var response: ListBillsResponse? {
        if case .ready(let r) = phase { return r }
        return nil
    }

    /// The cards, in the service's order, narrowed by the search text.
    var visibleItems: [BillRow] {
        (response?.items ?? []).filter { BillsText.matches($0, query: query) }
    }

    /// Bills whose next approval is this person's: the hero's "1 waits for you".
    var waitingApprovals: Int {
        (response?.items ?? []).filter { $0.needsYou && $0.stage == .toApprove }.count
    }

    func load() async {
        if response == nil { phase = .loading } else { isReloading = true }
        defer { isReloading = false }
        do {
            phase = .ready(try await client.listBills(entityId: entityId, month: month, stage: stage))
        } catch {
            // A failed refresh keeps the bills already shown; only a first load shows the failure.
            if response == nil { phase = .failed(Self.wording(error)) }
        }
    }

    func setStage(_ next: ListBillsStage?) async {
        guard next != stage else { return }
        stage = next
        await load()
    }

    /// Sends the file once (a second tap while one is in flight does nothing) and returns the new
    /// bill's id, so the screen can open it. The list refreshes behind it.
    func add(_ picked: Picked, to entity: String) async -> String? {
        guard !isAdding else { return nil }
        isAdding = true
        addError = nil
        defer { isAdding = false }
        let body = AddBillBody(entityId: entity, source: picked.source,
                               file: AddBillBodyFile(fileName: picked.fileName, contentType: picked.contentType,
                                                     contentBase64: picked.data.base64EncodedString()))
        do {
            let bill = try await client.addBill(body: body)
            await load()
            return bill.billId
        } catch {
            addError = Self.wording(error)
            return nil
        }
    }

    func clearAddError() { addError = nil }

    private static func wording(_ error: Error) -> String {
        (error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal")
    }
}
