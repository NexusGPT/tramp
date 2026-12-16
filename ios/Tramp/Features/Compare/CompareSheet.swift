import Foundation

/// Everything the Compare screen shows, computed once from the payment (`GetMovementResponse`) and
/// the check of the added document (`AddDocumentResponse`). Pure: no call, no clock.
struct CompareSheet: Equatable {
    /// One of the four details, numbered as on the drawing: 1 total, 2 supplier, 3 date, 4 reference.
    struct Detail: Equatable, Identifiable {
        let kind: MatchMovementBodyAcceptDifferencesItem
        let pin: Int
        let label: String
        /// What the document says ("28 Oct"), or "Not found".
        let onDocument: String
        /// What the payment says ("29 Oct").
        let onPayment: String
        let equal: Bool
        var id: Int { pin }
    }

    let documentId: String
    let supplier: String
    let paidLine: String
    let amountCents: Int
    let summary: String
    /// The document as read: supplier, invoice reference, date, total (full date, "28 Oct 2026").
    let paperSupplier: String
    let paperReference: String
    let paperDate: String
    let paperTotalCents: Int?
    /// pin → equal, for the marks on the paper.
    let details: [Detail]
    /// Only the details that differ, in pin order: the list under the paper.
    var differing: [Detail] { details.filter { !$0.equal }.sorted { $0.pin < $1.pin } }
    /// The differences Accept and match accepts: exactly the check's `differs`.
    let acceptDifferences: [MatchMovementBodyAcceptDifferencesItem]

    func detail(_ kind: MatchMovementBodyAcceptDifferencesItem) -> Detail? {
        details.first { $0.kind == kind }
    }

    init(movement: GetMovementResponse, added: AddDocumentResponse) {
        let check = added.check.details
        let doc = added.document
        let missing = "Not found"
        documentId = doc.id
        supplier = movement.supplier?.name ?? movement.counterparty
        paidLine = CompareText.paidLine(date: movement.date, accountLabel: movement.account.label)
        amountCents = movement.amount.cents
        acceptDifferences = added.check.differs.map { MatchMovementBodyAcceptDifferencesItem(rawValue: $0.rawValue) ?? .reference }
        summary = CompareText.summary(differing: added.check.differs.count)
        paperSupplier = check.supplier.onDocument ?? doc.supplier ?? missing
        paperReference = check.reference.onDocument ?? doc.reference ?? doc.invoiceNumber ?? missing
        paperDate = (check.date.onDocument ?? doc.date).map(CompareText.fullDay) ?? missing
        paperTotalCents = check.total.onDocument?.cents ?? doc.total?.cents
        let euro: (Money?) -> String = { $0.map { EuroParts(cents: $0.cents).full } ?? missing }
        // A read total may be in any listed currency (CORE-SEAMS-V2 "A read amount keeps its currency"): euros show as €.
        let read: (DocumentCheckDetailsTotalOnDocument?) -> String = { $0?.shownText ?? missing }
        details = [
            Detail(kind: .total, pin: 1, label: CompareText.total, onDocument: read(check.total.onDocument),
                   onPayment: euro(check.total.onPayment), equal: check.total.equal),
            Detail(kind: .supplier, pin: 2, label: "Supplier", onDocument: check.supplier.onDocument ?? missing,
                   onPayment: check.supplier.onPayment ?? missing, equal: check.supplier.equal),
            Detail(kind: .date, pin: 3, label: CompareText.date,
                   onDocument: check.date.onDocument.map(CompareText.day) ?? missing,
                   onPayment: check.date.onPayment.map(CompareText.day) ?? missing, equal: check.date.equal),
            Detail(kind: .reference, pin: 4, label: "Reference", onDocument: check.reference.onDocument ?? missing,
                   onPayment: check.reference.onPayment ?? missing, equal: check.reference.equal),
        ]
    }
}
