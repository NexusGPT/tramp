import SwiftUI

/// The top of To do (mockup #zs1 first row): the person's initials, the greeting and the first name;
/// with two or more entities, the dark entity chip on the right (contract: never with one entity).
struct ToDoHeader: View {
    let person: PersonRef
    let greeting: String
    /// The entities, when there are two or more: the chip opens a menu of them.
    var entities: ToDoEntityFilter?

    var body: some View {
        HStack(spacing: TrampMetrics.Space.l) {
            Orb(initials: person.initials, tone: .cyan, size: 46)
            greetingBlock
            Spacer(minLength: 0)
            if let entities { ToDoEntityMenu(filter: entities) }
        }
        .frame(minHeight: TrampMetrics.minTap)
    }

    private var greetingBlock: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(greeting)
                .font(TrampFont.font(11.5, .medium, relativeTo: .caption))
                .foregroundColor(TrampColor.muted)
            Text(ToDoText.firstName(person.name))
                .font(TrampFont.font(15, .semibold, relativeTo: .headline))
                .foregroundColor(TrampColor.text)
        }
        .lineLimit(1)
        .accessibilityElement(children: .combine)
    }
}

/// The header's entity chip (mockup `.chip` dark, with the tramp mark): shows the entity shown, or
/// "All centres"; a tap opens the list of entities, the same choices as the filter row.
struct ToDoEntityMenu: View {
    let filter: ToDoEntityFilter

    var body: some View {
        Menu {
            Button(filter.title(nil)) { filter.onSelect(nil) }
            ForEach(filter.entities, id: \.id) { e in Button(filter.title(e.id)) { filter.onSelect(e.id) } }
        } label: {
            Chip(title: filter.title(filter.selected), style: .entity, trailingIcon: .chevronDown)
                .allowsHitTesting(false)
        }
        .accessibilityLabel("Shown: \(filter.title(filter.selected))")
        .accessibilityIdentifier(ToDoID.entityMenu)
    }
}

/// The entity filter under the header, shown with two or more entities (mockup org-parts #to1):
/// "All centres 6", then each entity with its own count.
struct ToDoEntityFilter: View {
    let entities: [EntityRef]
    let counts: [String: Int]
    let allCount: Int
    let selected: String?
    /// The organisation's word for an entity ("Centre" / "Centres"), when known.
    let kindWord: (singular: String, plural: String)?
    let onSelect: (String?) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: TrampMetrics.Space.s) {
                chip(nil, title: title(nil), count: allCount)
                ForEach(entities, id: \.id) { entity in
                    chip(entity.id, title: title(entity.id), count: counts[entity.id] ?? 0)
                }
            }
            .padding(.horizontal, TrampMetrics.screenMargin)
            .padding(.vertical, 6)
        }
        .padding(.horizontal, -TrampMetrics.screenMargin)
    }

    /// "All centres", or an entity's short name ("Aurore").
    func title(_ id: String?) -> String {
        guard let id, let e = entities.first(where: { $0.id == id }) else {
            return "All " + (kindWord?.plural.lowercased() ?? "entities")
        }
        return ToDoText.shortEntity(e.name, kindWord: kindWord?.singular)
    }

    private func chip(_ id: String?, title: String, count: Int) -> some View {
        Chip(title: title, selected: selected == id, count: String(count)) { onSelect(id) }
            .accessibilityLabel("\(title), \(ToDoText.itemCount(count))")
            .accessibilityIdentifier(ToDoID.filter(id))
    }
}
