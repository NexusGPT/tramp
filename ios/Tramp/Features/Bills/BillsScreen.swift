import SwiftUI

/// Bills (AppRoute.bills): the month's supplier bills by stage. A card opens the bill; Photo and File
/// add one (`addBill`) and open it; Filter narrows by stage (`listBills?stage=`); Mailbox opens the
/// mailbox connections, since tramp searches each centre's mailbox by itself every hour.
struct BillsScreen: View {
    let entityId: String?
    let month: String?

    @Environment(\.api) private var api
    @Environment(Router.self) private var router
    @Environment(Session.self) private var session
    @State private var model: BillsModel?
    @State private var showsCamera = false
    @State private var showsFiles = false
    @State private var showsFilter = false
    @State private var waiting: BillsModel.Picked?

    init(entityId: String? = nil, month: String? = nil) {
        self.entityId = entityId
        self.month = month
    }

    var body: some View {
        Group {
            if let model {
                BillsView(model: model, showsMailbox: session.me?.dataMode != .photosAndFilesOnly, actions: .init(
                    open: { router.open(.bill(billId: $0)) },
                    photo: { showsCamera = true },
                    file: { showsFiles = true },
                    mailbox: { router.open(.connections) },
                    filter: { showsFilter = true },
                    retry: { Task { await model.load() } }))
                .confirmationDialog(BillsText.filter, isPresented: $showsFilter) {
                    Button("All bills") { Task { await model.setStage(nil) } }
                    ForEach([ListBillsStage.toCheck, .toApprove, .toPay, .paid], id: \.self) { stage in
                        Button(BillsText.stageName(stage)) { Task { await model.setStage(stage) } }
                    }
                }
                .confirmationDialog(BillsText.pickEntity, isPresented: picking, titleVisibility: .visible) {
                    ForEach(session.me?.entitiesInScope ?? [], id: \.id) { entity in
                        Button(entity.name) { send(model, to: entity.id) }
                    }
                }
            } else {
                TrampScreenBackground().accessibilityIdentifier(A11yID.Bills.screen)
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .fullScreenCover(isPresented: $showsCamera) {
            BillsCamera { picked in
                showsCamera = false
                if let picked { take(picked) }
            }
            .ignoresSafeArea()
        }
        .fileImporter(isPresented: $showsFiles, allowedContentTypes: BillsFiles.allowed) { result in
            if case .success(let url) = result, let picked = BillsFiles.read(url) { take(picked) }
        }
        .task(id: "\(entityId ?? "")|\(month ?? "")") {
            let fresh = BillsModel(entityId: entityId, month: month, client: api)
            model = fresh
            await fresh.load()
        }
    }

    private var picking: Binding<Bool> {
        Binding(get: { waiting != nil }, set: { if !$0 { waiting = nil } })
    }

    /// The bill goes to the screen's centre, or the person's only one; with several, they pick.
    private func take(_ picked: BillsModel.Picked) {
        guard let model else { return }
        let scope = session.me?.entitiesInScope ?? []
        if let target = entityId ?? (scope.count == 1 ? scope.first?.id : nil) {
            waiting = picked
            send(model, to: target)
        } else if !scope.isEmpty {
            waiting = picked
        }
    }

    private func send(_ model: BillsModel, to entity: String) {
        guard let picked = waiting else { return }
        waiting = nil
        Task {
            if let billId = await model.add(picked, to: entity) { router.open(.bill(billId: billId)) }
        }
    }
}
