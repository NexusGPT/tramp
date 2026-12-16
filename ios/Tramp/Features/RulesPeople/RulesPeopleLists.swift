import SwiftUI

/// The entities of the organisation under its own word ("Centres"), each with its bank, mailbox and
/// how many people work it (mockup org-parts `#o4`). Tapping one shows its rules on this screen.
struct RulesEntitiesSection: View {
    @Bindable var model: RulesPeopleModel

    var body: some View {
        VStack(spacing: 0) {
            SectionHeader(title: model.wordPlural, linkTitle: model.canAddEntity ? RulesPeopleCopy.add : nil) {
                model.open(.addEntity)
            }
            .accessibilityIdentifier(RulesID.addEntity)
            .padding(.horizontal, 2)
            TrampCard(padding: 0) {
                VStack(spacing: 0) {
                    ForEach(Array(model.entities.enumerated()), id: \.element.id) { i, e in
                        if i > 0 { Divider().overlay(TrampColor.separator) }
                        row(e)
                    }
                }
                .padding(.horizontal, 16).padding(.vertical, 4)
            }
        }
        .accessibilityIdentifier(RulesID.entities)
    }

    private func row(_ e: MeEntitiesInScopeItem) -> some View {
        let detail = RulesPeopleCopy.entityDetail(bank: model.link(.bank, of: e.id), mailbox: model.link(.mailbox, of: e.id),
                                                  people: RulesPeopleRules.workers(of: e.id, in: model.people))
        let shown = e.id == model.entityId
        return Button { Task { await model.choose(e.id) } } label: {
            HStack(spacing: 12) {
                Orb(initials: RulesPeopleCopy.entityInitials(e.name, word: model.wordSingular),
                    tone: .forName(e.name), size: TrampMetrics.Size.orbSmall)
                RulesRowText(title: e.name, detail: detail)
                if shown { TrampIcon(name: .check, size: 16).foregroundColor(TrampColor.cyanText) }
            }
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(TrampPressStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(e.name), \(detail)")
        .accessibilityAddTraits(shown ? .isSelected : [])
        .accessibilityIdentifier(RulesID.entityRow)
    }
}

/// The people of the shown entity (mockup `#zs12` People): initials, name, job and where they work.
/// A finance lead taps a person to review and remove their access.
struct RulesPeopleSection: View {
    @Bindable var model: RulesPeopleModel

    var body: some View {
        VStack(spacing: 0) {
            SectionHeader(title: RulesPeopleCopy.people, linkTitle: model.canInvite ? RulesPeopleCopy.invite : nil) {
                model.open(.invite)
            }
            .accessibilityIdentifier(RulesID.invite)
            .padding(.horizontal, 2)
            if let error = model.peopleError, model.people.isEmpty {
                RulesNotice(notice: .init(text: error, kind: .problem))
            } else {
                TrampCard(padding: 0) {
                    VStack(spacing: 0) {
                        ForEach(Array(model.shownPeople.enumerated()), id: \.element.id) { i, p in
                            if i > 0 { Divider().overlay(TrampColor.separator) }
                            row(p)
                        }
                    }
                    .padding(.horizontal, 16).padding(.vertical, 4)
                }
            }
        }
        .accessibilityIdentifier(RulesID.people)
    }

    private func row(_ p: PersonView) -> some View {
        let detail = RulesPeopleCopy.personDetail(p, entityId: model.entityId ?? "", wordPlural: model.wordPlural)
        let removable = model.canRemove && p.id != model.me?.person.id
        return Button { model.open(.remove(p)) } label: {
            HStack(spacing: 12) {
                Orb(initials: p.initials, tone: RulesTone.of(p), size: 46)
                RulesRowText(title: p.name, detail: detail)
                if removable { TrampIcon(name: .chevronRight, size: 16).foregroundColor(TrampColor.muted) }
            }
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(TrampPressStyle())
        .disabled(!removable)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(p.name), \(detail)")
        .accessibilityHint(removable ? "Shows the access and Remove" : "")
        .accessibilityIdentifier(RulesID.personRow)
    }
}

/// A row's two lines (mockup `.rl .t`): the title up to two lines, the detail under it.
struct RulesRowText: View {
    let title: String
    let detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(title).font(TrampFont.font(14, .regular, relativeTo: .body)).foregroundColor(TrampColor.text)
                .lineLimit(2).fixedSize(horizontal: false, vertical: true)
            Text(detail).font(TrampType.detail).foregroundColor(TrampColor.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .multilineTextAlignment(.leading)
    }
}
