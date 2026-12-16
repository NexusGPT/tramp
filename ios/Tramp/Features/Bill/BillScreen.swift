import SwiftUI

/// Bill (AppRoute.bill): one supplier bill before money moves. It shows the service's verdict on who
/// approves (two steps, approving alone, or waiting for a second finance lead) and the new-bank-account
/// stamp at every approval. Approve, Reject with a reason and Correct a value each send one call.
struct BillScreen: View {
    let billId: String

    @Environment(\.api) private var api
    @Environment(Router.self) private var router
    @Environment(\.openURL) private var openURL
    @State private var model: BillModel?
    @State private var sheet: Sheet?

    enum Sheet: String, Identifiable {
        case reject, correct
        var id: String { rawValue }
    }

    init(billId: String) {
        self.billId = billId
    }

    var body: some View {
        Group {
            if let model {
                BillView(model: model, actions: actions(model))
                    .sheet(item: $sheet) { sheetView($0, model) }
            } else {
                TrampScreenBackground().accessibilityIdentifier(A11yID.Bill.screen)
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
        .task(id: billId) {
            let fresh = BillModel(billId: billId, client: api)
            model = fresh
            await fresh.load()
        }
    }

    private func actions(_ model: BillModel) -> BillActions {
        BillActions(
            back: { router.back() },
            retry: { Task { await model.load() } },
            openFile: { bill in if let url = URL(string: bill.file.url) { openURL(url) } },
            invite: { bill in router.open(.rulesPeople(entityId: bill.entity.id)) },
            approve: { Task { await model.approve() } },
            reject: { model.clearActionError(); sheet = .reject },
            correct: { model.clearActionError(); sheet = .correct },
            pay: { bill in router.open(.pay(billId: bill.billId)) }
        )
    }

    @ViewBuilder
    private func sheetView(_ which: Sheet, _ model: BillModel) -> some View {
        if let bill = model.bill {
            switch which {
            case .reject:
                BillRejectSheet(bill: bill, isWorking: model.isWorking, error: model.actionError,
                                onReject: { reason in Task { if await model.reject(reason: reason) { sheet = nil } } },
                                onCancel: { sheet = nil })
            case .correct:
                BillCorrectSheet(bill: bill, isWorking: model.isWorking, error: model.actionError,
                                 onSave: { body in Task { if await model.correct(body) { sheet = nil } } },
                                 onCancel: { sheet = nil })
            }
        }
    }
}
