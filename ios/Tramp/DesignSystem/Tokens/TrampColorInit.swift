import SwiftUI
import UIKit

/// Building colours from the token values: from hue / saturation / lightness (the tokens) and from hex
/// (the older callers), and a colour that follows the light or dark appearance by itself.
extension UIColor {
    /// `RRGGBB` or `RRGGBBAA`.
    convenience init(trampHex hex: String) {
        var value: UInt64 = 0
        Scanner(string: hex).scanHexInt64(&value)
        let hasAlpha = hex.count == 8
        let r = CGFloat((value >> (hasAlpha ? 24 : 16)) & 0xFF) / 255
        let g = CGFloat((value >> (hasAlpha ? 16 : 8)) & 0xFF) / 255
        let b = CGFloat((value >> (hasAlpha ? 8 : 0)) & 0xFF) / 255
        let a = hasAlpha ? CGFloat(value & 0xFF) / 255 : 1
        self.init(red: r, green: g, blue: b, alpha: a)
    }

    /// A colour from hue, saturation and lightness, converted the way the browser draws the drawing.
    convenience init(hsl: HSL) {
        let c = hsl.rgb
        self.init(red: CGFloat(c.r), green: CGFloat(c.g), blue: CGFloat(c.b), alpha: CGFloat(hsl.a))
    }
}

extension Color {
    init(trampHex hex: String) { self.init(uiColor: UIColor(trampHex: hex)) }

    init(hsl: HSL) { self.init(uiColor: UIColor(hsl: hsl)) }

    /// A colour that follows the light or dark appearance of the view showing it.
    static func trampDynamic(light: String, dark: String) -> Color {
        Color(uiColor: UIColor { traits in
            UIColor(trampHex: traits.userInterfaceStyle == .dark ? dark : light)
        })
    }

    /// A colour that follows the light or dark appearance of the view showing it.
    static func trampDynamic(light: HSL, dark: HSL) -> Color {
        Color(uiColor: UIColor { traits in
            UIColor(hsl: traits.userInterfaceStyle == .dark ? dark : light)
        })
    }
}
