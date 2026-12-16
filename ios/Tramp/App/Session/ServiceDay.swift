import Foundation

/// The service's own "today" (YYYY-MM-DD, Europe/Brussels), as To do last read it (`GetTodoResponse.today`).
/// Screens that count days or say "today" use it, so their words follow the service's clock and never the
/// phone's (the demo copy runs on 17 Nov 2026 while the phone says another day). Nil until To do has loaded;
/// a screen then falls back to the phone's day. Set only by To do; read anywhere, without a request of its own.
@MainActor
enum ServiceDay {
    private(set) static var today: String?

    static func update(_ day: String) { today = day }
}
