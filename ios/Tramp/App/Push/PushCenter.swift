import UIKit
import UserNotifications

/// Notifications: asks once to be allowed to send them, registers the phone's push token with the
/// service (`PUT /v1/devices`), and opens the payment or bill a tapped notification carries.
/// The app delegate (TrampApp.swift) hands Apple's callbacks here.
@MainActor
final class PushCenter: NSObject, UNUserNotificationCenterDelegate {
    private let session: Session
    private let router: Router
    private let api: TrampClient
    private let isUITest: Bool

    init(session: Session, router: Router, api: TrampClient, isUITest: Bool) {
        self.session = session
        self.router = router
        self.api = api
        self.isUITest = isUITest
        super.init()
        UNUserNotificationCenter.current().delegate = self
    }

    /// Signed in: ask to send notifications (never during a UI test, whose alert would stop it),
    /// then register with Apple. Push is on from the start (PRD R-006).
    func start() {
        guard session.isSignedIn else { return }
        let center = UNUserNotificationCenter.current()
        Task {
            var allowed = await center.notificationSettings().authorizationStatus == .authorized
            if !allowed && !isUITest {
                allowed = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
            }
            if allowed { UIApplication.shared.registerForRemoteNotifications() }
        }
    }

    func registered(token: Data) {
        let hex = token.map { String(format: "%02x", $0) }.joined()
        let device = UIDevice.current.identifierForVendor?.uuidString ?? "unknown-device"
        #if DEBUG
        let environment = RegisterDeviceBodyEnvironment.sandbox
        #else
        let environment = RegisterDeviceBodyEnvironment.production
        #endif
        let body = RegisterDeviceBody(deviceId: device, pushToken: hex, platform: "ios", environment: environment)
        Task { _ = try? await api.registerDevice(body: body) }
    }

    /// A notification tapped (app open, in the background, or launched by it). The completion-handler form,
    /// answered on the main thread: the async form ends off it, which UIKit stops with an assertion
    /// while it takes the background snapshot (seen in this lane's push check).
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
                                            didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        let route = PushPayload.route(from: response.notification.request.content.userInfo)
        DispatchQueue.main.async {
            MainActor.assumeIsolated { self.open(route) }
            completionHandler()
        }
    }

    /// A notification arriving while the app is open still shows as a banner.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
                                            willPresent notification: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        DispatchQueue.main.async { completionHandler([.banner, .sound, .list]) }
    }

    func open(_ route: AppRoute?) {
        guard let route else { return }
        router.openFromOutside(route, signedIn: session.isSignedIn)
    }
}
