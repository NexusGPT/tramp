import SwiftUI

/// Invite a person (mockup org-parts `#o4`): name, email, role, and for a member the entities they
/// work on. The panel shows who gets the one code mail before Send invite (an outward action).
struct RulesInvitePanel: View {
    @Bindable var model: RulesPeopleModel

    var body: some View {
        RulesPanel(title: "Invite a person", close: model.closePanel) {
            VStack(alignment: .leading, spacing: 0) {
                RulesField(label: "Name", text: $model.invite.name, placeholder: "Sofia Peeters", id: RulesID.inviteName,
                           content: .name).padding(.top, 10)
                RulesField(label: "Email", text: $model.invite.email, placeholder: "name@company.test", id: RulesID.inviteEmail,
                           keyboard: .emailAddress, content: .emailAddress, capitalization: .never).padding(.top, 8)
                RulesField(label: "Job title (optional)", text: $model.invite.jobTitle, placeholder: "e.g. Centre manager",
                           id: RulesID.inviteJob).padding(.top, 8)
                label("Role").padding(.top, 14)
                RulesSegments(options: Role.allCases.map { ($0, RulesPeopleCopy.roleName($0)) },
                              selection: $model.invite.role, id: RulesID.inviteRole).padding(.top, 6)
                if model.invite.scopeApplies { scope } else { reach }
                if let error = model.panelError {
                    RulesNotice(notice: .init(text: error, kind: .problem)).padding(.top, 10)
                }
                TrampButton(title: model.saving ? RulesPeopleCopy.working : "Send invite", icon: .send) {
                    Task { await model.sendInvite() }
                }
                .disabled(model.saving)
                .accessibilityLabel("Send invite")
                .accessibilityIdentifier(RulesID.inviteSend)
                .padding(.top, 14)
                Text(mailLine).font(TrampType.rowDetail).foregroundColor(TrampColor.muted)
                    .frame(maxWidth: .infinity).multilineTextAlignment(.center).padding(.top, 8)
            }
        }
    }

    private var mailLine: String {
        let to = model.invite.trimmedEmail
        return to.isEmpty ? "One mail with a sign-in code goes to this address." : "One mail with a sign-in code goes to \(to)."
    }

    private func label(_ text: String) -> some View {
        Text(text).font(TrampType.detail).foregroundColor(TrampColor.muted)
    }

    @ViewBuilder private var scope: some View {
        label("\(model.wordPlural) this person works on").padding(.top, 14).padding(.bottom, 4)
        VStack(spacing: 0) {
            RulesCheckRow(title: "All \(model.wordPlural.lowercased())", on: model.invite.allEntities, id: RulesID.inviteAll) {
                model.invite.allEntities.toggle()
                if model.invite.allEntities { model.invite.entityIds = [] }
            }
            ForEach(model.entities, id: \.id) { e in
                Divider().overlay(TrampColor.separator)
                RulesCheckRow(title: e.name, on: model.invite.entityIds.contains(e.id), id: RulesID.inviteEntity) {
                    if model.invite.entityIds.contains(e.id) { model.invite.entityIds.remove(e.id) }
                    else { model.invite.entityIds.insert(e.id); model.invite.allEntities = false }
                }
            }
        }
        .overlay(alignment: .top) { Divider().overlay(TrampColor.separator) }
    }

    private var reach: some View {
        let word = model.wordPlural.lowercased()
        let text = model.invite.role == .financeLead
            ? "A finance lead works every one of the \(word) and gives the second approval."
            : "An accountant reads every one of the \(word) and downloads the month. They never approve."
        return label(text).fixedSize(horizontal: false, vertical: true).padding(.top, 12)
    }
}
