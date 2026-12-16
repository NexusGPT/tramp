import SwiftUI
import UniformTypeIdentifiers

/// Payment, camera (journeys 1 and 2, step 2): one payment with no document. The person photographs
/// the invoice, picks a file, gives a reason, asks the supplier, or decides on a pair tramp found.
/// Orchestration only: the state lives in `PaymentModel`, the drawing in `PaymentContent`.
struct PaymentScreen: View {
    let movementId: String

    @Environment(\.api) private var api
    @Environment(Router.self) private var router
    @State private var model: PaymentModel
    @State private var feed: CameraFeed = .unavailable
    @State private var camera: CameraController?
    @State private var showsReason = false
    @State private var showsImporter = false

    init(movementId: String) {
        self.movementId = movementId
        _model = State(initialValue: PaymentModel(movementId: movementId))
    }

    var body: some View {
        ScrollView {
            content.padding(.bottom, 96) // the floating pill
        }
        .scrollBounceBehavior(.basedOnSize)
        .background(TrampScreenBackground())
        .blur(radius: showsReason ? 6 : 0)
        .toolbar(.hidden, for: .navigationBar)
        .accessibilityIdentifier(A11yID.Payment.screen)
        .task { await start() }
        .onAppear { if model.movement != nil { Task { await model.load(api) } } } // back from Ask or Check
        .onDisappear { camera?.stop() }
        .sheet(isPresented: $showsReason) { reasonSheet }
        .fileImporter(isPresented: $showsImporter, allowedContentTypes: [.pdf, .jpeg, .png]) { result in
            if case .success(let url) = result { Task { await upload(file: url) } }
        }
    }

    @ViewBuilder private var content: some View {
        switch model.phase {
        case .loading:
            PaymentLoading()
        case .failed(let failure):
            PaymentFailed(wording: failure.wording, onBack: router.back) { Task { await model.load(api) } }
        case .ready(let movement):
            PaymentContent(movement: movement, feed: feed, camera: camera, work: model.work,
                           notice: model.notice, today: ServiceDay.today ?? PaymentWording.today(), actions: actions)
        }
    }

    private var actions: PaymentActions {
        PaymentActions(
            back: router.back,
            shutter: { Task { await shoot() } },
            pickFile: { showsImporter = true },
            noDocument: { showsReason = true },
            askSupplier: { router.open(.askSupplier(movementId: movementId)) },
            decide: { pairId, confirm in Task { await model.decide(api, pairId: pairId, confirm: confirm) } })
    }

    private var reasonSheet: some View {
        let lead = PaymentWording.firstName(model.movement?.chase?.handOverTo?.name ?? "finance")
        return PaymentReasonSheet(financeLead: lead, busy: model.work == .savingReason,
                                  onSend: { code, note in
                                      Task { if await model.setReason(api, code: code, note: note) { showsReason = false } }
                                  },
                                  onCancel: { showsReason = false })
            .presentationDetents([.medium, .large])
            .presentationBackground(.ultraThinMaterial)
    }

    private func start() async {
        feed = CameraFeed.resolve()
        if feed == .asking { feed = await CameraFeed.request() }
        if feed == .live {
            let controller = CameraController()
            camera = controller
            controller.start()
        }
        if model.movement == nil { await model.load(api) }
    }

    /// The shutter: one photo, sent once (the model refuses a second send while one runs).
    private func shoot() async {
        guard model.work == nil else { return }
        let data: Data
        switch feed {
        case .fixture(_, let shot):
            data = shot
        case .live:
            guard let camera, let photo = try? await camera.capture() else {
                model.notice = "The photo did not work. Try again, or pick a file."
                return
            }
            data = photo
        default:
            return
        }
        let name = isFixture ? "inv-a.jpg" : "photo-\(movementId).jpg"
        if let next = await model.addDocument(api, data: data, source: .photo, fileName: name, contentType: .imageJpeg) {
            router.open(next)
        }
    }

    private var isFixture: Bool {
        if case .fixture = feed { return true }
        return false
    }

    private func upload(file url: URL) async {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else {
            model.notice = "tramp could not read this file."
            return
        }
        let type: AddDocumentBodyFileContentType
        switch url.pathExtension.lowercased() {
        case "pdf": type = .applicationPdf
        case "png": type = .imagePng
        default: type = .imageJpeg
        }
        if let next = await model.addDocument(api, data: data, source: .upload,
                                                    fileName: url.lastPathComponent, contentType: type) {
            router.open(next)
        }
    }
}
