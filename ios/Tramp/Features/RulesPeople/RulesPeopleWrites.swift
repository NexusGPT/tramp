import Foundation

/// The writes of Rules and people. One at a time: a tap while one is in flight does nothing, so the
/// same invite or change is never sent twice. A refusal shows the contract's words and keeps the
/// panel open with what was typed.
extension RulesPeopleModel {
    func open(_ next: Panel) {
        guard !saving else { return }
        panelError = nil
        switch next {
        case .invite:
            invite = RulesInviteDraft()
            if let id = entityId { invite.entityIds = [id] }
        case .chase:
            chaseEvery = rules?.remindEveryDays ?? 5
            chaseHandOver = rules?.handOverAfterDays ?? 14
        case .addEntity: newEntityName = ""
        case .remove: break
        }
        panel = next
    }

    func closePanel() { if !saving { panel = nil; panelError = nil } }

    /// The threshold, saved when the finger lifts. An unchanged value sends nothing.
    func saveThreshold(_ cents: Int) async {
        guard canChangeRules, let id = entityId, cents != rules?.approvalThreshold.cents else { return }
        let before = rules
        rules?.approvalThreshold = Money(cents: cents) // the knob stays where the finger left it
        let saved = await write(closing: false) {
            self.rules = try await self.api.updateRules(entityId: id, body: UpdateRulesBody(approvalThreshold: Money(cents: cents)))
            return "Second approval now from \(RulesPeopleCopy.euros(cents))."
        }
        if !saved { rules = before }
    }

    func saveChase() async {
        guard canChangeRules, let id = entityId else { return }
        let every = chaseEvery, handOver = chaseHandOver
        await write {
            self.rules = try await self.api.updateRules(
                entityId: id, body: UpdateRulesBody(remindEveryDays: every, handOverAfterDays: handOver))
            return "Chasing saved: remind every \(RulesPeopleCopy.days(every)), hand over on day \(handOver)."
        }
    }

    func sendInvite() async {
        if let problem = invite.problem { panelError = problem; return }
        let body = invite.body
        await write {
            let answer = try await self.api.invitePerson(body: body)
            self.people.removeAll { $0.id == answer.person.id }
            self.people.append(answer.person)
            self.rules?.loneMode = answer.loneMode
            return "Invite sent to \(answer.person.email). The code mail goes out once."
        }
    }

    func remove(_ person: PersonView) async {
        await write {
            let answer = try await self.api.removePerson(personId: person.id)
            self.people.removeAll { $0.id == person.id }
            self.rules?.loneMode = answer.loneMode
            return "\(person.name) no longer has access."
        }
    }

    func addEntity() async {
        let name = newEntityName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { panelError = "Add the \(wordSingular.lowercased())'s name."; return }
        await write {
            let answer = try await self.api.addEntity(body: AddEntityBody(name: name))
            if let me = await self.reloadMe() { self.me = me }
            return "\(answer.entity.name) added."
        }
    }

    /// Runs one write: marks it in flight, shows its result line, closes the panel on success.
    @discardableResult
    private func write(closing: Bool = true, _ call: @escaping () async throws -> String) async -> Bool {
        guard !saving else { return false }
        saving = true
        panelError = nil
        defer { saving = false }
        do {
            let text = try await call()
            notice = .init(text: text, kind: .done)
            if closing { panel = nil }
            return true
        } catch {
            if panel != nil && closing { panelError = Self.wording(error) }
            else { notice = .init(text: Self.wording(error), kind: .problem) }
            return false
        }
    }
}
