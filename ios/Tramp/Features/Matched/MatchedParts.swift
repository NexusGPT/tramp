import SwiftUI

/// "Matched", the search button and the month chip (mockup `.top3`).
struct MatchedTopBar: View {
    @Bindable var model: MatchedModel
    @State private var picking = false
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // At accessibility text sizes the controls take their own line, so the title is never broken.
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: TrampMetrics.Space.s))
            : AnyLayout(HStackLayout(spacing: TrampMetrics.Space.s))
        layout {
            Text("Matched").font(TrampType.screenTitle).foregroundColor(TrampColor.text)
                .accessibilityAddTraits(.isHeader)
            if !typeSize.isAccessibilitySize { Spacer(minLength: TrampMetrics.Space.s) }
            HStack(spacing: TrampMetrics.Space.s) { controls }
        }
        .padding(.top, 13)
        .confirmationDialog("Show a month", isPresented: $picking, titleVisibility: .visible) {
            ForEach(model.pickerMonths, id: \.self) { month in
                Button(MatchedDates.monthName(month, withYear: true)) { Task { await model.show(month: month) } }
                    .accessibilityIdentifier(MatchedID.monthOption(month))
            }
        }
    }

    @ViewBuilder private var controls: some View {
        RoundIconButton(icon: .search, label: "Search payments", diameter: 40) {
            withAnimation(.easeOut(duration: 0.2)) { model.searching = true }
        }
        .accessibilityIdentifier(MatchedID.searchOpen)
        Chip(title: model.shownMonth.map { MatchedDates.monthName($0) } ?? "This month",
             trailingIcon: .chevronDown) { picking = true }
            .accessibilityLabel("Month: " + (model.shownMonth.map { MatchedDates.monthName($0, withYear: true) } ?? "this month"))
            .accessibilityHint("Shows another month")
            .accessibilityIdentifier(MatchedID.month)
    }
}

/// The search line, under the top bar while searching. Case and accents are ignored.
struct MatchedSearchField: View {
    @Bindable var model: MatchedModel
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: TrampMetrics.Space.s) {
            TrampIcon(name: .search, size: TrampMetrics.Size.iconSmall).foregroundColor(TrampColor.muted)
            TextField("", text: $model.query,
                      prompt: Text("Supplier, invoice or amount").foregroundColor(TrampColor.muted))
                .font(TrampType.body).foregroundColor(TrampColor.text)
                .autocorrectionDisabled().textInputAutocapitalization(.never)
                .submitLabel(.search)
                .focused($focused)
                .accessibilityLabel("Search payments")
                .accessibilityIdentifier(MatchedID.searchField)
            Button {
                withAnimation(.easeOut(duration: 0.2)) { model.closeSearch() }
            } label: {
                TrampIcon(name: .x, size: TrampMetrics.Size.iconSmall).foregroundColor(TrampColor.text)
                    .frame(width: TrampMetrics.minTap, height: TrampMetrics.minTap).contentShape(Rectangle())
            }
            .accessibilityLabel("Close search")
            .accessibilityIdentifier(MatchedID.searchClose)
        }
        .padding(.leading, TrampMetrics.Space.l)
        .frame(minHeight: TrampMetrics.minTap)
        .background(Capsule().fill(TrampColor.card))
        .trampCardShadow()
        .padding(.top, 14)
        .onAppear { focused = true }
    }
}

/// "All 64" and one chip per day still missing an invoice; a chip filters the list to its day.
struct MatchedChips: View {
    @Bindable var model: MatchedModel

    var body: some View {
        // Chips keep a 44-point tap height around a 34-point pill; -2 between rows puts the pills 8 apart.
        MatchedFlow(spacing: TrampMetrics.Space.s, rowSpacing: -2) {
            Chip(title: "All \(model.data?.matched.total ?? 0)", selected: model.day == nil) { model.pick(day: nil) }
                .accessibilityLabel("All \(model.data?.matched.total ?? 0) payments")
                .accessibilityIdentifier(MatchedID.chipAll)
            ForEach(model.chips) { chip in
                Chip(title: chip.amount, selected: model.day == chip.date,
                     leadingDot: chip.late ? TrampColor.late : TrampColor.wait, count: chip.label) {
                    model.pick(day: chip.date)
                }
                .accessibilityLabel("\(chip.label), \(chip.amount) without an invoice" + (chip.late ? ", late" : ""))
                .accessibilityIdentifier(MatchedID.chip(chip.date))
            }
        }
        .padding(.top, TrampMetrics.Space.l)
    }
}

/// "All payments" and how the list is ordered (mockup `.lsth`).
struct MatchedListHeader: View {
    let count: Int?

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text("All payments").font(TrampType.section).tracking(-0.2).foregroundColor(TrampColor.text)
                .accessibilityAddTraits(.isHeader)
            Spacer()
            Text(count.map { "\($0) shown" } ?? "Newest first")
                .font(TrampType.chip).foregroundColor(TrampColor.muted)
        }
        .padding(.horizontal, 4)
        .padding(.top, TrampMetrics.Space.xl).padding(.bottom, 6)
    }
}
