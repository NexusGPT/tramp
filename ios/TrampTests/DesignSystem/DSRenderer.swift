import SwiftUI
import UIKit
import XCTest
@testable import Tramp

/// Renders a SwiftUI view in a real window (so frosted materials draw) and writes PNGs for review.
enum DSRenderer {
    /// Where captures go: `DS_CAPTURE_DIR` (set as TEST_RUNNER_DS_CAPTURE_DIR on xcodebuild), else temp.
    static var outputDir: URL {
        let path = ProcessInfo.processInfo.environment["DS_CAPTURE_DIR"] ?? NSTemporaryDirectory()
        let url = URL(fileURLWithPath: path)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    @MainActor
    static func host<V: View>(_ view: V, width: CGFloat, dark: Bool,
                              typeSize: DynamicTypeSize = .large) -> UIHostingController<AnyView> {
        let plain = AnyView(view.environment(\.dynamicTypeSize, typeSize))
        let host = UIHostingController(rootView: plain)
        host.overrideUserInterfaceStyle = dark ? .dark : .light
        host.safeAreaRegions = [] // a capture is the content alone, never offset by the status bar inset
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        let window = scene.map { UIWindow(windowScene: $0) } ?? UIWindow()
        window.overrideUserInterfaceStyle = dark ? .dark : .light
        window.rootViewController = host
        window.isHidden = false
        // Measure inside a window (its traits apply), then fit the window to the content. Every window
        // stays under maxHeight: at 3x a layer over 8,192 pixels draws black.
        let maxHeight: CGFloat = 2_700
        let guess = host.sizeThatFits(in: CGSize(width: width, height: maxHeight)).height
        window.frame = CGRect(x: 0, y: 0, width: width, height: min(maxHeight, max(guess * 1.4, 10)))
        host.view.frame = window.bounds
        host.view.setNeedsLayout(); host.view.layoutIfNeeded()
        let fit = min(maxHeight, host.sizeThatFits(in: CGSize(width: width, height: maxHeight)).height)
        // Then pin the content to the top, so any spare room ends below it, never above.
        host.rootView = AnyView(plain.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(TrampColor.background))
        window.frame = CGRect(x: 0, y: 0, width: width, height: max(fit, 10))
        host.view.frame = window.bounds
        host.view.setNeedsLayout(); host.view.layoutIfNeeded()
        retained.append(window)
        return host
    }

    @MainActor private static var retained: [UIWindow] = []

    @MainActor
    @discardableResult
    static func snapshot<V: View>(_ view: V, name: String, width: CGFloat, dark: Bool,
                                  typeSize: DynamicTypeSize = .large) throws -> UIImage {
        let host = host(view, width: width, dark: dark, typeSize: typeSize)
        RunLoop.main.run(until: Date().addingTimeInterval(0.4))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 2
        format.preferredRange = .standard // 8 bits per channel: a capture is a review picture, not a master
        let image = UIGraphicsImageRenderer(bounds: host.view.bounds, format: format).image { _ in
            host.view.drawHierarchy(in: host.view.bounds, afterScreenUpdates: true)
        }
        let url = outputDir.appendingPathComponent(name + ".png")
        try XCTUnwrap(image.pngData()).write(to: url)
        return image
    }
}
