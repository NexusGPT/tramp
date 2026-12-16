#if DEBUG
import UIKit

/// Test builds only (FeatureRegistry.swift `LaunchSetting.cameraFixture`): the viewfinder shows a still
/// of the Garage Nordique invoice and the shutter returns mockups/journeys/photo/images/inv-a.jpg,
/// byte for byte (the fake reader recognises the photo by its SHA-256, so it is never re-encoded).
enum PaymentFixture {
    static let aimName = "payment-fixture-aim"
    static let shotName = "payment-fixture-shot"
    static let shotFileName = "inv-a.jpg"

    /// The fixture when a UI test launched the app with `TRAMP_UITEST_CAMERA_FIXTURE=garage-nordique-invoice`.
    static func fromLaunch(_ env: [String: String] = ProcessInfo.processInfo.environment) -> CameraFeed? {
        guard LaunchConfig.current().isUITest,
              env[LaunchSetting.cameraFixture] == LaunchSetting.garageNordiqueFixture else { return nil }
        return garageNordique()
    }

    static func garageNordique(bundle: Bundle = .main) -> CameraFeed? {
        guard let aimURL = bundle.url(forResource: aimName, withExtension: "jpg"),
              let shotURL = bundle.url(forResource: shotName, withExtension: "jpg"),
              let aim = UIImage(contentsOfFile: aimURL.path),
              let shot = try? Data(contentsOf: shotURL) else { return nil }
        return .fixture(aim: aim, shot: shot)
    }
}
#endif
