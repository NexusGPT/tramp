import Foundation

/// Accessibility identifiers of Rules and people, under its own prefix `rules.` (docs/DIGEST.md
/// "Identifier allocation"). The screen root keeps `A11yID.Rules.screen` from FeatureRegistry.swift.
enum RulesID {
    static let back = "rules.back"
    static let more = "rules.more"
    static let title = "rules.title"
    /// The threshold card: heading, slider, the two approval rows.
    static let threshold = "rules.threshold"
    static let slider = "rules.threshold.slider"
    static let approvalRow = "rules.approvalRow"
    /// The chase card and its Edit link.
    static let chase = "rules.chase"
    static let chaseEdit = "rules.chase.edit"
    static let chaseDay = "rules.chase.day"
    static let entities = "rules.entities"
    static let entityRow = "rules.entity"
    static let addEntity = "rules.entities.add"
    static let people = "rules.people"
    static let personRow = "rules.person"
    static let invite = "rules.invite"
    static let removePerson = "rules.person.remove"
    /// The panels over the screen.
    static let sheet = "rules.sheet"
    static let sheetClose = "rules.sheet.close"
    static let inviteName = "rules.invite.name"
    static let inviteEmail = "rules.invite.email"
    static let inviteJob = "rules.invite.job"
    static let inviteRole = "rules.invite.role"
    static let inviteAll = "rules.invite.all"
    static let inviteEntity = "rules.invite.entity"
    static let inviteSend = "rules.invite.send"
    static let remindStepper = "rules.chase.remind"
    static let handOverStepper = "rules.chase.handOver"
    static let chaseSave = "rules.chase.save"
    static let entityName = "rules.entity.name"
    static let entitySave = "rules.entity.save"
    static let removeConfirm = "rules.person.removeConfirm"
    /// Lines that say what happened or what went wrong.
    static let result = "rules.result"
    static let error = "rules.error"
    static let retry = "rules.retry"
    static let loading = "rules.loading"
    static let readOnly = "rules.readOnly"
}
