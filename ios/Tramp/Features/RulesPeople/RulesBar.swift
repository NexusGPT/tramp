import SwiftUI

/// The bar (mockup `.top3`): back, "Rules · Centre Aurore", more. More lists the other entities to
/// show and, for whoever may, Invite and Add.
struct RulesBar: View {
    @Bindable var model: RulesPeopleModel
    var onBack: () -> Void = {}
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(spacing: 4) {
            RoundIconButton(icon: .arrowLeft, label: RulesPeopleCopy.back, diameter: 40, action: onBack)
                .accessibilityIdentifier(RulesID.back)
            Text(RulesPeopleCopy.title(model.entityName)).font(TrampType.barTitle).foregroundColor(TrampColor.text)
                .lineLimit(typeSize.isAccessibilitySize ? 2 : 1).minimumScaleFactor(0.85).frame(maxWidth: .infinity)
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader).accessibilityIdentifier(RulesID.title)
            Menu {
                ForEach(model.entities.filter { $0.id != model.entityId }, id: \.id) { e in
                    Button("Show \(e.name)") { Task { await model.choose(e.id) } }
                }
                if model.canInvite { Button("Invite a person") { model.open(.invite) } }
                if model.canAddEntity { Button("Add a \(model.wordSingular.lowercased())") { model.open(.addEntity) } }
            } label: {
                TrampIcon(name: .ellipsis).foregroundColor(TrampColor.text)
                    .frame(width: 40, height: 40)
                    .background(Circle().fill(TrampColor.pill)).trampCardShadow()
                    .frame(minWidth: TrampMetrics.minTap, minHeight: TrampMetrics.minTap)
            }
            .opacity(hasMenu ? 1 : 0) // nothing to offer: no control, the title stays centred
            .allowsHitTesting(hasMenu)
            .accessibilityHidden(!hasMenu)
            .accessibilityLabel(RulesPeopleCopy.more)
            .accessibilityIdentifier(RulesID.more)
        }
        .padding(.top, 11) // 13 drawn, less the 2 points the 44 tap area adds around a 40 circle
    }

    private var hasMenu: Bool { model.entities.count > 1 || model.canInvite || model.canAddEntity }
}
