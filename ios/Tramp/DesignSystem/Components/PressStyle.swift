import SwiftUI

/// The press acknowledgement every tramp control shares: a slight scale and dim while held.
/// `\.trampShowsPressed` draws the held look at rest, so the gallery can show each part pressed.
struct TrampPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        PressedLook(isPressed: configuration.isPressed) { configuration.label }
    }
}

/// The held look of a control: 0.97 scale, 0.85 opacity, eased over 0.15 s.
struct PressedLook<Content: View>: View {
    let isPressed: Bool
    @ViewBuilder let content: () -> Content
    @Environment(\.trampShowsPressed) private var forced

    var body: some View {
        let held = isPressed || forced
        content()
            .scaleEffect(held ? 0.97 : 1)
            .opacity(held ? 0.85 : 1)
            .animation(.easeOut(duration: 0.15), value: held)
    }
}

private struct TrampShowsPressedKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// Draws every tramp control in its held state (the gallery's "pressed" column). Screens never set it.
    var trampShowsPressed: Bool {
        get { self[TrampShowsPressedKey.self] }
        set { self[TrampShowsPressedKey.self] = newValue }
    }
}
