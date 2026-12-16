import Foundation
import XCTest
@testable import Tramp

/// The Compare screen's data, read from the contract's own examples (contracts/examples/), never retyped.
enum CompareFixtures {
    static let repo = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    static func example<T: Decodable>(_ name: String, as type: T.Type) throws -> T {
        let url = repo.appendingPathComponent("contracts/examples/\(name).json")
        return try JSONDecoder().decode(T.self, from: Data(contentsOf: url))
    }

    /// Cabinet Alpha's check as getDocumentCheck answers it (the route the screen reads), exactly as the
    /// contract example says: only the reference differs (28 Oct is inside the window of the 29 Oct payment).
    static func added() throws -> AddDocumentResponse {
        try example("getDocumentCheck.cabinet-alpha-compare", as: AddDocumentResponse.self)
    }

    static func checkAnswer() throws -> Data {
        try Data(contentsOf: repo.appendingPathComponent("contracts/examples/getDocumentCheck.cabinet-alpha-compare.json"))
    }

    /// An extra case: the date outside the window too ("2 details differ": date and reference), the state
    /// the drawing #zs4 shows. Lead's ruling 15 Dec: the contract's window decides; the drawing is outdated.
    static func addedAsDrawn() throws -> AddDocumentResponse {
        var a = try added()
        a.check.details.date.equal = false
        a.check.differs = [.date, .reference]
        a.check.equalCount = 2
        return a
    }

    /// Cabinet Alpha's payment. No getMovement example exists for it: the Garage Nordique one (same
    /// centre, same BNP 2204 account) with Cabinet Alpha's values from matchMovement.garage-nordique.json
    /// `next` (mv_ca20261029, paid 29 Oct, €817.43, sup_cabalpha1).
    static func movement(supplier: String = "Cabinet Alpha") throws -> GetMovementResponse {
        var m = try example("getMovement.garage-nordique", as: GetMovementResponse.self)
        let match = try JSONDecoder().decode(MatchMovementResponse.self, from: try matchAnswer())
        guard case let .document(next)? = match.next else {
            throw NSError(domain: "CompareFixtures", code: 1, userInfo: [NSLocalizedDescriptionKey:
                "matchMovement.garage-nordique.json no longer names a document item as next"])
        }
        m.movementId = next.movementId
        m.date = next.paidOn
        m.amount = next.amount
        m.counterparty = supplier
        m.reference = "INV-2219"
        m.supplier = GetMovementResponseSupplier(id: next.supplier.id, name: supplier, email: nil)
        m.expected.supplier = supplier
        m.expected.amount = next.amount
        m.expected.paidOn = m.date
        m.expected.reference = "INV-2219"
        return m
    }

    /// matchMovement.garage-nordique.json exactly as the contract example holds it.
    static func matchAnswer() throws -> Data {
        try Data(contentsOf: repo.appendingPathComponent("contracts/examples/matchMovement.garage-nordique.json"))
    }

    /// The 40-character company name test: Cabinet Alpha's full name in listMovements.aurore-november
    /// ("Cabinet Alpha Expertise Comptable SPRL", 38 characters) with " &" added to reach 40.
    static let longSupplier = "Cabinet Alpha Expertise Comptable SPRL &"
}
