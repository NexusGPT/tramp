import SwiftUI

/// The whole app: signed out, Sign-in (and Sign-up above it); signed in, the shown tab's stack
/// with the pill floating over every screen of it.
struct ShellRoot: View {
    @Environment(Session.self) private var session
    @Environment(Router.self) private var router
    @State private var moreOpen = false
    /// A screen's own bottom panel is up (`hidesPill`): no pill over it.
    @State private var pillHidden = false

    var body: some View {
        Group {
            if session.isSignedIn { signedIn } else { signedOut }
        }
        #if DEBUG
        .overlay(alignment: .topLeading) { routeProbe }
        #endif
        .onChange(of: session.isSignedIn) { _, signedIn in
            moreOpen = false
            router.sessionChanged(signedIn: signedIn)
        }
    }

    #if DEBUG
    /// Test builds only: the route on top, read by UI tests as `nav.route` (a push opened the right id).
    private var routeProbe: some View {
        let top = session.isSignedIn ? (router.path(router.tab).last ?? router.tab.root) : AppRoute.signIn
        return Text(String(describing: top)).font(.system(size: 1)).opacity(0.02)
            .allowsHitTesting(false)
            .accessibilityIdentifier(ShellID.route)
    }
    #endif

    private var signedOut: some View {
        @Bindable var router = router
        return NavigationStack(path: $router.signedOutPath) {
            SignInScreen()
                .navigationDestination(for: AppRoute.self) { RouteView(route: $0) }
        }
    }

    private var signedIn: some View {
        let tab = router.tab
        let path = Binding(get: { router.path(tab) }, set: { router.setPath(tab, $0) })
        return ZStack(alignment: .bottom) {
            NavigationStack(path: path) {
                RouteView(route: tab.root)
                    .navigationDestination(for: AppRoute.self) { RouteView(route: $0) }
            }
            .id(tab)
            .safeAreaInset(edge: .bottom) { Color.clear.frame(height: 80) }
            .onPreferenceChange(HidesPillKey.self) { hidden in
                pillHidden = hidden
                if hidden { moreOpen = false }
            }
            if moreOpen && !pillHidden {
                MoreMenu(tabs: ShellTab.more(groupShown: session.groupShown), selected: tab,
                         onSelect: { moreOpen = false; router.select($0) },
                         onClose: { moreOpen = false })
                    .transition(.opacity)
            }
            if !pillHidden {
                PillBar(selected: tab, groupShown: session.groupShown,
                        onSelect: { moreOpen = false; router.select($0) },
                        onMore: { withAnimation(.easeOut(duration: 0.18)) { moreOpen.toggle() } })
                    .padding(.bottom, 8)
            }
        }
        .task { await session.loadMe() }
    }
}
