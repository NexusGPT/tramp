import SwiftUI
import UIKit
import XCTest
@testable import Tramp

/// TODO-044: the Up next detail line against the room ItemRow really gives it at 390 wide.
/// The room is measured by layout: the widest unbroken detail that keeps the row at its one-line
/// height, found by growing a detail of "a"s inside the real CardRow + ItemRow. Text widths use the
/// bundled Outfit face (11.5 regular, the row-detail size).
@MainActor
final class ToDoRowWidthTests: XCTestCase {
    private func width(_ text: String) throws -> CGFloat {
        let font = try XCTUnwrap(TrampFont.uiFont(11.5, .regular))
        return ceil((text as NSString).size(withAttributes: [.font: font]).width)
    }

    private func height(_ row: ToDoRowModel, detail: String) -> CGFloat {
        let view = CardRow {
            ItemRow(title: row.title, detail: detail, cents: row.cents, status: row.status, statusKind: row.statusKind)
        }
        let host = UIHostingController(rootView: view.environment(\.dynamicTypeSize, .large))
        return host.sizeThatFits(in: CGSize(width: 390 - 2 * TrampMetrics.screenMargin, height: 2_000)).height
    }

    /// The widest one-line detail this row's title block holds, in points.
    private func room(_ row: ToDoRowModel) throws -> CGFloat {
        let oneLine = height(row, detail: "a")
        var n = 1
        while n < 200, height(row, detail: String(repeating: "a", count: n + 1)) == oneLine { n += 1 }
        // Then finer steps with a narrow letter, so the room is known to about one point.
        var probe = String(repeating: "a", count: n)
        while probe.count < 400, height(row, detail: probe + "l") == oneLine { probe += "l" }
        return try width(probe)
    }

    func test_TODO044_detailLineAgainstTheRoom() throws {
        for row in try ToDoFixtures.todo().items.map(ToDoRowModel.init).prefix(3) {
            let room = try room(row)
            let detail = try width(row.detail)
            print("TODO-044 \(row.title): detail \(detail) pt, room \(room) pt, "
                  + (detail <= room ? "one line" : "wraps, short by \(detail - room) pt"))
            XCTAssertGreaterThan(room, 60, "the title block keeps room at 390 wide")
        }
    }
}
