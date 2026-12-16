import Foundation
import Observation

/// Where the app is. One navigation stack per tab; the pill switches tabs. Screens read it from the
/// environment (`@Environment(Router.self) private var router`) and move with `open`, `back`, `select`.
@MainActor @Observable
final class Router {
    var tab: ShellTab = .toDo
    /// The screens pushed above each tab's root.
    var paths: [ShellTab: [AppRoute]] = [:]
    /// The screens pushed above Sign-in while signed out (Sign-up).
    var signedOutPath: [AppRoute] = []
    /// A route that arrived signed out (a push tapped on the lock screen); opened after sign-in.
    private(set) var pending: AppRoute?

    func path(_ tab: ShellTab) -> [AppRoute] { paths[tab] ?? [] }
    func setPath(_ tab: ShellTab, _ path: [AppRoute]) { paths[tab] = path }

    /// Shows the tab; tapping the tab already shown goes back to its root (the pill's To do in J1).
    func select(_ next: ShellTab) {
        if next == tab { paths[next] = [] } else { tab = next }
    }

    /// Opens a route from a screen: a tab's own root switches to that tab; anything else is pushed
    /// on the current tab's stack. Signed out, only Sign-in and Sign-up can open.
    func open(_ route: AppRoute, signedIn: Bool = true) {
        guard signedIn else {
            if route == .signUp { signedOutPath = [.signUp] }
            else if route == .signIn { signedOutPath = [] }
            else { pending = route }
            return
        }
        if let rootTab = ShellTab.allCases.first(where: { $0.root == route }) {
            tab = rootTab
            paths[rootTab] = []
            return
        }
        paths[tab, default: []].append(route)
    }

    /// Opens a route that came from outside the app (a notification): its home tab, then the route.
    func openFromOutside(_ route: AppRoute, signedIn: Bool) {
        guard signedIn else { pending = route; return }
        guard let home = ShellTab.home(of: route) else { return }
        tab = home
        paths[home] = home.root == route ? [] : [route]
    }

    func back() {
        guard var p = paths[tab], !p.isEmpty else { return }
        p.removeLast()
        paths[tab] = p
    }

    /// Called when the session changes: signed in opens what was waiting; signed out forgets every stack.
    func sessionChanged(signedIn: Bool) {
        if signedIn {
            signedOutPath = []
            if let route = pending {
                pending = nil
                openFromOutside(route, signedIn: true)
            }
        } else {
            paths = [:]
            tab = .toDo
            signedOutPath = []
        }
    }
}
