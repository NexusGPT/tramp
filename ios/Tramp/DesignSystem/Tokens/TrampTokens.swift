import Foundation

/// tramp colour tokens: the web look laid over the phone (the phone
/// follows the web's branding). Every value is copied from the drawing mockups/journeys/phone-web.js, the
/// `.phone.wl.light` and `.phone.wl.dark` blocks (lines 6-17), under the same name as its CSS variable,
/// written as hue / saturation / lightness like the drawing. `Check/tokens-check.mjs` compares them value
/// for value. Every view reads `TrampColor`, never a raw value.
///
/// The families, read as rules:
/// - greys: hue 220 in light (225 for the two inks), 216-218 in dark; lightness carries the step.
/// - red (late): hue 4 in light, 0 in dark; text step L44, ground step L96 (light) / L71 and L14 (dark).
/// - amber (waiting): hue 32-42; text L28 and L20 on its ground L92 (light), L64 and L78 on L12 (dark).
/// - green (paid, equal): hue 150-152; text L26 on ground L92 (light), L60 on L12 (dark).
/// - cyan: the main action only, the same in both themes (brand).
/// - data ramp s1-s5: one hue for charts, darkest first in light, lightest first in dark.
enum TrampTokens {
    /// Token name → (light, dark). Each name is a variable of phone-web.js.
    static let table: [String: (light: HSL, dark: HSL)] = [
        // grounds and cards
        "bg": (HSL(220, 17, 94), HSL(225, 22, 4)),
        "card": (HSL(0, 0, 100), HSL(218, 17, 9)),
        "card2": (HSL(220, 24, 97), HSL(216, 17, 11)),
        "pill": (HSL(0, 0, 100), HSL(218, 17, 9)),
        "hero": (HSL(0, 0, 100), HSL(218, 17, 9)),
        "chip": (HSL(220, 17, 93), HSL(217, 17, 15)),
        "track": (HSL(220, 17, 93), HSL(225, 22, 6)),
        "seg": (HSL(220, 17, 93), HSL(225, 22, 6)),
        "photomu": (HSL(217, 12, 74), HSL(217, 12, 74)),   // grey text on the camera card, which stays dark in both themes
        "li": (HSL(220, 16, 90), HSL(217, 17, 15)),
        "li2": (HSL(220, 12, 80), HSL(217, 14, 24)),
        // text
        "tx": (HSL(225, 20, 5), HSL(216, 33, 97)),
        "mu": (HSL(220, 10, 38), HSL(217, 10, 64)),
        "heromu": (HSL(220, 10, 38), HSL(217, 10, 64)),
        "fa": (HSL(220, 9, 54), HSL(217, 9, 46)),
        // selection (a chosen chip or tag): ink on light, light on dark
        "sel": (HSL(220, 22, 7), HSL(216, 33, 97)),
        "seltx": (HSL(0, 0, 100), HSL(225, 20, 4)),
        // states: red only for late
        "late": (HSL(4, 74, 44), HSL(0, 100, 71)),
        "latebg": (HSL(4, 80, 96), HSL(0, 45, 14)),
        "wait": (HSL(35, 100, 28), HSL(40, 100, 64)),
        "waitbg": (HSL(42, 100, 92), HSL(38, 60, 12)),
        "waittx": (HSL(32, 100, 20), HSL(40, 100, 78)),
        "ok": (HSL(152, 62, 26), HSL(150, 55, 60)),
        "okbg": (HSL(150, 60, 92), HSL(150, 40, 12)),
        // the one-hue data ramp of charts
        "s1": (HSL(222, 26, 15), HSL(216, 32, 93)),
        "s2": (HSL(221, 17, 33), HSL(217, 17, 73)),
        "s3": (HSL(220, 13, 54), HSL(217, 12, 55)),
        "s4": (HSL(220, 15, 71), HSL(217, 13, 38)),
        "s5": (HSL(220, 18, 85), HSL(217, 16, 25)),
    ]

    /// Names the screens already use whose role the web look gives to another variable. Each line names
    /// the rule of phone-web.js that sets it.
    static let alias: [String: String] = [
        "nav": "card", // .wl .nav{background:var(--card)}: the menu is a white pill
        "navon": "chip", // .wl .nav .on{background:var(--chip)}: the open page on a grey pill
        "navontx": "tx", // .wl .nav .on{color:var(--tx)}
        "navoff": "mu", // .wl .nav>div{color:var(--mu)}
        "glass": "card", // .wl .night,.wl .card…{background:var(--card);backdrop-filter:none}: no glass
        "cyText": "sel", // cyan is for the main action only; former cyan text becomes the selection ink
    ]

    /// The same in both themes. `cy`, `cy2` and `ink` are the drawing's --cy, --cy2 and --inkc;
    /// `waitDot` is its amber dot (hsl(40 100% 50%), written four times in phone-web.js).
    /// `paper…` and `stampEdge` are the document drawn on a card.
    /// `or`, `vi`, `coral` and `rd` are the OLD look's accents: the web look draws no coloured tile and no
    /// blob, so no new screen uses them; they stay only until the phone repair wave removes their last uses.
    static let brandHSL: [String: HSL] = [
        "cy": HSL(188, 93, 70),
        "cy2": HSL(190, 96, 46),
        "ink": HSL(225, 20, 4),
        "waitDot": HSL(40, 100, 50),
        "or": HSL(23.8, 100, 62),
        "vi": HSL(246.9, 100, 74.3),
        "coral": HSL(12.9, 100, 70.8),
        "rd": HSL(354, 100, 68),
        // the document paper: white with ink and grey marks in both themes (.wl .inv .sh, lines 92-94),
        // and the amber edge of its "New bank account" stamp (.wl .inv .stamp, line 75)
        "paper": HSL(0, 0, 100),
        "paperInk": HSL(225, 20, 8),
        "paperBar": HSL(220, 15, 71),
        "paperLine": HSL(220, 14, 88),
        "stampEdge": HSL(40, 100, 48),
    ]

    /// The brand colours as `RRGGBB`, for the gallery and the older callers.
    static let brand: [String: String] = brandHSL.mapValues(\.hex)

    /// The light and dark pair of a token, following an alias when the name has one.
    static func pair(_ name: String) -> (light: HSL, dark: HSL)? {
        table[name] ?? alias[name].flatMap { table[$0] }
    }

    /// `RRGGBB` of a token in one theme, for the gallery and the older callers.
    static func hex(_ name: String, dark: Bool) -> String? {
        guard let pair = pair(name) else { return nil }
        return (dark ? pair.dark : pair.light).hex
    }
}
