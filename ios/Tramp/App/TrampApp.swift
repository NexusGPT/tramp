import SwiftUI

/// The app entry: builds the session, the router and the API client once, gives them to every screen
/// through the environment, and wires Apple's notification callbacks to the push center.
@main
struct TrampApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate

    var body: some Scene {
        WindowGroup {
            ShellRoot()
                .environment(delegate.shell.session)
                .environment(delegate.shell.router)
                .environment(\.api, delegate.shell.api)
        }
    }
}

/// The three objects every screen shares.
@MainActor
final class Shell {
    let config = LaunchConfig.current()
    let session: Session
    let router = Router()
    let api: TrampClient
    let push: PushCenter

    init() {
        let session = Session(config: config)
        let api = TrampClient(
            baseURL: config.apiURL,
            token: { Keychain.session.read() },
            signedOut: { Task { @MainActor in session.endLocally() } })
        session.api = api
        self.session = session
        self.api = api
        let push = PushCenter(session: session, router: router, api: api, isUITest: config.isUITest)
        session.onSignedIn = { push.start() }
        self.push = push
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    @MainActor lazy var shell = Shell()

    @MainActor
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        shell.push.start()
        return true
    }

    @MainActor
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        shell.push.registered(token: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        print("tramp: push registration failed: \(error.localizedDescription)")
    }
}

extension EnvironmentValues {
    /// tramp's service, for every screen: `@Environment(\.api) private var api`.
    @Entry var api: TrampClient = TrampClient(baseURL: LaunchConfig.localService, token: { nil }, signedOut: {})
}
