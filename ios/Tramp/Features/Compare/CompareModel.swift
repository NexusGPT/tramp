import Foundation
import Observation

/// Accessibility identifiers of the Compare screen, all under the `compare.` prefix (FeatureRegistry).
enum CompareID {
    static let screen = A11yID.Compare.screen
    static let back = "compare.back"
    static let close = "compare.close"
    static let summary = "compare.summary"
    static let paper = "compare.paper"
    static let accept = "compare.acceptAndMatch"
    static let retake = "compare.retake"
    static let failure = "compare.failure"
    static func diff(_ kind: MatchMovementBodyAcceptDifferencesItem) -> String { "compare.diff.\(kind.rawValue)" }
}

/// The Compare screen's one state object: what is shown and the two writes it may make.
@MainActor @Observable
final class CompareModel {
    enum Phase: Equatable {
        case loading
        case ready(CompareSheet)
        /// The payment or the check could not be read; `wording` is the contract's screen wording.
        case failed(String)
    }

    private(set) var phase: Phase
    /// True while Accept and match is on its way: the button is disabled, a second tap does nothing.
    private(set) var matching = false
    /// The wording of a refused match, shown under the buttons.
    private(set) var matchFailure: String?

    let movementId: String
    let documentId: String

    init(movementId: String, documentId: String, phase: Phase = .loading) {
        self.movementId = movementId
        self.documentId = documentId
        self.phase = phase
    }

    /// Reads the payment and the document's check together (two independent reads, one round),
    /// so the screen opens the same way after a reload or a push.
    func load(api: TrampClient) async {
        if case .ready = phase { return }
        phase = .loading
        do {
            async let movement = api.getMovement(movementId: movementId)
            async let added = api.getDocumentCheck(movementId: movementId, documentId: documentId)
            phase = .ready(CompareSheet(movement: try await movement, added: try await added))
        } catch let failure as APIFailure {
            phase = .failed(failure.wording)
        } catch {
            phase = .failed(ErrorWording.text(for: "internal"))
        }
    }

    /// Accept and match: one `POST /v1/movements/{id}/match` accepting exactly the differing details.
    /// Returns true when the pair is written.
    func accept(api: TrampClient) async -> Bool {
        guard case let .ready(sheet) = phase, !matching else { return false }
        matching = true
        matchFailure = nil
        defer { matching = false }
        do {
            _ = try await api.matchMovement(movementId: movementId,
                                            body: MatchMovementBody(documentId: sheet.documentId,
                                                                    acceptDifferences: sheet.acceptDifferences))
            return true
        } catch let failure as APIFailure {
            matchFailure = failure.wording
        } catch {
            matchFailure = ErrorWording.text(for: "internal")
        }
        return false
    }
}
