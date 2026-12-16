import XCTest
@testable import Tramp

/// DS-001…DS-019: the tokens equal the web look of the phone, read from the drawing itself
/// (mockups/journeys/phone-web.js: `.phone.wl.light{…}` and `.phone.wl.dark{…}`: the phone
/// follows the web's branding).
final class DSTokenTests: XCTestCase {
    /// The repository root, from this file's path (ios/TrampTests/DesignSystem/…).
    static var repoRoot: URL {
        URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
    }

    /// The brand variables of the drawing and the token that holds each.
    static let brandNames = ["cy": "cy", "cy2": "cy2", "inkc": "ink"]
    static let shadowNames = ["sh1", "shadow", "sh3"]

    /// The declarations of one theme block of the drawing, e.g. `.phone.wl.light{` → ["bg": "hsl(220 17% 94%)"].
    static func declarations(of block: String, in js: String) throws -> [String: String] {
        let start = try XCTUnwrap(js.range(of: block), "\(block) is not in phone-web.js")
        let end = try XCTUnwrap(js[start.upperBound...].firstIndex(of: "}"))
        var out: [String: String] = [:]
        for part in js[start.upperBound..<end].split(separator: ";") {
            let decl = part.trimmingCharacters(in: .whitespacesAndNewlines)
            guard decl.hasPrefix("--"), let colon = decl.firstIndex(of: ":") else { continue }
            out[String(decl[decl.index(decl.startIndex, offsetBy: 2)..<colon])] = String(decl[decl.index(after: colon)...])
        }
        return out
    }

    /// `hsl(220 17% 94%)` or `hsl(220 40% 20% / .08)` → HSL; nil for any other value.
    static func hsl(_ text: String) -> HSL? {
        let t = text.trimmingCharacters(in: .whitespaces)
        guard let re = try? NSRegularExpression(pattern: #"^hsl\(([\d.]+) ([\d.]+)% ([\d.]+)%(?: / ([\d.]+))?\)$"#),
              let m = re.firstMatch(in: t, range: NSRange(t.startIndex..., in: t)) else { return nil }
        func n(_ i: Int) -> Double? { Range(m.range(at: i), in: t).flatMap { Double(t[$0]) } }
        guard let h = n(1), let s = n(2), let l = n(3) else { return nil }
        return HSL(h, s, l, n(4) ?? 1)
    }

    /// `0 1px 2px hsl(…),0 8px 24px hsl(…)` → shadow layers.
    static func layers(_ text: String) -> [TrampShadow.Layer] {
        guard let re = try? NSRegularExpression(pattern: #"0 ([\d.]+)px ([\d.]+)px (hsl\([^)]*\))"#) else { return [] }
        return re.matches(in: text, range: NSRange(text.startIndex..., in: text)).compactMap { m in
            func g(_ i: Int) -> String { Range(m.range(at: i), in: text).map { String(text[$0]) } ?? "" }
            guard let y = Double(g(1)), let blur = Double(g(2)), let color = hsl(g(3)) else { return nil }
            return TrampShadow.Layer(y: CGFloat(y), blur: CGFloat(blur), color)
        }
    }

    /// The drawing; `DS_WEB_LOOK` (TEST_RUNNER_DS_WEB_LOOK) points at a changed copy for the mutation check.
    private func drawing() throws -> String {
        let override = ProcessInfo.processInfo.environment["DS_WEB_LOOK"].map { URL(fileURLWithPath: $0) }
        let url = override ?? Self.repoRoot.appendingPathComponent("mockups/journeys/phone-web.js")
        return try String(contentsOf: url, encoding: .utf8)
    }

    private func themeColours(dark: Bool) throws -> [String: HSL] {
        let decls = try Self.declarations(of: dark ? ".phone.wl.dark{" : ".phone.wl.light{", in: drawing())
        return decls.compactMapValues(Self.hsl).filter { Self.brandNames[$0.key] == nil }
    }

    /// Every colour variable of the light block has a token of the same name and value; none is missing.
    func test_DS001_lightTokensEqualWebLook() throws {
        let light = try themeColours(dark: false)
        XCTAssertGreaterThan(light.count, 25, "the light block was not found in phone-web.js")
        XCTAssertEqual(light["bg"], HSL(220, 17, 94))
        for (name, value) in light {
            XCTAssertEqual(TrampTokens.pair(name)?.light, value, "light --\(name)")
        }
    }

    func test_DS002_darkTokensEqualWebLook() throws {
        let dark = try themeColours(dark: true)
        XCTAssertGreaterThan(dark.count, 25, "the dark block was not found in phone-web.js")
        XCTAssertEqual(dark["bg"], HSL(225, 22, 4))
        for (name, value) in dark {
            XCTAssertEqual(TrampTokens.pair(name)?.dark, value, "dark --\(name)")
        }
    }

    /// The main-action cyans and the ink on them are the same in both blocks and equal the brand tokens.
    func test_DS003_brandEqualsWebLook() throws {
        for block in [".phone.wl.light{", ".phone.wl.dark{"] {
            let decls = try Self.declarations(of: block, in: drawing())
            for (variable, token) in Self.brandNames {
                let drawn = try XCTUnwrap(decls[variable].flatMap(Self.hsl), "\(block) --\(variable)")
                XCTAssertEqual(TrampTokens.brandHSL[token], drawn, "\(block) --\(variable)")
            }
        }
        XCTAssertEqual(TrampTokens.brandHSL["cy"], HSL(188, 93, 70))
    }

    /// The three shadow steps, each layer's offset, blur and colour, in both themes.
    func test_DS004_shadowsEqualWebLook() throws {
        for dark in [false, true] {
            let decls = try Self.declarations(of: dark ? ".phone.wl.dark{" : ".phone.wl.light{", in: drawing())
            for name in Self.shadowNames {
                let drawn = Self.layers(try XCTUnwrap(decls[name], "--\(name)"))
                XCTAssertFalse(drawn.isEmpty, "--\(name) has no layer")
                XCTAssertEqual(TrampShadow.layers(named: name, dark: dark), drawn, "\(dark ? "dark" : "light") --\(name)")
            }
        }
    }

    func test_DS005_fontsRegister() {
        for weight in TrampFont.Weight.allCases {
            XCTAssertTrue(TrampFont.registered.contains(weight.rawValue), "\(weight.rawValue) is not registered")
            XCTAssertNotNil(TrampFont.uiFont(14, weight), "\(weight.rawValue) does not load")
        }
    }

    func test_DS006_euroFormat() {
        XCTAssertEqual(EuroParts(cents: 770_613).full, "€7,706.13")
        XCTAssertEqual(EuroParts(cents: 770_613).cents, ".13")
        XCTAssertEqual(EuroParts(cents: 5).full, "€0.05")
        XCTAssertEqual(EuroParts(cents: 50_000).full, "€500.00")
        XCTAssertEqual(EuroParts(cents: 123_456_789).full, "€1,234,567.89")
        XCTAssertEqual(EuroParts(cents: 100_000).full, "€1,000.00")
    }

    func test_DS007_initials() {
        XCTAssertEqual(Orb.initials(of: "Garage Nordique"), "GN")
        XCTAssertEqual(Orb.initials(of: "Studio Quartz Architecture & Intérieur"), "SQ")
        XCTAssertEqual(Orb.initials(of: "Prolinea"), "PR")
        XCTAssertEqual(Orb.Tone.forName("Cabinet Alpha"), Orb.Tone.forName("Cabinet Alpha"))
    }
}
