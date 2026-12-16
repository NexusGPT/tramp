import Foundation

/// A colour as hue (degrees), saturation and lightness (percent), with an opacity: the notation of the
/// drawings (CSS `hsl()` in mockups/journeys/phone-web.js), so a family of related colours reads as
/// one rule (same hue, lightness and saturation as steps) and the app can be checked against the drawing
/// number for number. Pure Foundation, so the conversion is testable outside the app.
struct HSL: Equatable {
    let h: Double
    let s: Double
    let l: Double
    let a: Double

    init(_ h: Double, _ s: Double, _ l: Double, _ a: Double = 1) {
        self.h = h
        self.s = s
        self.l = l
        self.a = a
    }

    /// sRGB components 0...1, by the CSS Color 4 formula (the one browsers use for `hsl()`).
    var rgb: (r: Double, g: Double, b: Double) {
        let sat = s / 100, light = l / 100
        let amount = sat * min(light, 1 - light)
        func channel(_ n: Double) -> Double {
            let k = (n + h / 30).truncatingRemainder(dividingBy: 12)
            return light - amount * max(-1, min(k - 3, 9 - k, 1))
        }
        return (channel(0), channel(8), channel(4))
    }

    /// `RRGGBB`, or `RRGGBBAA` when the opacity is below 1.
    var hex: String {
        let c = rgb
        func byte(_ v: Double) -> Int { Int((min(max(v, 0), 1) * 255).rounded()) }
        let base = String(format: "%02X%02X%02X", byte(c.r), byte(c.g), byte(c.b))
        return a < 1 ? base + String(format: "%02X", byte(a)) : base
    }

    /// WCAG 2 relative luminance of the opaque colour.
    var luminance: Double {
        func lin(_ v: Double) -> Double { v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
        let c = rgb
        return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
    }

    /// WCAG 2 contrast ratio between two opaque colours (1...21).
    func contrast(with other: HSL) -> Double {
        let a = luminance, b = other.luminance
        return (max(a, b) + 0.05) / (min(a, b) + 0.05)
    }
}
