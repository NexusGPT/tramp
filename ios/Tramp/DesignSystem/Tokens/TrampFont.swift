import CoreText
import SwiftUI

/// Outfit (SIL Open Font License, Resources/Fonts/Outfit-OFL.txt), the geometric face of the approved
/// screens. The fonts register themselves on first use, so no app file or Info.plist entry is needed.
enum TrampFont {
    enum Weight: String, CaseIterable {
        case regular = "Outfit-Regular"
        case medium = "Outfit-Medium"
        case semibold = "Outfit-SemiBold"
    }

    /// Registers the bundled faces once; returns the PostScript names that are available afterwards.
    static let registered: Set<String> = {
        var names = Set<String>()
        for weight in Weight.allCases {
            guard let url = Bundle.main.url(forResource: weight.rawValue, withExtension: "ttf") else { continue }
            CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
            let descriptors = CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as? [CTFontDescriptor] ?? []
            for descriptor in descriptors {
                if let name = CTFontDescriptorCopyAttribute(descriptor, kCTFontNameAttribute) as? String {
                    names.insert(name)
                }
            }
        }
        return names
    }()

    /// A Dynamic Type font: `size` at the default text size, scaled with `style`.
    static func font(_ size: CGFloat, _ weight: Weight, relativeTo style: Font.TextStyle) -> Font {
        _ = registered
        return .custom(weight.rawValue, size: size, relativeTo: style)
    }

    /// A UIFont at a fixed size, for measuring in tests.
    static func uiFont(_ size: CGFloat, _ weight: Weight) -> UIFont? {
        _ = registered
        return UIFont(name: weight.rawValue, size: size)
    }
}

/// The type scale. Small and light with air (a small font
/// everywhere, with room around it); sizes are the drawn ones, in points. The web look (phone-web.js lines 30-35
/// and 86) sets the hero amount, its cents, the big percentage, the labels, the section headings and the
/// menu labels; every other size is the approved phone layout's.
enum TrampType {
    /// The big amount of a hero (To do "€7,706.13"): 32/600, tracked -0.02 em (.wl .big).
    static let heroAmount = TrampFont.font(32, .semibold, relativeTo: .largeTitle)
    static let heroTracking: CGFloat = -0.64
    /// The cents of a hero amount: 19/500 in the muted grey (.wl .big .c).
    static let heroCents = TrampFont.font(19, .medium, relativeTo: .title2)
    /// A big percentage or amount on a detail screen (Matched "94%"): 36/600, tracked -0.02 em.
    static let display = TrampFont.font(36, .semibold, relativeTo: .largeTitle)
    static let displayTracking: CGFloat = -0.72
    /// A screen title ("Matched", "Bills"): 18/600.
    static let screenTitle = TrampFont.font(18, .semibold, relativeTo: .title3)
    /// A section heading ("Needs you", "Up next"): 15/500, no tracking (.wl .sec h2).
    static let section = TrampFont.font(15, .medium, relativeTo: .headline)
    /// A centred bar title ("Approve a bill"): 15/500.
    static let barTitle = TrampFont.font(15, .medium, relativeTo: .headline)
    /// A row title or button label: 14/500.
    static let rowTitle = TrampFont.font(14, .medium, relativeTo: .body)
    /// An amount in a row: 14/600.
    static let rowAmount = TrampFont.font(14, .semibold, relativeTo: .body)
    /// Body text: 13.5/400.
    static let body = TrampFont.font(13.5, .regular, relativeTo: .body)
    /// Secondary text under a title: 12/400.
    static let detail = TrampFont.font(12, .regular, relativeTo: .subheadline)
    /// The detail line of a list row ("Add a document · Paid 17 Oct"): 11.5/400.
    static let rowDetail = TrampFont.font(11.5, .regular, relativeTo: .caption)
    /// Small labels and chips: 12.5/500.
    static let chip = TrampFont.font(12.5, .medium, relativeTo: .subheadline)
    /// Captions, tags and states: 11.5/500.
    static let caption = TrampFont.font(11.5, .medium, relativeTo: .caption)
    /// Upper-case labels ("WAITING ON YOU"): 12/500, tracked 0.06 em (.wl .lab).
    static let label = TrampFont.font(12, .medium, relativeTo: .caption2)
    static let labelTracking: CGFloat = 0.72
    /// The word under each menu icon: 11/500 (.wl .nav>div).
    static let navLabel = TrampFont.font(11, .medium, relativeTo: .caption2)
    /// Initials in a circle: 13/600.
    static let initials = TrampFont.font(13, .semibold, relativeTo: .footnote)
}
