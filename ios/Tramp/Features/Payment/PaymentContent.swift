import SwiftUI

/// What the Payment screen does when a control is tapped. The screen wires these to the model and the
/// router; previews and snapshot tests pass empty ones.
struct PaymentActions {
    var back: () -> Void = {}
    var shutter: () -> Void = {}
    var pickFile: () -> Void = {}
    var noDocument: () -> Void = {}
    var askSupplier: () -> Void = {}
    var decide: (_ pairId: String, _ confirm: Bool) -> Void = { _, _ in }
}

/// The Payment, camera screen for one movement, in the approved drawing's order (#zs2): the bar, the
/// camera card, the three alternatives, then the chase card. Pure: every value comes in as a parameter.
struct PaymentContent: View {
    let movement: GetMovementResponse
    let feed: CameraFeed
    var camera: CameraController?
    var work: PaymentModel.Work?
    var notice: String?
    var today: String = PaymentWording.today()
    var actions = PaymentActions()

    var body: some View {
        VStack(spacing: 0) {
            PaymentTopBar(onBack: actions.back, onPickFile: actions.pickFile,
                          onNoDocument: actions.noDocument, onAskSupplier: actions.askSupplier)
                .padding(.top, 13)
            PaymentCameraCard(movement: movement, feed: feed, camera: camera,
                              uploading: work == .uploading, busy: work != nil,
                              onPickFile: actions.pickFile, onShutter: actions.shutter,
                              onNoDocument: actions.noDocument)
                .padding(.top, 14)
            alternatives.padding(.top, 14)
            if let notice { PaymentNotice(text: notice).padding(.top, 12) }
            ForEach(Array(movement.candidates.enumerated()), id: \.offset) { _, candidate in
                PaymentCandidateCard(candidate: candidate, busy: work != nil, onDecide: actions.decide)
                    .padding(.top, 16)
            }
            if let chase = movement.chase {
                PaymentChaseCard(chase: chase, today: today).padding(.top, 16)
            }
        }
        .padding(.horizontal, TrampMetrics.screenMargin)
    }

    /// The three ways in besides the shutter (mockup `.tags`, centred, wrapping on a narrow screen).
    private var alternatives: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) { tags }
            VStack(spacing: 4) { tags }
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder private var tags: some View {
        tag(PaymentWording.pickFile, PaymentA11y.pickFile, actions.pickFile)
        tag(PaymentWording.noDocument, PaymentA11y.noDocument, actions.noDocument)
        tag(PaymentWording.askSupplier, A11yID.Payment.askSupplier, actions.askSupplier)
    }

    private func tag(_ title: String, _ id: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            StateTag(text: title).frame(minHeight: TrampMetrics.minTap).contentShape(Rectangle())
        }
        .buttonStyle(TrampPressStyle())
        .disabled(work != nil)
        .accessibilityLabel(title)
        .accessibilityIdentifier(id)
    }
}

/// Back, the title, and a menu holding the same three alternatives (mockup `.top3`).
struct PaymentTopBar: View {
    let onBack: () -> Void
    let onPickFile: () -> Void
    let onNoDocument: () -> Void
    let onAskSupplier: () -> Void

    var body: some View {
        HStack {
            RoundIconButton(icon: .arrowLeft, label: "Back", diameter: 40, action: onBack)
                .accessibilityIdentifier(PaymentA11y.back)
            Spacer()
            Text(PaymentWording.title).font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .accessibilityAddTraits(.isHeader)
            Spacer()
            Menu {
                Button(PaymentWording.pickFile, action: onPickFile)
                Button(PaymentWording.noDocument, action: onNoDocument)
                Button(PaymentWording.askSupplier, action: onAskSupplier)
            } label: {
                TrampIcon(name: .ellipsis).foregroundColor(TrampColor.text)
                    .frame(width: 40, height: 40)
                    .background(Circle().fill(TrampColor.pill)).trampCardShadow()
                    .frame(width: TrampMetrics.minTap, height: TrampMetrics.minTap)
            }
            .accessibilityLabel("More")
            .accessibilityIdentifier(PaymentA11y.menu)
        }
    }
}
