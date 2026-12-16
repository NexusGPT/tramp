import SwiftUI

/// Change the chase: remind every N days, hand over on day M, with the dots and sentence as a preview.
struct RulesChasePanel: View {
    @Bindable var model: RulesPeopleModel

    var body: some View {
        RulesPanel(title: "Chasing a missing document", close: model.closePanel) {
            VStack(alignment: .leading, spacing: 0) {
                RulesCounter(title: "Remind every", value: $model.chaseEvery, range: 1...60,
                             unit: RulesPeopleCopy.days, id: RulesID.remindStepper).padding(.top, 10)
                Divider().overlay(TrampColor.separator)
                RulesCounter(title: "Hand to parent finance on day", value: $model.chaseHandOver, range: 1...120,
                             unit: { "\($0)" }, id: RulesID.handOverStepper)
                RulesChaseDays(dots: RulesPeopleRules.dots(every: model.chaseEvery, handOver: model.chaseHandOver))
                    .padding(.top, 14)
                Text(RulesPeopleCopy.chaseSentence(every: model.chaseEvery, handOver: model.chaseHandOver))
                    .font(TrampType.detail).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true).padding(.top, 12)
                RulesPanelError(model: model)
                RulesSaveButton(title: "Save", saving: model.saving, id: RulesID.chaseSave) { await model.saveChase() }
            }
        }
    }
}

/// Add an entity under the organisation's own word ("Add a centre").
struct RulesEntityPanel: View {
    @Bindable var model: RulesPeopleModel

    var body: some View {
        let word = model.wordSingular.lowercased()
        RulesPanel(title: "Add a \(word)", close: model.closePanel) {
            VStack(alignment: .leading, spacing: 0) {
                RulesField(label: "Name", text: $model.newEntityName, placeholder: "\(model.wordSingular) Nova",
                           id: RulesID.entityName).padding(.top, 10)
                Text("It starts with a second approval from €500 and the usual chase. Change both on its rules.")
                    .font(TrampType.detail).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true).padding(.top, 10)
                RulesPanelError(model: model)
                RulesSaveButton(title: "Add \(word)", saving: model.saving, id: RulesID.entitySave) { await model.addEntity() }
            }
        }
    }
}

/// Review a person's access before removing it (a change that cannot be undone from the phone).
struct RulesRemovePanel: View {
    @Bindable var model: RulesPeopleModel
    let person: PersonView

    var body: some View {
        RulesPanel(title: person.name, close: model.closePanel) {
            VStack(alignment: .leading, spacing: 6) {
                Text(person.email).font(TrampType.body).foregroundColor(TrampColor.text)
                Text(RulesPeopleCopy.personDetail(person, entityId: model.entityId ?? "", wordPlural: model.wordPlural))
                    .font(TrampType.detail).foregroundColor(TrampColor.muted)
                Text("Removing ends this person's access at once. Bills they approved stay approved.")
                    .font(TrampType.detail).foregroundColor(TrampColor.muted)
                    .fixedSize(horizontal: false, vertical: true).padding(.top, 8)
                RulesPanelError(model: model)
                RulesSaveButton(title: "Remove access", kind: .secondary, saving: model.saving, id: RulesID.removeConfirm) {
                    await model.remove(person)
                }
                TrampButton(title: "Cancel", kind: .ghost, action: model.closePanel)
            }
            .padding(.top, 6)
        }
    }
}

/// A number with minus and plus (44-point round buttons) inside its limits.
struct RulesCounter: View {
    let title: String
    @Binding var value: Int
    let range: ClosedRange<Int>
    let unit: (Int) -> String
    let id: String

    var body: some View {
        HStack(spacing: 8) {
            Text(title).font(TrampType.body).foregroundColor(TrampColor.text).frame(maxWidth: .infinity, alignment: .leading)
            RoundIconButton(icon: .minus, label: "Less", diameter: 36) { value = max(range.lowerBound, value - 1) }
                .disabled(value <= range.lowerBound).opacity(value <= range.lowerBound ? 0.4 : 1)
            Text(unit(value)).font(TrampType.rowAmount).foregroundColor(TrampColor.text).monospacedDigit()
                .frame(minWidth: 56)
            RoundIconButton(icon: .plus, label: "More", diameter: 36) { value = min(range.upperBound, value + 1) }
                .disabled(value >= range.upperBound).opacity(value >= range.upperBound ? 0.4 : 1)
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title)
        .accessibilityValue(unit(value))
        .accessibilityAdjustableAction { d in
            value = d == .increment ? min(range.upperBound, value + 1) : max(range.lowerBound, value - 1)
        }
        .accessibilityIdentifier(id)
    }
}

struct RulesPanelError: View {
    let model: RulesPeopleModel
    var body: some View {
        if let error = model.panelError { RulesNotice(notice: .init(text: error, kind: .problem)).padding(.top, 10) }
    }
}

struct RulesSaveButton: View {
    let title: String
    var kind: TrampButton.Kind = .primary
    let saving: Bool
    let id: String
    let action: () async -> Void

    var body: some View {
        TrampButton(title: saving ? RulesPeopleCopy.working : title, kind: kind) { Task { await action() } }
            .disabled(saving).accessibilityLabel(title).accessibilityIdentifier(id).padding(.top, 14)
    }
}
