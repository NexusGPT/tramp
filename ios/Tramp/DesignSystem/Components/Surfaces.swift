import SwiftUI

/// The faint glow at the top of a page in the web look (`--aur` drawn by `.wl .screen::before`,
/// phone-web.js line 20): three soft spots (cyan, violet, pink) over the top 320 points at opacity 0.45,
/// each an ellipse fading out at 70% of its size. Values from `TrampGlow` (the tokens).
struct TopGlow: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let colors = scheme == .dark ? TrampGlow.dark : TrampGlow.light
        GeometryReader { geo in
            ZStack(alignment: .topLeading) {
                ForEach(Array(zip(TrampGlow.spots.indices, colors)), id: \.0) { index, hsl in
                    spot(TrampGlow.spots[index], color: Color(hsl: hsl), width: geo.size.width)
                }
            }
            .frame(width: geo.size.width, height: TrampGlow.height, alignment: .topLeading)
            .clipped()
        }
        .frame(height: TrampGlow.height)
        .opacity(TrampGlow.opacity)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func spot(_ s: (width: CGFloat, height: CGFloat, x: Double, y: Double), color: Color,
                      width: CGFloat) -> some View {
        RadialGradient(stops: [.init(color: color, location: 0),
                               .init(color: color.opacity(0), location: TrampGlow.fadeStop)],
                       center: .center, startRadius: 0, endRadius: s.width)
            .frame(width: s.width * 2, height: s.width * 2)
            .scaleEffect(x: 1, y: s.height / s.width)
            .position(x: width * s.x, y: TrampGlow.height * s.y)
    }
}

/// The old name of the page light; the web look draws the faint top glow in its place.
typealias BlobBackground = TopGlow

/// A screen's ground: the cool grey page with the faint glow at its top (both themes).
struct TrampScreenBackground: View {
    var body: some View {
        ZStack(alignment: .top) {
            TrampColor.background
            TopGlow()
        }
        .ignoresSafeArea()
    }
}

/// The one card of the web look (`.wl .card` and its siblings, phone-web.js line 22): the card colour,
/// one shadow, one radius (20), no border, no glass. The name stays from the frosted look it replaces;
/// `cornerRadius` is accepted for the screens that still pass one, and the card draws at the one radius,
/// as the drawing's `border-radius:20px!important` does.
struct GlassCard<Content: View>: View {
    var cornerRadius: CGFloat = TrampMetrics.Radius.card
    var padding: CGFloat = TrampMetrics.Space.l
    @ViewBuilder let content: () -> Content

    var body: some View {
        content()
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .modifier(WebCard())
    }
}

/// The same card with the drawn inner padding of a `.card` (18).
struct TrampCard<Content: View>: View {
    var cornerRadius: CGFloat = TrampMetrics.Radius.card
    var padding: CGFloat = 18
    @ViewBuilder let content: () -> Content

    var body: some View {
        content()
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .modifier(WebCard())
    }
}

/// The card ground: card colour, radius 20, the card shadow.
struct WebCard: ViewModifier {
    func body(content: Content) -> some View {
        content
            .background(RoundedRectangle(cornerRadius: TrampMetrics.Radius.card, style: .continuous)
                .fill(TrampColor.card))
            .trampCardShadow()
    }
}
