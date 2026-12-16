import SwiftUI

/// A screen that raises its own panel from the bottom asks the shell to take the floating pill away while
/// the panel is up: the pill is drawn over every screen, so it would cover the panel's buttons and take
/// their taps (Rules and people's chase panel: Save sat under the pill, and a tap on Save opened Matched).
struct HidesPillKey: PreferenceKey {
    static let defaultValue = false
    static func reduce(value: inout Bool, nextValue: () -> Bool) { value = value || nextValue() }
}

extension View {
    /// While `hidden` is true the shell draws no pill (and no More menu) over this screen.
    func hidesPill(_ hidden: Bool) -> some View { preference(key: HidesPillKey.self, value: hidden) }
}
