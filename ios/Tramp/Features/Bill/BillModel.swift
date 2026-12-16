import Foundation
import Observation

/// The one state of the Bill screen. It shows what the service decides and sends exactly one write per
/// tap: Approve carries the warnings on screen at that tap, Reject carries the typed reason, Correct
/// carries only the values the person changed. Each answer replaces the bill on screen.
@MainActor
@Observable
final class BillModel {
    enum Phase: Equatable {
        case loading
        case failed(String)
        case ready
    }

    let billId: String
    private let client: TrampClient

    private(set) var phase: Phase = .loading
    private(set) var bill: BillDetail?
    private(set) var isWorking = false
    private(set) var actionError: String?

    init(billId: String, client: TrampClient) {
        self.billId = billId
        self.client = client
    }

    /// For previews and snapshots: a bill already read.
    init(bill: BillDetail, client: TrampClient) {
        self.billId = bill.billId
        self.client = client
        self.bill = bill
        self.phase = .ready
    }

    var canApprove: Bool { bill.map(BillText.mayDecide) == true && !isWorking }

    func load() async {
        if bill == nil { phase = .loading }
        do {
            bill = try await client.getBill(billId: billId)
            phase = .ready
        } catch {
            if bill == nil { phase = .failed(Self.wording(error)) } else { actionError = Self.wording(error) }
        }
    }

    /// Approves the current step with the warnings this person saw. A refusal (the warnings changed,
    /// the step moved on) re-reads the bill so the screen shows what now stands.
    func approve() async {
        guard canApprove, let bill else { return }
        await write { try await $0.approveBill(billId: bill.billId, body: ApproveBillBody(warningsShown: bill.warnings)) }
    }

    /// Rejects with a reason of 1 to 500 characters. Returns true when the service took it.
    @discardableResult
    func reject(reason typed: String) async -> Bool {
        guard let bill, BillText.mayDecide(bill), !isWorking, let reason = BillText.rejectReason(typed) else { return false }
        return await write { try await $0.rejectBill(billId: bill.billId, body: RejectBillBody(reason: reason)) }
    }

    /// Sends a correction. Returns true when the service took it.
    @discardableResult
    func correct(_ body: CorrectBillBody) async -> Bool {
        guard let bill, BillText.mayCorrect(bill), !isWorking else { return false }
        return await write { try await $0.correctBill(billId: bill.billId, body: body) }
    }

    func clearActionError() { actionError = nil }

    @discardableResult
    private func write(_ call: (TrampClient) async throws -> BillDetail) async -> Bool {
        isWorking = true
        actionError = nil
        defer { isWorking = false }
        do {
            bill = try await call(client)
            return true
        } catch {
            actionError = Self.wording(error)
            if let failure = error as? APIFailure, failure.code == "conflict",
               let fresh = try? await client.getBill(billId: billId) {
                bill = fresh
            }
            return false
        }
    }

    private static func wording(_ error: Error) -> String {
        (error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal")
    }
}
