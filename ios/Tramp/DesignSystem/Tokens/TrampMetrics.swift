import CoreGraphics

/// Spacing, radii and sizes of the phone in the web look (mockups/journeys/phone-web.js over the approved
/// layouts of phone-look.js), in points. Check/tokens-check.mjs compares the web-look values to the drawing.
enum TrampMetrics {
    /// Side margin of a screen (.screen padding 0 22px).
    static let screenMargin: CGFloat = 22
    /// The smallest tap target, on every control.
    static let minTap: CGFloat = 44

    enum Radius {
        /// One card, one radius (phone-web.js line 22: every card, row and hero at 20).
        static let card: CGFloat = 20
        static let row: CGFloat = 20
        static let hero: CGFloat = 20
        /// Buttons are capsules: half of their 48-point height (.wl .btn{border-radius:999px}).
        static let button: CGFloat = 24
        static let tag: CGFloat = 12       // .tag (height 24)
        /// Chips are capsules at the 44-point tap floor (the rules walk of 15 Dec; hand-phone-1.js line 177).
        static let chip: CGFloat = 22
        /// The grey well a document sits in (.wl .dcard .inv{border-radius:14px}).
        static let well: CGFloat = 14
        /// The document paper in its well (.wl .inv .sh{border-radius:8px}).
        static let paper: CGFloat = 8
    }

    enum Space {
        /// Hairline gaps: between menu items and between bar segments (.wl .nav{gap:2px}).
        static let xxs: CGFloat = 2
        static let xs: CGFloat = 4
        static let s: CGFloat = 8
        static let m: CGFloat = 12
        static let l: CGFloat = 16
        static let xl: CGFloat = 22
        static let section: CGFloat = 28   // .sec margin-top
    }

    enum Size {
        static let orb: CGFloat = 44
        static let orbSmall: CGFloat = 36
        static let orbStep: CGFloat = 34
        static let orbMini: CGFloat = 24
        /// A button (.wl .btn{height:48px}); the main action is the same height, in cyan.
        static let button: CGFloat = 48
        /// A quick action pill on To do (.wl .act .p{height:52px}).
        static let actionPill: CGFloat = 52
        static let roundButton: CGFloat = 44
        /// A chip at the tap floor.
        static let chip: CGFloat = 44
        static let tag: CGFloat = 24
        /// The menu: a white pill 64 high with 6 of padding, items 78 by 52 with an 18-point icon.
        static let navHeight: CGFloat = 64
        static let navPadding: CGFloat = 6
        static let navItem: CGFloat = 52
        static let navItemWidth: CGFloat = 78
        static let navIcon: CGFloat = 18
        static let icon: CGFloat = 20
        static let iconSmall: CGFloat = 16
        static let iconStroke: CGFloat = 1.8
        /// The dot before a state word (6 by 6).
        static let stateDot: CGFloat = 6
        /// A progress or plan bar (6 high, capsule ends).
        static let bar: CGFloat = 6
        /// The document well and the upright paper in it.
        static let well: CGFloat = 250
        static let paperWidth: CGFloat = 200
        static let paperHeight: CGFloat = 222
    }
}
