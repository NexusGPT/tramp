import UIKit
import XCTest
@testable import Tramp

/// CONNECTIONS-001…019: the words and the controls of Connections against the contract example.
@MainActor
final class ConnectionsModelTests: XCTestCase {
    override func setUp() async throws { try ConnectionsStubService.reset() }

    private func loaded() async -> ConnectionsModel {
        let m = ConnectionsModel(client: ConnectionsStubService.client(), now: { ConnectionsStubService.today })
        await m.load()
        return m
    }

    func test_CONNECTIONS001_summaryReadsAsDrawn() async throws {
        let m = await loaded()
        let list = try XCTUnwrap(m.response)
        XCTAssertEqual(ConnectionsText.summary(list.sourcesSending, of: list.sourcesTotal), "4 of 4 sources send data")
        XCTAssertEqual(ConnectionsText.lastRead(list.lastReadAt, now: m.now()), "Last read today, 09:12")
        XCTAssertEqual(ConnectionsText.toRenew(list.toRenew), "1 to renew")
        XCTAssertEqual(ConnectionsText.lastRead("2026-11-15T18:05:00+01:00", now: m.now()), "Last read 15 Nov, 18:05")
        XCTAssertEqual(ConnectionsText.lastRead(nil, now: m.now()), "Not read yet")
    }

    func test_CONNECTIONS002_belfiusEndsSoonFiveDaysOfNinety() async throws {
        let loadedModel = await loaded()
        let belfius = try XCTUnwrap(loadedModel.response?.entities[0].connections[0])
        XCTAssertEqual(ConnectionsText.sourceTitle(belfius), "Belfius")
        XCTAssertEqual(ConnectionsText.sourceDetail(belfius), "Bank account BE68 •••• 5530")
        XCTAssertEqual(ConnectionsText.stateWord(belfius.state), "Ends soon")
        XCTAssertEqual(ConnectionsText.days(belfius.daysLeft ?? 0), "5 days")
        XCTAssertEqual(belfius.daysTotal, 90)
        // DIGEST trap 10: the contract's end date (22 Nov), not the drawing's "6 Dec".
        XCTAssertEqual(ConnectionsText.actionLine(belfius), "Renew before 22 Nov or bank movements stop")
        XCTAssertEqual(ConnectionsModel.action(for: belfius), "Renew")
        XCTAssertEqual(AccessMeter.filled(daysLeft: 5, daysTotal: 90), 1)
        XCTAssertEqual(AccessMeter.filled(daysLeft: 87, daysTotal: 90), 17)
        XCTAssertEqual(AccessMeter.filled(daysLeft: 0, daysTotal: 90), 0)
        XCTAssertEqual(AccessMeter.filled(daysLeft: 1, daysTotal: 90), 1, "a last day still shows one tick")
    }

    func test_CONNECTIONS003_mailboxesReadSenderAndSubjectOnly() async throws {
        let loadedModel = await loaded()
        let list = try XCTUnwrap(loadedModel.response)
        let gmail = list.entities[0].connections[1], outlook = list.entities[1].connections[1]
        XCTAssertEqual(ConnectionsText.sourceTitle(gmail), "Gmail · lumen@")
        XCTAssertEqual(ConnectionsText.sourceTitle(outlook), "Outlook · aurore@")
        XCTAssertEqual(ConnectionsText.sourceDetail(gmail), "Reads sender and subject only")
        XCTAssertEqual(ConnectionsText.invoicesFound(18), "18 invoices found this month")
        XCTAssertEqual(ConnectionsText.invoicesFound(1), "1 invoice found this month")
        XCTAssertNil(ConnectionsModel.action(for: gmail), "a live mailbox offers no button")
        XCTAssertEqual(WeekBars.height(6, max: 6), WeekBars.tallest)
        XCTAssertEqual(WeekBars.height(0, max: 0), 4)
    }

    /// Acceptance: Renew starts the renew flow, sends one request, opens the consent page, reads again.
    func test_CONNECTIONS004_renewCallsTheServiceOnceAndOpensConsent() async throws {
        let m = await loaded()
        let belfius = try XCTUnwrap(m.response?.entities[0].connections[0])
        async let first = m.act(on: belfius, entityId: "ent_lumen001")
        async let second = m.act(on: belfius, entityId: "ent_lumen001")
        let urls = await [first, second]
        XCTAssertEqual(urls.compactMap { $0 }, [URL(string: "https://consent.example/belfius")!])
        XCTAssertEqual(ConnectionsStubService.requests("POST", "/v1/connections/con_lumenbank/renew").count, 1,
                       "a double tap renews once")
        XCTAssertEqual(ConnectionsStubService.requests("GET", "/v1/connections").count, 2, "the list reads again")
        XCTAssertNil(m.busyId)
    }

    func test_CONNECTIONS005_notConnectedStartsALinkForItsCompany() async throws {
        var list = try ConnectionsStubService.list()
        list.entities[1].connections[1].state = .notConnected
        try ConnectionsStubService.serve(list)
        let outlook = list.entities[1].connections[1]
        ConnectionsStubService.answers["POST /v1/connections"] = .init(
            status: 201, body: try ConnectionsStubService.started(outlook, url: nil))
        let m = await loaded()
        XCTAssertEqual(ConnectionsModel.action(for: outlook), "Connect")
        let url = await m.act(on: outlook, entityId: "ent_aurore01")
        XCTAssertNil(url)
        let sent = try XCTUnwrap(ConnectionsStubService.requests("POST", "/v1/connections").first?.body)
        // Version 1's screen sends the first shape of the request: a bank or mailbox link of one company.
        let decoded = try JSONDecoder().decode(StartConnectionBody.self, from: sent)
        guard case .variant1(let body) = decoded else { return XCTFail("the screen sent the version 2 shape: \(decoded)") }
        XCTAssertEqual(body.entityId, "ent_aurore01")
        XCTAssertEqual(body.kind, .mailbox)
        XCTAssertEqual(body.provider, .outlook)
    }

    func test_CONNECTIONS006_refusedRenewShowsOnItsCardAndKeepsTheList() async throws {
        ConnectionsStubService.answers["POST /v1/connections/con_lumenbank/renew"] = .init(
            status: 502, body: ConnectionsStubService.errorBody("upstream_down"))
        let m = await loaded()
        let belfius = try XCTUnwrap(m.response?.entities[0].connections[0])
        let url = await m.act(on: belfius, entityId: "ent_lumen001")
        XCTAssertNil(url)
        XCTAssertEqual(m.actionError?.id, "con_lumenbank")
        XCTAssertEqual(m.actionError?.words, ErrorWording.text(for: "upstream_down"))
        XCTAssertNotNil(m.response, "the list stays on screen")
    }

    /// Acceptance: with no platform account, "Photos and files only" and no bank or mailbox link.
    func test_CONNECTIONS007_filesOnlyOffersNoLink() async throws {
        var list = try ConnectionsStubService.list()
        list.dataMode = .photosAndFilesOnly
        try ConnectionsStubService.serve(list)
        let m = await loaded()
        XCTAssertTrue(m.isFilesOnly)
        let url = await m.act(on: list.entities[0].connections[0], entityId: "ent_lumen001")
        XCTAssertNil(url)
        XCTAssertTrue(ConnectionsStubService.requests("POST", "/v1/connections/con_lumenbank/renew").isEmpty)
        XCTAssertEqual(ConnectionsText.offlineTitle, "Photos and files only")
    }

    func test_CONNECTIONS008_failedFirstLoadShowsTheContractWordsAndAReloadKeepsTheList() async throws {
        ConnectionsStubService.answers["GET /v1/connections"] = .init(status: 501, body: ConnectionsStubService.errorBody("not_built"))
        let failed = await loaded()
        XCTAssertEqual(failed.phase, .failed("This part of tramp is not built yet."))

        try ConnectionsStubService.reset()
        let shown = await loaded()
        ConnectionsStubService.answers["GET /v1/connections"] = .init(status: 501, body: ConnectionsStubService.errorBody("not_built"))
        await shown.load()
        XCTAssertNotNil(shown.response, "a failed reload never blanks what was shown")
    }

    func test_CONNECTIONS009_expiredAndOtherStatesHaveWords() async throws {
        var bank = try XCTUnwrap(ConnectionsStubService.list().entities[0].connections[0])
        bank.state = .expired
        XCTAssertEqual(ConnectionsText.stateWord(.expired), "Ended")
        XCTAssertEqual(ConnectionsText.actionLine(bank), "Bank access ended on 22 Nov. Renew to read movements again")
        XCTAssertEqual(ConnectionsModel.action(for: bank), "Renew")
        XCTAssertEqual(ConnectionsText.dayMonth(iso: "2027-02-12"), "12 Feb")
        XCTAssertEqual(ConnectionsText.days(1), "1 day")
        for p in ConnectionViewProvider.allCases where p != .gmail {
            XCTAssertNotNil(UIImage(named: ConnectionLogo.file(p)), "real logo bundled for \(p)")
        }
    }
}
