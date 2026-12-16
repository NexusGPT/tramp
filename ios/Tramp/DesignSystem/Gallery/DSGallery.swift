import SwiftUI

/// Every tramp part on one page, in the demo record's words (Centre Aurore, 17 Nov 2026).
/// Screens never show it; the design-system tests photograph it in light and dark.
struct DSGallery: View {
    var body: some View {
        ScrollView { DSGalleryContent() }
            .background(TrampColor.background.ignoresSafeArea())
    }
}

/// The gallery without its scroll view, so a test can render its full height. A test renders it in two
/// pages: one layer taller than the GPU limit (8,192 pixels at 3x) draws black.
struct DSGalleryContent: View {
    enum Page { case all, parts, foundations }
    var page: Page = .all
    @State private var tab = PillNav.Item.drawn[0].id
    @State private var chip = "All"

    var body: some View {
        VStack(alignment: .leading, spacing: TrampMetrics.Space.xl) {
            if page != .foundations { parts }
            if page != .parts { foundations }
        }
        .padding(.horizontal, TrampMetrics.screenMargin)
        .padding(.vertical, TrampMetrics.Space.xl)
        .background(TrampScreenBackground())
    }

    @ViewBuilder private var parts: some View {
        GalleryHeader()
        GalleryBlock("Hero amount") { GalleryHero() }
        GalleryBlock("Card rows") { GalleryRows() }
        GalleryBlock("Top bar and sections") { GalleryBars() }
        GalleryBlock("Chips") { GalleryChips(selection: $chip) }
        GalleryBlock("States") { GalleryTags() }
        GalleryBlock("Buttons") { GalleryButtons() }
        GalleryBlock("Pressed") { GalleryPressed() }
        GalleryBlock("Detail check rows") { GalleryChecks() }
        GalleryBlock("Approval steps") { GalleryApproval() }
        GalleryBlock("Month rings") { GalleryRings() }
        GalleryBlock("Initials") { GalleryOrbs() }
        GalleryBlock("Pill navigation") {
            PillNav(items: PillNav.Item.drawn, selection: $tab).frame(maxWidth: .infinity)
        }
    }

    @ViewBuilder private var foundations: some View {
        GalleryBlock("Icons · lucide 1.8") { GalleryIcons() }
        GalleryBlock("Type") { GalleryType() }
        GalleryBlock("Colours") { GallerySwatches() }
    }
}

/// A titled group of the gallery.
struct GalleryBlock<Content: View>: View {
    let title: String
    let content: Content

    init(_ title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: TrampMetrics.Space.m) {
            Text(title.uppercased()).font(TrampType.label).tracking(TrampType.labelTracking)
                .foregroundColor(TrampColor.muted)
            content
        }
    }
}

#Preview("Light") { DSGallery().preferredColorScheme(.light) }
#Preview("Dark") { DSGallery().preferredColorScheme(.dark) }
