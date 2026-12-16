import SwiftUI

/// To do, the home screen (mockups/tramp-12-screens.html #zs1): the work waiting on this person.
/// Reads `getTodo` through the generated client each time it appears and on pull; shows loading, the
/// list, the done state, the contract's error wording, or the last list with an offline line.
struct ToDoScreen: View {
    let entityId: String?

    @Environment(\.api) private var api
    @Environment(Router.self) private var router
    @Environment(Session.self) private var session
    @State private var loader: ToDoLoader

    init(entityId: String? = nil) {
        self.entityId = entityId
        _loader = State(initialValue: ToDoLoader(entityId: entityId))
    }

    var body: some View {
        ScrollView {
            content
        }
        .scrollIndicators(.hidden)
        .background(TrampScreenBackground())
        .refreshable { await loader.load(api) }
        .onAppear { Task { await loader.load(api) } }
        .toolbar(.hidden, for: .navigationBar)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(A11yID.ToDo.screen)
    }

    @ViewBuilder private var content: some View {
        switch loader.phase {
        case .loading:
            ToDoLoadingView().padding(.top, 120)
        case .failed(let failure):
            ToDoErrorCard(wording: failure.wording) { Task { await loader.load(api) } }
                .padding(.horizontal, TrampMetrics.screenMargin).padding(.top, 60)
        case .loaded(let todo):
            ToDoContent(todo: todo, greeting: ToDoText.greeting(hour: Calendar.current.component(.hour, from: Date())),
                        notice: notice, filter: filter(todo), actions: actions(todo), open: { router.open($0) })
        }
    }

    private var notice: (text: String, offline: Bool)? {
        if loader.isOffline { return (ToDoNoticeLine.offline(listFrom: loader.loadedAt), true) }
        if let failure = loader.refreshFailure { return (failure.wording, false) }
        return nil
    }

    private func filter(_ todo: GetTodoResponse) -> ToDoEntityFilter? {
        guard loader.showsEntities else { return nil }
        let word = session.me.map { ($0.organisation.entityWord.singular, $0.organisation.entityWord.plural) }
        return ToDoEntityFilter(entities: loader.allEntities, counts: loader.countsByEntity, allCount: loader.allCount,
                                selected: loader.entityId, kindWord: word) { id in
            Task { await loader.filter(id, api: api) }
        }
    }

    /// Take a photo and Ask supplier act on the most urgent payment with no document; both write, so
    /// they wait while offline. Pay a bill opens Bills.
    private func actions(_ todo: GetTodoResponse) -> [ToDoActions.Action] {
        let first = ToDoActionTarget.firstDocument(todo.items)
        let canWrite = !loader.isOffline
        return [
            .init(id: ToDoID.takePhoto, title: "Take a photo", icon: .camera, main: true,
                  enabled: first != nil && canWrite) { if let first { router.open(.payment(movementId: first)) } },
            .init(id: A11yID.ToDo.actionPayBill, title: "Pay a bill", icon: .fileText, main: false,
                  enabled: true) { router.open(ShellTab.bills.root) },
            .init(id: ToDoID.askSupplier, title: "Ask supplier", icon: .messageSquareText, main: false,
                  enabled: first != nil && canWrite) { if let first { router.open(.askSupplier(movementId: first)) } },
        ]
    }
}

/// Which payment the quick actions act on: the first document item, the list being most urgent first.
enum ToDoActionTarget {
    static func firstDocument(_ items: [TodoItem]) -> String? {
        for item in items { if case .document(let d) = item { return d.movementId } }
        return nil
    }
}
