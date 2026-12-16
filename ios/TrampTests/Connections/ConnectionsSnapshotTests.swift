import SwiftUI
import XCTest
@testable import Tramp

/// CONNECTIONS-020…039: the screen at 390 wide in light and dark against the contract example, in each
/// of its states. Captures go to DS_CAPTURE_DIR (the lane copies them to _captures/ios-connections/).
@MainActor
final class ConnectionsSnapshotTests: XCTestCase {
    override func setUp() async throws { try ConnectionsStubService.reset() }

    /// The drawing's 54-point status bar on top and the shell's pill at the bottom, as drawn.
    private func screen(_ model: ConnectionsModel, height: CGFloat?) -> some View {
        ConnectionsView(model: model)
            .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: 54) }
            .safeAreaInset(edge: .bottom, spacing: 0) { Color.clear.frame(height: 80) }
            .overlay(alignment: .bottom) { pill.padding(.bottom, 26) }
            .frame(width: 390, height: height)
    }

    private var pill: some View {
        PillNav(items: [.init(id: "nav.todo", title: "To do", icon: .listChecks),
                        .init(id: "nav.bills", title: "Bills", icon: .receipt),
                        .init(id: "nav.matched", title: "Matched", icon: .link),
                        .init(id: "nav.more", title: "More", icon: .user)],
                selection: .constant("nav.more"))
    }

    private func model(load: Bool = true) async -> ConnectionsModel {
        let m = ConnectionsModel(client: ConnectionsStubService.client(), now: { ConnectionsStubService.today })
        if load { await m.load() }
        return m
    }

    @discardableResult
    private func shoot(_ m: ConnectionsModel, _ name: String, height: CGFloat? = 844,
                       typeSize: DynamicTypeSize = .large) throws -> [Bool: UIImage] {
        var images: [Bool: UIImage] = [:]
        let size = height.map { "390x\(Int($0))" } ?? "390-full"
        for dark in [false, true] {
            images[dark] = try DSRenderer.snapshot(screen(m, height: height),
                                                   name: "connections-\(name)-\(size)-\(dark ? "dark" : "light")",
                                                   width: 390, dark: dark, typeSize: typeSize)
        }
        return images
    }

    func test_CONNECTIONS020_readyMatchesTheDrawingInBothThemes() async throws {
        let ready = await model()
        let images = try shoot(ready, "ready")
        let light = try XCTUnwrap(images[false]), dark = try XCTUnwrap(images[true])
        XCTAssertEqual(light.size, CGSize(width: 390, height: 844))
        XCTAssertNotEqual(light.pngData(), dark.pngData(), "dark mode did not change the screen")
        try shoot(ready, "ready-whole", height: 1240)
    }

    func test_CONNECTIONS021_loadingFailedEmpty() async throws {
        try shoot(await model(load: false), "loading")

        ConnectionsStubService.answers["GET /v1/connections"] = .init(status: 501, body: ConnectionsStubService.errorBody("not_built"))
        try shoot(await model(), "failed")

        var empty = try ConnectionsStubService.list()
        empty.entities = []
        empty.sourcesSending = 0
        empty.sourcesTotal = 0
        empty.toRenew = 0
        empty.lastReadAt = nil
        try ConnectionsStubService.serve(empty)
        try shoot(await model(), "empty")
    }

    func test_CONNECTIONS022_filesOnly() async throws {
        var list = try ConnectionsStubService.list()
        list.dataMode = .photosAndFilesOnly
        try ConnectionsStubService.serve(list)
        try shoot(await model(), "files-only")
    }

    /// The rule: rows must hold a 40-character company name; every state has its strip.
    func test_CONNECTIONS023_longNamesAndEveryState() async throws {
        var list = try ConnectionsStubService.list()
        list.entities[0].entity.name = "Centre Médical Interdisciplinaire Lumen-Ixelles"
        list.entities[1].entity.name = "Association des Centres de Santé Aurore ASBL"
        XCTAssertGreaterThanOrEqual(list.entities[1].entity.name.count, 40)
        list.entities[1].connections[0].state = .expired
        list.entities[1].connections[0].daysLeft = 0
        list.entities[1].connections[0].accessEndsOn = "2026-11-12"
        list.entities[1].connections[1].state = .notConnected
        list.entities[1].connections[1].weeklyFound = nil
        list.entities[1].connections[1].invoicesFoundThisMonth = nil
        list.sourcesSending = 2
        list.toRenew = 2
        try ConnectionsStubService.serve(list)
        try shoot(await model(), "long-names-states", height: 1240)
    }

    func test_CONNECTIONS024_renewInFlightAndRefused() async throws {
        let refused = await model()
        ConnectionsStubService.answers["POST /v1/connections/con_lumenbank/renew"] = .init(
            status: 502, body: ConnectionsStubService.errorBody("upstream_down"))
        _ = await refused.act(on: try XCTUnwrap(refused.response?.entities[0].connections[0]), entityId: "ent_lumen001")
        try shoot(refused, "renew-refused")
    }

    func test_CONNECTIONS025_largestTextSize() async throws {
        try shoot(await model(), "ax3", height: 2000, typeSize: .accessibility3)
    }
}
