import SwiftUI

/// Check the document (mockup `#zs3`): the photo just taken, its four read details checked against
/// the payment, then Match and close or Retake. Inputs frozen by AppRoute.checkDocument.
struct CheckDocumentScreen: View {
    let movementId: String
    let documentId: String
    @State private var model: CheckDocumentModel
    @State private var menuOpen = false
    @Environment(\.api) private var api
    @Environment(Router.self) private var router
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.checkDocumentFiles) private var files

    init(movementId: String, documentId: String) {
        self.movementId = movementId
        self.documentId = documentId
        _model = State(initialValue: CheckDocumentModel(movementId: movementId, documentId: documentId))
    }

    var body: some View {
        GeometryReader { geo in
            ScrollView {
                VStack(spacing: 0) {
                    topBar
                    let height = typeSize.isAccessibilitySize ? nil : cardHeight(geo.size.height)
                    switch model.load {
                    case .loading: CheckDocumentLoading(height: height)
                    case .ready(let content): ready(content, height: height)
                    case .failed(let wording):
                        CheckDocumentFailure(wording: wording, onRetry: { Task { await reload() } },
                                             onRetake: { router.back() })
                    }
                }
                .padding(.horizontal, TrampMetrics.screenMargin)
                .padding(.bottom, TrampMetrics.Space.s)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .background(TrampScreenBackground())
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
        .task { await reload() }
        .confirmationDialog("More", isPresented: $menuOpen, titleVisibility: .hidden) {
            Button("Ask the supplier") { router.open(.askSupplier(movementId: movementId)) }
            Button("Retake the photo") { router.back() }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(A11yID.Check.screen)
    }

    private var topBar: some View {
        HStack {
            RoundIconButton(icon: .arrowLeft, label: "Back", diameter: 40) { router.back() }
            Spacer(minLength: TrampMetrics.Space.s)
            Text("Check the document").font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .lineLimit(2).multilineTextAlignment(.center).minimumScaleFactor(0.7)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: TrampMetrics.Space.s)
            RoundIconButton(icon: .ellipsis, label: "More", diameter: 40) { menuOpen = true }
        }
        .padding(.top, 13)
    }

    private func ready(_ content: CheckDocumentContent, height: CGFloat?) -> some View {
        VStack(spacing: 0) {
            CheckDocumentPhotoCard(content: content, photo: model.photo, height: height)
                .padding(.top, 14)
            CheckDocumentActions(content: content, match: model.match,
                                 onMatch: { Task { await matchAndClose() } },
                                 onRetake: { router.back() },
                                 onCompare: { router.open(.compare(movementId: movementId, documentId: documentId)) })
                .padding(.top, TrampMetrics.Space.xl)
            if let next = content.nextLine {
                Text(next).font(TrampFont.font(11.5, .regular, relativeTo: .caption))
                    .foregroundColor(TrampColor.muted).multilineTextAlignment(.center)
                    .padding(.top, TrampMetrics.Space.m)
            }
        }
    }

    /// The photo card is 560 points as drawn; with the floating pill it gives up the difference, never
    /// below 380 (below that the screen scrolls).
    private func cardHeight(_ available: CGFloat) -> CGFloat {
        let rest: CGFloat = 13 + 44 + 14 + 22 + 52 + 12 + 18 + 8
        return min(560, max(380, available - rest))
    }

    private func reload() async {
        await model.load(api: api)
        await model.loadPhoto(files: files)
    }

    private func matchAndClose() async {
        guard await model.matchAndClose(api: api) else { return }
        router.setPath(router.tab, [])
    }
}
