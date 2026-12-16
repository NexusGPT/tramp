import Foundation

/// Everything the person typed during sign-up, and what it turns into: the body of `createOrganisation`
/// and the entities added right after it. A value type, so each step's rules are testable without a screen.
struct SignUpForm: Equatable {
    enum Shape: Equatable { case oneCompany, group }

    /// The word an organisation picks for an entity (docs/CONTRACT.md "Organisation model").
    struct Word: Equatable, Hashable {
        let singular: String
        let plural: String
        static let companies = Word(singular: "Company", plural: "Companies")
        static let centres = Word(singular: "Centre", plural: "Centres")
        static let shops = Word(singular: "Shop", plural: "Shops")
        static let subsidiaries = Word(singular: "Subsidiary", plural: "Subsidiaries")
        static let choices: [Word] = [.companies, .centres, .shops, .subsidiaries]
    }

    /// The contract's limits (contracts/src/api/organisation.ts): every name 1 to 120 characters.
    static let maxNameLength = 120

    /// From Sign-in (`SignUpStart`): the email and the code it just checked.
    var email = ""
    var code = ""
    var shape: Shape?
    /// A group's entities, in the order they were added; the first one is created with the organisation.
    var entities: [String] = []
    var organisationName = ""
    var word: Word = .companies
    var personName = ""

    var trimmedEmail: String { email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }

    static func cleanName(_ raw: String) -> String {
        let collapsed = raw.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return String(collapsed.prefix(maxNameLength))
    }

    /// Adds a typed entity name; refuses an empty one and a repeat (case and spaces ignored).
    @discardableResult
    mutating func addEntity(_ raw: String) -> Bool {
        let name = Self.cleanName(raw)
        guard !name.isEmpty, !entities.contains(where: { $0.caseInsensitiveCompare(name) == .orderedSame })
        else { return false }
        entities.append(name)
        return true
    }

    /// Step 1 of 3 can go on: one company, or a group with at least its first entity named.
    var shapeComplete: Bool {
        switch shape {
        case .oneCompany: return true
        case .group: return !entities.isEmpty
        case nil: return false
        }
    }

    var namesComplete: Bool { !Self.cleanName(organisationName).isEmpty }
    var personComplete: Bool { !Self.cleanName(personName).isEmpty }

    /// One company: the company is its own first entity, under the default word Company.
    var firstEntityName: String {
        shape == .group ? (entities.first ?? "") : Self.cleanName(organisationName)
    }

    /// The entities after the first one: added with `addEntity` once the organisation exists.
    var laterEntities: [String] { shape == .group ? Array(entities.dropFirst()) : [] }

    var effectiveWord: Word { shape == .group ? word : .companies }

    var createBody: CreateOrganisationBody {
        CreateOrganisationBody(
            email: trimmedEmail, code: code, personName: Self.cleanName(personName),
            organisationName: Self.cleanName(organisationName), hasSubsidiaries: shape == .group,
            entityWord: CreateOrganisationBodyEntityWord(singular: effectiveWord.singular, plural: effectiveWord.plural),
            firstEntityName: firstEntityName)
    }
}
