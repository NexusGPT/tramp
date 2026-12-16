import Foundation

/// Where the app talks to, and the test-only launch settings (FeatureRegistry.swift `LaunchSetting`).
/// A release build reads no launch setting at all: the `#if DEBUG` branches are compiled out.
struct LaunchConfig: Sendable {
    /// tramp's service. Test builds: `TRAMP_API_URL`. Otherwise the Info.plist key `TrampAPIURL`
    /// (set by ios-release), else the local service of docs/DIGEST.md "Run commands".
    let apiURL: URL
    /// A session token to open signed in with (`TRAMP_UITEST_SESSION`, only with `-TrampUITest YES`).
    let uiTestSession: String?
    /// True when launched by a UI test (`-TrampUITest YES`).
    let isUITest: Bool

    static let infoPlistAPIKey = "TrampAPIURL"
    static let localService = URL(string: "http://localhost:3210")!

    static func current(_ process: ProcessInfo = .processInfo, bundle: Bundle = .main) -> LaunchConfig {
        let plistURL = (bundle.object(forInfoDictionaryKey: infoPlistAPIKey) as? String).flatMap(URL.init(string:))
        #if DEBUG
        let env = process.environment
        let isUITest = UserDefaults.standard.bool(forKey: String(LaunchSetting.uiTestArgument.dropFirst()))
        let envURL = env[LaunchSetting.apiURL].flatMap { $0.isEmpty ? nil : URL(string: $0) }
        let session = isUITest ? env[LaunchSetting.uiTestSession].flatMap { $0.isEmpty ? nil : $0 } : nil
        return LaunchConfig(apiURL: envURL ?? plistURL ?? localService, uiTestSession: session, isUITest: isUITest)
        #else
        return LaunchConfig(apiURL: plistURL ?? localService, uiTestSession: nil, isUITest: false)
        #endif
    }
}
