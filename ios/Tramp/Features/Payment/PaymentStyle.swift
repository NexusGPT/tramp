import SwiftUI

/// The camera card's own values, read from the approved drawing (mockups/tramp-12-screens.html #zs2,
/// lines 331-345 and 471-475). They sit on a photo, so they are the same in both themes. Candidates for
/// the design system once a second camera screen needs them (reported, not added there by this lane).
enum PaymentStyle {
    static let cardHeight: CGFloat = 470
    static let photoGround = Color(trampHex: "2B2D30")
    static let onGlass = Color.white
    static let onGlassMuted = Color.white.opacity(0.78)
    static let onGlassLate = Color(trampHex: "FF8A8A")
    static let onGlassWait = Color(trampHex: "FFC247")
    static let onGlassOk = Color(trampHex: "5BEA8E")
    static let foundDot = Color(trampHex: "4ADE80")
    static let glassTint = Color(trampHex: "0A0C10").opacity(0.55)
    static let sideButton = Color.white.opacity(0.16)
    static let chaseFill = LinearGradient(colors: [Color(trampHex: "FFC247"), Color(trampHex: "FF6B6B")],
                                          startPoint: .leading, endPoint: .trailing)
    /// The empty day segments: the track in light, the drawn #262C35 (`seg`) in dark.
    static let chaseEmpty = Color.trampDynamic(light: TrampTokens.hex("track", dark: false) ?? "E9EBEF",
                                               dark: TrampTokens.hex("seg", dark: true) ?? "262C35")

    static func tone(_ t: PaymentWording.Tone) -> Color {
        switch t {
        case .late: return onGlassLate
        case .waiting: return onGlassWait
        case .ok: return onGlassOk
        case .neutral: return onGlassMuted
        }
    }
}

/// The dark frosted bar laid over the photo (mockup `.gbar`): blurred material, a graphite tint and a
/// thin light edge on top only (a frosted glass, no outline around the box).
struct GlassBar<Content: View>: View {
    var cornerRadius: CGFloat = 22
    @ViewBuilder let content: () -> Content

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        content()
            .padding(.vertical, 10)
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity)
            .background(shape.fill(PaymentStyle.glassTint))
            .background(shape.fill(.ultraThinMaterial).environment(\.colorScheme, .dark))
            .overlay(shape.strokeBorder(LinearGradient(colors: [.white.opacity(0.24), .clear],
                                                       startPoint: .top, endPoint: .center), lineWidth: 1))
            .clipShape(shape)
    }
}
