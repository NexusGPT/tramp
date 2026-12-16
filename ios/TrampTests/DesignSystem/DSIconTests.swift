import SwiftUI
import XCTest
@testable import Tramp

/// DS-020…DS-039: every icon is a vendored lucide file drawn at stroke 1.8, and no SF Symbol is used.
final class DSIconTests: XCTestCase {
    func test_DS020_everyIconLoadsAndFitsItsBox() {
        for name in TrampIconName.allCases {
            guard let doc = SVGDocument.named(name.fileName) else { return XCTFail("\(name.fileName).svg missing") }
            let box = doc.path.boundingBoxOfPath
            XCTAssertFalse(doc.path.isEmpty, "\(name) has no path")
            XCTAssertTrue(doc.viewBox.insetBy(dx: -1, dy: -1).contains(box), "\(name) draws outside its box: \(box)")
            XCTAssertGreaterThan(box.width + box.height, 4, "\(name) is nearly empty")
        }
    }

    func test_DS021_strokeIs1_8() {
        XCTAssertEqual(TrampMetrics.Size.iconStroke, 1.8)
    }

    /// An arc parsed against a known circle: "M2 12 a10 10 0 1 0 20 0 a10 10 0 1 0 -20 0" is a circle of r 10.
    func test_DS022_arcParsing() {
        let p = SVGPathParser.path(from: "M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0")
        let box = p.boundingBoxOfPath
        XCTAssertEqual(box.minX, 2, accuracy: 0.05); XCTAssertEqual(box.maxX, 22, accuracy: 0.05)
        XCTAssertEqual(box.minY, 2, accuracy: 0.05); XCTAssertEqual(box.maxY, 22, accuracy: 0.05)
    }

    func test_DS023_relativeAndShorthandCommands() {
        let p = SVGPathParser.path(from: "M4 2v20l2-1 2 1H2V2z")
        let box = p.boundingBoxOfPath
        XCTAssertEqual(box.minX, 2, accuracy: 0.01); XCTAssertEqual(box.maxX, 8, accuracy: 0.01)
        XCTAssertEqual(box.maxY, 22, accuracy: 0.01)
        XCTAssertEqual(SVGPathParser.tokenize("1.5.5-2"), ["1.5", ".5", "-2"])
    }

    func test_DS024_logoMarkLoads() {
        let doc = SVGDocument.named("tramp-mark")
        XCTAssertNotNil(doc)
        XCTAssertEqual(doc?.viewBox.height ?? 0, 156)
    }

    /// No design-system source draws a system symbol.
    func test_DS025_noSFSymbols() throws {
        let dir = DSTokenTests.repoRoot.appendingPathComponent("ios/Tramp/DesignSystem")
        let files = FileManager.default.enumerator(at: dir, includingPropertiesForKeys: nil)?
            .compactMap { $0 as? URL }.filter { $0.pathExtension == "swift" } ?? []
        XCTAssertGreaterThan(files.count, 10)
        for file in files {
            let text = try String(contentsOf: file, encoding: .utf8)
            XCTAssertFalse(text.contains("systemName:"), "\(file.lastPathComponent) uses an SF Symbol")
        }
    }
}
