import SwiftUI
import XCTest
@testable import Tramp

/// DS-040…DS-059: the gallery renders in light and dark at the 390 and the smallest supported width (375),
/// and the two themes really differ.
@MainActor
final class DSGallerySnapshotTests: XCTestCase {
    func test_DS040_galleryBothThemesBothWidths() throws {
        var images: [String: UIImage] = [:]
        for width in [390, 375] as [CGFloat] {
            for dark in [false, true] {
                for (index, page) in [DSGalleryContent.Page.parts, .foundations].enumerated() {
                    let name = "gallery-\(Int(width))-\(dark ? "dark" : "light")-\(index + 1)"
                    let image = try DSRenderer.snapshot(DSGalleryContent(page: page), name: name, width: width, dark: dark)
                    images[name] = image
                    XCTAssertGreaterThan(image.size.height, 900, "\(name) did not lay out")
                    // The bottom-left corner is the bare page ground (the top carries the faint glow).
                    let ground = try XCTUnwrap(TrampTokens.pair("bg").map { dark ? $0.dark : $0.light })
                    let bottom = Int(image.size.height) - 3
                    assertPixel(pixel(image, x: 2, y: bottom), DSPixel.bytes(ground), accuracy: 2)
                }
            }
        }
        let light = try XCTUnwrap(images["gallery-390-light-1"]), dark = try XCTUnwrap(images["gallery-390-dark-1"])
        XCTAssertNotEqual(light.pngData(), dark.pngData(), "dark mode did not change the gallery")
        // Each page's bottom-left corner is the ground token of its theme (checked above).
    }

    /// The To do top at the largest text size, at both widths, for the eye check of "no cut amount".
    func test_DS041_largestTextSize() throws {
        let sample = VStack(alignment: .leading, spacing: 16) {
            GalleryHero()
            GalleryRows()
            GalleryButtons()
        }
        .padding(.horizontal, TrampMetrics.screenMargin).padding(.vertical, 22)
        .background(TrampScreenBackground())
        for width in [390, 375] as [CGFloat] {
            for dark in [false, true] {
                try DSRenderer.snapshot(sample, name: "ax5-\(Int(width))-\(dark ? "dark" : "light")",
                                        width: width, dark: dark, typeSize: .accessibility5)
            }
        }
    }

    /// One capture per part, light and dark, at 390.
    func test_DS042_eachPart() throws {
        let parts: [(String, AnyView)] = [
            ("orb", AnyView(GalleryOrbs())), ("item-card-rows", AnyView(GalleryRows())),
            ("pill-nav", AnyView(PillNav(items: PillNav.Item.drawn, selection: .constant("gallery.nav.todo")))),
            ("chip", AnyView(GalleryChips(selection: .constant("All")))), ("hero-amount", AnyView(GalleryHero())),
            ("state-tag", AnyView(GalleryTags())), ("detail-check-row", AnyView(GalleryChecks())),
            ("bars", AnyView(GalleryBars())), ("pressed", AnyView(GalleryPressed())),
            ("approval-steps", AnyView(GalleryApproval())), ("month-ring", AnyView(GalleryRings())),
            ("buttons", AnyView(GalleryButtons())), ("icons", AnyView(GalleryIcons())),
        ]
        for (name, view) in parts {
            for dark in [false, true] {
                let framed = view.frame(maxWidth: .infinity, alignment: .leading).padding(TrampMetrics.screenMargin).background(TrampScreenBackground())
                try DSRenderer.snapshot(framed, name: "part-\(name)-\(dark ? "dark" : "light")", width: 390, dark: dark)
            }
        }
    }

    private func pixel(_ image: UIImage, x: Int, y: Int) -> [Int] {
        // The capture may be 16 bits per channel: redraw the one point into an 8-bit sRGB pixel.
        guard let cg = image.cgImage,
              let crop = cg.cropping(to: CGRect(x: x * Int(image.scale), y: y * Int(image.scale), width: 1, height: 1)),
              let space = CGColorSpace(name: CGColorSpace.sRGB) else { return [] }
        var p = [UInt8](repeating: 0, count: 4)
        let ok = p.withUnsafeMutableBytes { buf -> Bool in
            guard let ctx = CGContext(data: buf.baseAddress, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                                      space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            ctx.draw(crop, in: CGRect(x: 0, y: 0, width: 1, height: 1))
            return true
        }
        return ok ? [Int(p[0]), Int(p[1]), Int(p[2])] : []
    }
}

private func assertPixel(_ a: [Int], _ b: [Int], accuracy: Int, file: StaticString = #filePath, line: UInt = #line) {
    guard a.count == b.count else { return XCTFail("pixel \(a) vs \(b)", file: file, line: line) }
    for (x, y) in zip(a, b) where abs(x - y) > accuracy {
        return XCTFail("pixel \(a.map { String($0, radix: 16) }) vs \(b.map { String($0, radix: 16) })", file: file, line: line)
    }
}
