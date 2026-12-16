import Foundation
import Observation

/// The Payment screen's one state object: the movement as the service last answered it, the one write
/// in flight, and the words of the last failed action. Every call goes through the generated client.
@MainActor @Observable
final class PaymentModel {
    enum Phase {
        case loading
        case ready(GetMovementResponse)
        case failed(APIFailure)
    }

    enum Work: Equatable { case uploading, savingReason, decidingPair }

    /// docs/CONSTANTS.md C19 MAX_UPLOAD_BYTES: 10 MB per photo or file (no shared iOS constant yet).
    static let maxUploadBytes = 10 * 1024 * 1024
    static let tooLargeWording = "This file is over 10 MB. Pick a smaller one."

    let movementId: String
    private(set) var phase: Phase = .loading
    /// At most one write at a time: the shutter and every action button are off while it runs.
    private(set) var work: Work?
    /// The words of the last action that failed, shown under the card until the next action.
    var notice: String?

    init(movementId: String, phase: Phase = .loading) {
        self.movementId = movementId
        self.phase = phase
    }

    var movement: GetMovementResponse? {
        if case .ready(let m) = phase { return m }
        return nil
    }

    /// Reads the payment. A refresh keeps what is on screen; only a first read can show the error page.
    func load(_ api: TrampClient) async {
        do {
            phase = .ready(try await api.getMovement(movementId: movementId))
        } catch {
            if movement == nil { phase = .failed(Self.failure(error)) } else { notice = Self.failure(error).wording }
        }
    }

    /// Sends one photo or file. Returns where to go next (Check, or Compare when a detail differs),
    /// or nil when it failed or another write runs. The next screen reloads the check by itself.
    func addDocument(_ api: TrampClient, data: Data, source: AddDocumentBodySource,
                     fileName: String, contentType: AddDocumentBodyFileContentType) async -> AppRoute? {
        guard work == nil else { return nil }
        notice = nil
        guard data.count <= Self.maxUploadBytes else {
            notice = Self.tooLargeWording
            return nil
        }
        work = .uploading
        defer { work = nil }
        let body = AddDocumentBody(source: source, file: AddDocumentBodyFile(
            fileName: fileName, contentType: contentType, contentBase64: data.base64EncodedString()))
        do {
            let added = try await api.addDocument(movementId: movementId, body: body)
            return Self.next(movementId: movementId, documentId: added.document.id, verdict: added.check.verdict)
        } catch {
            notice = Self.failure(error).wording
            return nil
        }
    }

    /// "I have no document": the reason goes to the finance lead; the payment is read again after.
    @discardableResult
    func setReason(_ api: TrampClient, code: SetReasonBodyCode, note: String?) async -> Bool {
        guard work == nil else { return false }
        notice = nil
        work = .savingReason
        defer { work = nil }
        let trimmed = note?.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            _ = try await api.setReason(movementId: movementId,
                                        body: SetReasonBody(code: code, note: trimmed?.isEmpty == false ? trimmed : nil))
        } catch {
            notice = Self.failure(error).wording
            return false
        }
        await load(api)
        return true
    }

    /// Confirms or rejects a pair tramp proposed; the payment is read again after.
    func decide(_ api: TrampClient, pairId: String, confirm: Bool) async {
        guard work == nil else { return }
        notice = nil
        work = .decidingPair
        defer { work = nil }
        do {
            if confirm { _ = try await api.confirmPair(pairId: pairId) } else { _ = try await api.rejectPair(pairId: pairId) }
        } catch {
            notice = Self.failure(error).wording
            return
        }
        await load(api)
    }

    /// Movement and document ids only: no hand-off object travels with the route.
    static func next(movementId: String, documentId: String, verdict: DocumentCheckVerdict) -> AppRoute {
        verdict == .differs ? .compare(movementId: movementId, documentId: documentId)
                            : .checkDocument(movementId: movementId, documentId: documentId)
    }

    static func failure(_ error: Error) -> APIFailure {
        (error as? APIFailure) ?? APIFailure(status: 0, code: "internal", message: "\(error)")
    }
}
