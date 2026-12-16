import SwiftUI

/// Compare (PRD screen table): the document next to the payment, each of the four details marked equal
/// or different. Accept and match writes one pair (`matchMovement`); Retake writes nothing and goes back
/// to the camera. Inputs frozen by `AppRoute.compare`.
struct CompareScreen: View {
    let movementId: String
    let documentId: String

    @Environment(\.api) private var api
    @Environment(Router.self) private var router
    @State private var model: CompareModel

    init(movementId: String, documentId: String) {
        self.movementId = movementId
        self.documentId = documentId
        _model = State(initialValue: CompareModel(movementId: movementId, documentId: documentId))
    }

    var body: some View {
        CompareContent(
            phase: model.phase,
            matching: model.matching,
            matchFailure: model.matchFailure,
            back: { router.back() },
            close: { router.setPath(router.tab, []) },
            accept: {
                Task {
                    if await model.accept(api: api) { router.setPath(router.tab, []) }
                }
            },
            retake: { router.back() },
            retry: { Task { await model.load(api: api) } })
        .toolbar(.hidden, for: .navigationBar)
        .task { await model.load(api: api) }
    }
}

#Preview("Compare · light") {
    CompareContent(phase: .loading)
}
