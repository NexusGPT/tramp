import SwiftUI

/// The top of Group (mockup #zs11 first row): the person's initials, the role ("Parent finance"), the
/// first name; on the right the month chip with the download icon, which lists the centres to download.
struct GroupHeader: View {
    let me: Me?
    let month: String?
    let entities: [EntityRef]
    var canDownload = true
    var download: (EntityRef) -> Void = { _ in }

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: TrampMetrics.Space.s) {
                person
                if let month, canDownload, !entities.isEmpty { menu(month) }
            }
        } else {
            HStack(spacing: TrampMetrics.Space.m) {
                person
                Spacer(minLength: 0)
                if let month, canDownload, !entities.isEmpty { menu(month) }
            }
            .frame(minHeight: TrampMetrics.minTap)
        }
    }

    @ViewBuilder private var person: some View {
        HStack(spacing: TrampMetrics.Space.m) {
            if let me {
                Orb(initials: me.person.initials, tone: .violet, size: 46)
                VStack(alignment: .leading, spacing: 1) {
                    Text(GroupText.role(me.access))
                        .font(TrampFont.font(11.5, .medium, relativeTo: .caption))
                        .foregroundColor(TrampColor.muted)
                    Text(GroupText.firstName(me.person.name))
                        .font(TrampFont.font(16, .medium, relativeTo: .headline))
                        .foregroundColor(TrampColor.text)
                }
                .lineLimit(2)
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func menu(_ month: String) -> some View {
        let name = GroupText.monthName(month)
        return Menu {
            Section("Download \(name)") {
                ForEach(entities, id: \.id) { e in
                    Button(e.name) { download(e) }
                        .accessibilityIdentifier(GroupID.downloadEntity(e.id))
                }
            }
        } label: {
            Chip(title: name, trailingIcon: .download).allowsHitTesting(false)
        }
        .accessibilityLabel("Download \(name)")
        .accessibilityIdentifier(GroupID.download)
    }
}

/// The result of a download, under the header: being made, ready (with Open), or what went wrong.
struct GroupExportLine: View {
    let export: GroupModel.Export
    let monthName: String
    var open: (URL) -> Void = { _ in }

    var body: some View {
        switch export {
        case .idle:
            EmptyView()
        case .working(let entity):
            line(icon: .download, color: TrampColor.muted, text: "Making the \(monthName) zip of \(entity)")
        case .ready(let entity, let url, let documents, let rows):
            HStack(spacing: TrampMetrics.Space.s) {
                line(icon: .circleCheck, color: TrampColor.ok,
                     text: "\(entity) · \(monthName): \(documents) document\(documents == 1 ? "" : "s"), "
                        + "\(rows) payment\(rows == 1 ? "" : "s")")
                Spacer(minLength: 4)
                Button("Open") { open(url) }
                    .font(TrampType.chip).foregroundColor(TrampColor.cyanText)
                    .frame(minHeight: TrampMetrics.minTap)
                    .accessibilityIdentifier(GroupID.exportOpen)
            }
        case .failed(let entity, let text):
            line(icon: .circleAlert, color: TrampColor.late, text: "\(entity): \(text)")
        }
    }

    private func line(icon: TrampIconName, color: Color, text: String) -> some View {
        HStack(spacing: TrampMetrics.Space.s) {
            TrampIcon(name: icon, size: TrampMetrics.Size.iconSmall).foregroundColor(color)
            Text(text).font(TrampType.detail).foregroundColor(TrampColor.text)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(minHeight: TrampMetrics.minTap)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(GroupID.export)
    }
}
