import Foundation
import Observation

/// The one state of the Ask supplier screen. It reads the draft and the payment together, and sends
/// only from `send()`, which only the Send button calls: no supplier email leaves without that tap.
@MainActor
@Observable
final class AskSupplierModel {
    enum Phase: Equatable {
        case loading
        case failed(String)
        case ready
        case sent(askedLine: String)
    }

    /// The payment line above the email: supplier initials, amount and date.
    struct Context: Equatable {
        let supplierName: String
        let cents: Int
        let paidOn: String
    }

    let movementId: String
    private let client: TrampClient

    private(set) var phase: Phase = .loading
    private(set) var draft: DraftRequestResponse?
    private(set) var context: Context?
    private(set) var isSending = false
    private(set) var sendError: String?
    var to = ""
    var subject = ""
    var body = DraftBody(message: "", signature: "")

    init(movementId: String, client: TrampClient) {
        self.movementId = movementId
        self.client = client
    }

    var toIsValid: Bool { AskSupplierText.isValidEmail(to) }
    var canSend: Bool { phase == .ready && toIsValid && !isSending && draft != nil }

    /// Draft and payment go out together; the payment only adds the context line, so its failure
    /// never blocks the email.
    func load() async {
        phase = .loading
        async let draftCall = client.draftRequest(body: DraftRequestBody(movementId: movementId))
        async let movementCall = client.getMovement(movementId: movementId)
        do {
            let fresh = try await draftCall
            apply(fresh)
            if let movement = try? await movementCall {
                context = Context(supplierName: movement.supplier?.name ?? movement.counterparty,
                                  cents: movement.amount.cents, paidOn: movement.date)
            }
            phase = .ready
        } catch {
            _ = try? await movementCall
            phase = .failed(Self.wording(error))
        }
    }

    /// Sends the reviewed email once. A refused one-use token is replaced by a fresh draft token,
    /// keeping every edit, so the next tap can send.
    func send() async {
        guard canSend, let draft else { return }
        isSending = true
        sendError = nil
        defer { isSending = false }
        let request = SendRequestBody(movementId: movementId, to: to.trimmingCharacters(in: .whitespaces),
                                      subject: subject, body: body.joined, tapToken: draft.tapToken)
        do {
            let answer = try await client.sendRequest(body: request)
            phase = .sent(askedLine: AskSupplierText.askedLine(askedDate: answer.openItem.askedDate,
                                                               sentAt: answer.request.sentAt))
        } catch {
            sendError = Self.wording(error)
            if let failure = error as? APIFailure, ["conflict", "not_allowed"].contains(failure.code),
               let fresh = try? await client.draftRequest(body: DraftRequestBody(movementId: movementId)) {
                self.draft = fresh
            }
        }
    }

    private func apply(_ fresh: DraftRequestResponse) {
        draft = fresh
        to = fresh.to
        subject = fresh.subject
        body = DraftBody(splitting: fresh.body)
    }

    private static func wording(_ error: Error) -> String {
        (error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal")
    }
}
