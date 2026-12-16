import SwiftUI

/// One choice of set-up step 1 (mockup `.opt`): icon tile, title, grey line, a radio on the right,
/// and, when chosen, a cyan ring. Extra content (the group's entities) sits under the grey line.
struct SignUpOption<Extra: View>: View {
    let icon: TrampIconName
    let title: String
    let detail: String
    let selected: Bool
    let id: String
    let onSelect: () -> Void
    @ViewBuilder var extra: () -> Extra

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 24, style: .continuous)
        HStack(alignment: .top, spacing: 14) {
            TrampIcon(name: icon, size: TrampMetrics.Size.iconSmall)
                .foregroundColor(selected ? TrampColor.ink : TrampColor.text)
                .frame(width: 44, height: 44)
                .background(RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(selected ? TrampColor.cyan : TrampColor.cardSecondary))
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(TrampFont.font(15, .medium, relativeTo: .headline)).foregroundColor(TrampColor.text)
                Text(detail).font(TrampType.detail).foregroundColor(TrampColor.muted)
                    .lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                extra()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Radio(on: selected)
        }
        .padding(18)
        .background(shape.fill(TrampColor.card))
        .overlay(shape.strokeBorder(TrampColor.cyan, lineWidth: selected ? 2 : 0))
        .trampCardShadow()
        .contentShape(shape)
        .onTapGesture(perform: onSelect)
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
        .accessibilityAction(.default, onSelect)
        .accessibilityIdentifier(id)
    }

    private struct Radio: View {
        let on: Bool
        var body: some View {
            Circle().strokeBorder(on ? TrampColor.cyan : TrampColor.separator, lineWidth: on ? 7 : 2)
                .frame(width: 22, height: 22)
                .accessibilityHidden(true)
        }
    }
}

/// The group's entity names as small chips, then "+ Add" (mockup `.ents`). Tapping a name takes it
/// back into the field to correct it; "+ Add" opens the field.
struct SignUpEntityChips: View {
    @Binding var form: SignUpForm
    @State private var adding = false
    @State private var draft = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            SignUpFlow(spacing: 8) {
                ForEach(form.entities, id: \.self) { name in
                    chip(name) { draft = name; form.entities.removeAll { $0 == name }; open() }
                        .accessibilityHint("Edit")
                        .accessibilityIdentifier(SignUpID.entity)
                }
                if !adding { chip(SignUpCopy.add, action: open).accessibilityLabel("Add a company")
                    .accessibilityIdentifier(SignUpID.entityAdd) }
            }
            if adding {
                TextField("", text: $draft, prompt: Text(SignUpCopy.entityPlaceholder).foregroundColor(TrampColor.muted))
                    .font(TrampType.chip).foregroundColor(TrampColor.text)
                    .textInputAutocapitalization(.words).autocorrectionDisabled()
                    .submitLabel(.done).focused($focused)
                    .onSubmit(commit)
                    .padding(.horizontal, 12).frame(minHeight: TrampMetrics.minTap)
                    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(TrampColor.cardSecondary))
                    .accessibilityLabel("Company name")
                    .accessibilityIdentifier(SignUpID.entityField)
            }
        }
        .padding(.top, 8)
        .onChange(of: focused) { _, isFocused in if !isFocused { commit() } }
    }

    private func open() { adding = true; focused = true }

    private func commit() {
        if !draft.trimmingCharacters(in: .whitespaces).isEmpty { form.addEntity(draft) }
        draft = ""
        adding = false
    }

    private func chip(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(TrampFont.font(12.5, .regular, relativeTo: .subheadline))
                .foregroundColor(TrampColor.text).lineLimit(2)
                .multilineTextAlignment(.leading)
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(TrampColor.cardSecondary))
                .frame(minHeight: TrampMetrics.minTap - 8)
                .contentShape(Rectangle())
        }
        .buttonStyle(TrampPressStyle())
    }
}

/// Lays its children in rows, wrapping to the next row when one would pass the right edge.
struct SignUpFlow: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let rows = arrange(subviews, width: width)
        let height = rows.last.map { $0.y + $0.height } ?? 0
        return CGSize(width: proposal.width ?? rows.map(\.width).max() ?? 0, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for row in arrange(subviews, width: bounds.width) {
            for (index, x) in zip(row.indices, row.xs) {
                let size = subviews[index].sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
                subviews[index].place(at: CGPoint(x: bounds.minX + x, y: bounds.minY + row.y),
                                      proposal: ProposedViewSize(width: min(size.width, bounds.width), height: size.height))
            }
        }
    }

    private struct Row { var indices: [Int] = []; var xs: [CGFloat] = []; var y: CGFloat = 0; var width: CGFloat = 0; var height: CGFloat = 0 }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> [Row] {
        var rows: [Row] = [Row()]
        for index in subviews.indices {
            let size = subviews[index].sizeThatFits(ProposedViewSize(width: width, height: nil))
            var row = rows.removeLast()
            if !row.indices.isEmpty, row.width + spacing + size.width > width {
                let next = Row(y: row.y + row.height + spacing)
                rows.append(row)
                row = next
            }
            row.xs.append(row.indices.isEmpty ? 0 : row.width + spacing)
            row.indices.append(index)
            row.width = row.xs.last! + min(size.width, width)
            row.height = max(row.height, size.height)
            rows.append(row)
        }
        return rows
    }
}
