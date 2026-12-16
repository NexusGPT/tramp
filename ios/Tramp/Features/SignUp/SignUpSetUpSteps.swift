import SwiftUI

/// Set-up 1 of 3, the approved drawing (mockups/signin.html#n3): one company or a group, and the
/// group's companies. No back button: the drawing leaves that slot empty.
struct SignUpShapeStep: View {
    @Bindable var model: SignUpModel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SignUpBar(title: SignUpCopy.setUpTitle, position: 1)
            SignUpQuestion(title: SignUpCopy.shapeTitle, detail: SignUpCopy.shapeBody).padding(.top, 26)
            SignUpOption(icon: .user, title: SignUpCopy.oneTitle, detail: SignUpCopy.oneBody,
                         selected: model.form.shape == .oneCompany, id: SignUpID.optionOne,
                         onSelect: { model.form.shape = .oneCompany }) { EmptyView() }
                .padding(.top, 12)
            SignUpOption(icon: .users, title: SignUpCopy.groupTitle, detail: SignUpCopy.groupBody,
                         selected: model.form.shape == .group, id: SignUpID.optionGroup,
                         onSelect: { model.form.shape = .group }) {
                if model.form.shape == .group { SignUpEntityChips(form: $model.form) }
            }
            .padding(.top, 12)
            SignUpPrimary(title: SignUpCopy.continueTitle, id: SignUpID.continue,
                          enabled: model.form.shapeComplete, action: { model.go(.names) })
                .padding(.top, 22)
        }
    }
}

/// Set-up 2 of 3: the organisation's name; a group also picks its word for a company.
struct SignUpNamesStep: View {
    @Bindable var model: SignUpModel

    var body: some View {
        let group = model.form.shape == .group
        VStack(alignment: .leading, spacing: 0) {
            SignUpBar(title: SignUpCopy.setUpTitle, position: 2, onBack: model.goBack)
            SignUpQuestion(title: group ? SignUpCopy.namesTitleGroup : SignUpCopy.namesTitleOne,
                           detail: group ? SignUpCopy.namesBodyGroup : SignUpCopy.namesBodyOne)
                .padding(.top, 26)
            SignUpField(label: group ? SignUpCopy.groupName : SignUpCopy.companyName,
                        text: $model.form.organisationName, id: SignUpID.organisationName, content: .organizationName,
                        onSubmit: next)
                .padding(.top, 20)
            if group { words.padding(.top, 22) }
            SignUpPrimary(title: SignUpCopy.continueTitle, id: SignUpID.continue,
                          enabled: model.form.namesComplete, action: next)
                .padding(.top, 22)
        }
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(SignUpCopy.wordLabel).font(TrampType.detail).foregroundColor(TrampColor.muted)
            SignUpFlow(spacing: 8) {
                ForEach(SignUpForm.Word.choices, id: \.self) { word in
                    Chip(title: word.plural, selected: model.form.word == word) { model.form.word = word }
                        .accessibilityIdentifier(SignUpID.word(word.plural))
                }
            }
        }
    }

    private func next() { if model.form.namesComplete { model.go(.person) } }
}

/// Set-up 3 of 3: the person's name, what will be created, and the one button that creates it.
struct SignUpPersonStep: View {
    @Bindable var model: SignUpModel
    /// Back to Sign-in, the only place a new code comes from.
    var onClose: () -> Void = {}

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SignUpBar(title: SignUpCopy.setUpTitle, position: 3, onBack: model.goBack)
            SignUpQuestion(title: SignUpCopy.personTitle, detail: SignUpCopy.personBody).padding(.top, 26)
            SignUpField(label: SignUpCopy.personName, text: $model.form.personName, id: SignUpID.personName,
                        content: .name, onSubmit: create)
                .padding(.top, 20)
            SignUpSummary(form: model.form).padding(.top, 14)
            if case .entitiesMissing(let names, _) = model.status {
                SignUpErrorLine(text: SignUpCopy.missing(names)).padding(.top, 16)
                TrampButtonPair(
                    primary: TrampButton(title: SignUpCopy.retry) { Task { await model.retryMissing() } },
                    secondary: TrampButton(title: SignUpCopy.skip, kind: .secondary) {
                        Task { await model.continueWithoutMissing() } })
                    .padding(.top, 14)
            } else {
                SignUpPrimary(title: SignUpCopy.create, id: SignUpID.create,
                              enabled: model.form.personComplete && !model.status.needsSignIn,
                              working: model.status == .working, action: create)
                    .padding(.top, 22)
                SignUpErrorLine(text: model.errorText).padding(.top, 12)
                if model.status.needsSignIn {
                    TrampButton(title: SignUpCopy.backToSignIn, kind: .secondary, action: onClose)
                        .accessibilityIdentifier(SignUpID.backToSignIn)
                        .padding(.top, 12)
                }
            }
        }
    }

    private func create() { Task { await model.create() } }
}

/// What the button will create: the organisation, its companies under the chosen word, and the
/// one-approver line the PRD asks the screen to say ("the screen says so").
struct SignUpSummary: View {
    let form: SignUpForm

    var body: some View {
        GlassCard(cornerRadius: TrampMetrics.Radius.card) {
            VStack(alignment: .leading, spacing: 10) {
                Text(SignUpCopy.summaryLabel).font(TrampType.detail).foregroundColor(TrampColor.muted)
                Text(SignUpForm.cleanName(form.organisationName))
                    .font(TrampType.rowTitle).foregroundColor(TrampColor.text).fixedSize(horizontal: false, vertical: true)
                let names = form.shape == .group ? form.entities : [form.firstEntityName]
                Text("\(names.count) \(names.count == 1 ? form.effectiveWord.singular : form.effectiveWord.plural)"
                     + " · " + names.joined(separator: ", "))
                    .font(TrampType.detail).foregroundColor(TrampColor.text).fixedSize(horizontal: false, vertical: true)
                HStack(alignment: .top, spacing: 8) {
                    TrampIcon(name: .shieldCheck, size: TrampMetrics.Size.iconSmall).foregroundColor(TrampColor.cyanText)
                    Text(SignUpCopy.alone).font(TrampType.detail).foregroundColor(TrampColor.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(SignUpID.summary)
    }
}
