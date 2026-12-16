import Foundation

/// The second step the service asks after a right email code (contracts/src/api/auth.ts SecondStepAsked): no
/// session yet, the ways this person can give it, and the pending token that carries the sign-in for 10 minutes.
/// The token is kept in memory only, for the calls that finish the step (security scheme "pendingSignIn").
struct SignInSecondStepAsk: Equatable {
    /// The ways, in the order the screen shows them.
    enum Way: Equatable, CaseIterable { case iphone, authenticator, emailCode, passkey }

    let ways: [Way]
    let pendingToken: String
    let approvalId: String?
    let number: Int?

    init(_ asked: OpenSessionResponseVariant2) {
        let given = Set(asked.secondStep.map(Self.way))
        ways = Way.allCases.filter(given.contains)
        pendingToken = asked.pendingToken
        approvalId = asked.signInApprovalId
        number = asked.number
    }

    private static func way(_ item: OpenSessionResponseVariant2SecondStepItem) -> Way {
        switch item {
        case .iphone: return .iphone
        case .authenticator: return .authenticator
        case .emailCode: return .emailCode
        case .passkey: return .passkey
        }
    }

    /// The email code is offered only when the answer lists it.
    var offersEmailCode: Bool { ways.contains(.emailCode) }
    /// An iPhone approval is followed only with the request's id.
    var offersIphone: Bool { ways.contains(.iphone) && approvalId != nil }
    /// A way the phone can finish: an iPhone approval, an authenticator code or an email code. A passkey it cannot.
    var phoneCanFinish: Bool { offersIphone || ways.contains(.authenticator) || offersEmailCode }

    /// One plain line per way, in screen order.
    var lines: [String] { ways.map(line) }

    func line(_ way: Way) -> String {
        switch way {
        case .iphone: return SignInWording.iphoneStep(number: number)
        case .authenticator: return SignInWording.authenticatorStep
        case .emailCode: return SignInWording.emailCodeStep
        case .passkey: return offersEmailCode ? SignInWording.passkeyStepWithEmail : SignInWording.passkeyStep
        }
    }
}

/// What the service answered about the iPhone approval (GET /v1/auth/sign-in-approvals/{id}).
enum SignInApprovalAnswer: Equatable {
    case approved(token: String)
    case waiting
    case refused
    case expired

    /// `{ state, token… }`: approved carries the session; anything unreadable counts as still waiting.
    init(_ answer: JSONValue) {
        guard case .object(let fields) = answer, case .string(let state)? = fields["state"] else { self = .waiting; return }
        switch state {
        case "approved":
            if case .string(let token)? = fields["token"] { self = .approved(token: token) } else { self = .waiting }
        case "refused": self = .refused
        case "expired": self = .expired
        default: self = .waiting
        }
    }
}

extension SignInWording {
    static let secondStepTitle = "One more step"
    static let secondStepIntro = "Your organisation asks for a second step before you sign in."
    static func iphoneStep(number: Int?) -> String {
        guard let number else { return "Approve this sign-in on your iPhone." }
        return "Approve this sign-in on your iPhone: pick \(number) there."
    }
    static let authenticatorStep = "Type the 6-digit code from your authenticator app."
    static let emailCodeStep = "Or get a 6-digit code by email."
    static let passkeyStep = "This sign-in asks for a passkey. The tramp app cannot use a passkey yet."
    static let passkeyStepWithEmail = "The tramp app cannot use a passkey yet: use a code by email instead."
    static let noWayOnPhone = "Finish this sign-in where you can use your passkey."
    static let sendSecondCode = "Email me a code"
    static let secondCodeSent = "We sent a 6-digit code to"
    static let checkApproval = "I approved it"
    static let approvalWaiting = "Not approved yet. Approve it on your iPhone, then try again."
    static let approvalRefused = "This sign-in was refused on your iPhone. Start again."
    static let approvalExpired = "The approval request expired. Start again."
    static let authenticatorLabel = "Authenticator code"
}
