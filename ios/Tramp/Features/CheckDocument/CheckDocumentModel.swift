import Foundation
import Observation

/// The one state object of Check the document: what is shown, and where Match and close stands.
@MainActor @Observable
final class CheckDocumentModel {
    enum Load: Equatable {
        case loading
        case ready(CheckDocumentContent)
        /// No check to show: the contract's wording for the failure.
        case failed(String)
    }

    enum Match: Equatable {
        case idle
        case matching
        case failed(String)
        case done
    }

    let movementId: String
    let documentId: String
    private(set) var load: Load = .loading
    private(set) var match: Match = .idle
    private(set) var photo: Data?

    init(movementId: String, documentId: String) {
        self.movementId = movementId
        self.documentId = documentId
    }

    /// The check, the payment and the To do go out together. Only the check is needed: without the
    /// other two the screen loses the account name and the Next line, never the four details.
    /// A reload keeps what is shown until the new answer arrives.
    func load(api: TrampClient) async {
        if case .failed = load { load = .loading }
        async let check = api.getDocumentCheck(movementId: movementId, documentId: documentId)
        async let movement = try? api.getMovement(movementId: movementId)
        async let todo = try? api.getTodo()
        do {
            let (answer, m, t) = try await (check, movement, todo)
            load = .ready(.make(check: answer, movement: m, todo: t, movementId: movementId))
        } catch {
            // A read cancelled because the screen went away (or redrew) is not a failure to show.
            if Task.isCancelled { return }
            if case .ready = load { return }
            load = .failed((error as? APIFailure)?.wording ?? ErrorWording.text(for: "internal"))
        }
    }

    /// The photo through its signed link (no session: the link carries its own signature).
    func loadPhoto(files: URLSession) async {
        guard photo == nil, case .ready(let content) = load, let url = content.photoURL else { return }
        guard let (data, response) = try? await files.data(from: url),
              (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? false else { return }
        photo = data
    }

    /// Match and close: one confirmed pair, the open item closed. Runs once at a time; a second tap
    /// while it runs does nothing. Returns true when the service confirmed the pair.
    @discardableResult
    func matchAndClose(api: TrampClient) async -> Bool {
        guard match != .matching, match != .done, case .ready(let content) = load,
              content.verdict == .match else { return false }
        match = .matching
        do {
            _ = try await api.matchMovement(movementId: movementId,
                                            body: MatchMovementBody(documentId: documentId, acceptDifferences: []))
            match = .done
            return true
        } catch let failure as APIFailure {
            match = .failed(failure.wording)
        } catch {
            match = .failed(ErrorWording.text(for: "internal"))
        }
        return false
    }
}
