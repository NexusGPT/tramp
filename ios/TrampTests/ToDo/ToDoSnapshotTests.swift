import SwiftUI
import XCTest
@testable import Tramp

/// TODO-040…TODO-059: To do drawn from the contract's example at 390 × 844, light and dark, and its
/// other states. Pictures go to DS_CAPTURE_DIR (set TEST_RUNNER_DS_CAPTURE_DIR on xcodebuild).
@MainActor
final class ToDoSnapshotTests: XCTestCase {
    private func screen(_ todo: GetTodoResponse, notice: (String, Bool)? = nil) -> ToDoContent {
        ToDoContent(todo: todo, greeting: "Good morning", notice: notice.map { (text: $0.0, offline: $0.1) },
                    actions: Self.actions(todo, offline: notice?.1 == true), open: { _ in })
    }

    static func actions(_ todo: GetTodoResponse, offline: Bool) -> [ToDoActions.Action] {
        let doc = ToDoActionTarget.firstDocument(todo.items) != nil
        return [.init(id: ToDoID.takePhoto, title: "Take a photo", icon: .camera, main: true, enabled: doc && !offline) {},
                .init(id: A11yID.ToDo.actionPayBill, title: "Pay a bill", icon: .fileText, main: false, enabled: true) {},
                .init(id: ToDoID.askSupplier, title: "Ask supplier", icon: .messageSquareText, main: false,
                      enabled: doc && !offline) {}]
    }

    /// The phone's first screen: the top 844 points, with the pill the shell floats over it.
    private func viewport<V: View>(_ v: V) -> some View {
        v.fixedSize(horizontal: false, vertical: true)
            .padding(.top, 54)
            .frame(width: 390, height: 844, alignment: .top)
            .clipped()
            .background(TrampScreenBackground())
            .overlay(alignment: .bottom) {
                PillNav(items: PillNav.Item.drawn, selection: .constant("gallery.nav.todo")).padding(.bottom, 30)
            }
    }

    private func full<V: View>(_ v: V) -> some View {
        v.padding(.top, 54).padding(.bottom, 80).background(TrampScreenBackground())
    }

    func test_TODO040_approvedScreenBothThemes() throws {
        let todo = try ToDoFixtures.todo()
        var shots: [Bool: UIImage] = [:]
        for dark in [false, true] {
            let theme = dark ? "dark" : "light"
            let image = try DSRenderer.snapshot(viewport(screen(todo)), name: "todo-390x844-\(theme)", width: 390, dark: dark)
            XCTAssertEqual(image.size, CGSize(width: 390, height: 844))
            shots[dark] = image
            let long = try DSRenderer.snapshot(full(screen(todo)), name: "todo-390-full-\(theme)", width: 390, dark: dark)
            XCTAssertGreaterThan(long.size.height, 1_300, "the whole list did not lay out")
            // Measured red at 2,700 when the stage cards stretched to the window height.
            XCTAssertLessThan(long.size.height, 2_200, "a part stretched instead of taking its own height")
        }
        XCTAssertNotEqual(shots[false]?.pngData(), shots[true]?.pngData(), "dark mode did not change To do")
    }

    func test_TODO041_doneOfflineAndErrorStates() throws {
        let todo = try ToDoFixtures.todo()
        for dark in [false, true] {
            let theme = dark ? "dark" : "light"
            try DSRenderer.snapshot(viewport(screen(try ToDoFixtures.empty())), name: "todo-done-\(theme)", width: 390, dark: dark)
            let offline = ToDoNoticeLine.offline(listFrom: Date(timeIntervalSince1970: 1_795_420_800))
            try DSRenderer.snapshot(viewport(screen(todo, notice: (offline, true))), name: "todo-offline-\(theme)", width: 390, dark: dark)
            let error = VStack(alignment: .leading) {
                ToDoErrorCard(wording: ErrorWording.text(for: "not_built")) {}
            }.padding(.horizontal, TrampMetrics.screenMargin).padding(.top, 60)
            try DSRenderer.snapshot(viewport(error), name: "todo-error-\(theme)", width: 390, dark: dark)
            try DSRenderer.snapshot(viewport(ToDoLoadingView().padding(.top, 120)), name: "todo-loading-\(theme)", width: 390, dark: dark)
        }
    }

    /// Long company names: every supplier at 40 characters.
    func test_TODO042_fortyCharacterNames() throws {
        var todo = try ToDoFixtures.todo()
        let long = "Établissements Vandenberghe-Dupont & Fils"
        XCTAssertGreaterThanOrEqual(long.count, 40)
        todo.items = todo.items.map { item in
            switch item {
            case .document(var v): v.supplier.name = long; return .document(v)
            case .bill(var v): v.supplier.name = long; return .bill(v)
            case .paidTwice(var v): v.supplier.name = long; return .paidTwice(v)
            case .pair(var v): v.supplier.name = long; return .pair(v)
            }
        }
        todo.person.name = "Marie-Christine Vandenberghe-Dupont"
        for dark in [false, true] {
            try DSRenderer.snapshot(full(screen(todo)), name: "todo-long-names-\(dark ? "dark" : "light")", width: 390, dark: dark)
        }
    }

    /// The largest text size, and the smallest supported width.
    func test_TODO043_largestTextAndNarrowWidth() throws {
        let todo = try ToDoFixtures.todo()
        // A whole page at this size passes the renderer's 2,700-point limit: shoot it as phone screens.
        for page in 0..<4 {
            let shifted = screen(todo).fixedSize(horizontal: false, vertical: true)
                .offset(y: CGFloat(-780 * page)).frame(width: 390, height: 844, alignment: .top).clipped()
                .background(TrampScreenBackground())
            try DSRenderer.snapshot(shifted, name: "todo-ax5-light-\(page + 1)", width: 390, dark: false,
                                    typeSize: .accessibility5)
        }
        try DSRenderer.snapshot(full(screen(todo)), name: "todo-375-full-dark", width: 375, dark: true)
    }
}
