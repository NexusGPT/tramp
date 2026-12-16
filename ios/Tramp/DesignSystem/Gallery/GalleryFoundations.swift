import SwiftUI

struct GalleryOrbs: View {
    var body: some View {
        HStack(spacing: 10) {
            ForEach(["GN", "CA", "SQ", "LP", "EB", "DT"], id: \.self) { initials in Orb(initials: initials) }
            Orb(initials: "CL", size: TrampMetrics.Size.orbStep, highlighted: true)
        }
    }
}

struct GalleryIcons: View {
    private let columns = Array(repeating: GridItem(.flexible(), spacing: 6), count: 8)

    var body: some View {
        LazyVGrid(columns: columns, spacing: 14) {
            ForEach(TrampIconName.allCases, id: \.self) { name in
                TrampIcon(name: name).foregroundColor(TrampColor.text)
            }
        }
        .padding(TrampMetrics.Space.l)
        .background(RoundedRectangle(cornerRadius: TrampMetrics.Radius.row, style: .continuous).fill(TrampColor.card))
        .trampCardShadow()
    }
}

struct GalleryType: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Hero 32").font(TrampType.heroAmount).tracking(TrampType.heroTracking)
            Text("Display 36").font(TrampType.display).tracking(TrampType.displayTracking)
            Text("Screen title 18").font(TrampType.screenTitle)
            Text("Section 15 · Needs you").font(TrampType.section)
            Text("Row title 14 · Garage Nordique").font(TrampType.rowTitle)
            Text("Body 13.5 · We have not received the invoice yet.").font(TrampType.body)
            Text("Detail 12 · Add a document · Paid 17 Oct").font(TrampType.detail).foregroundColor(TrampColor.muted)
            Text("Caption 11.5 · 31 days late").font(TrampType.caption).foregroundColor(TrampColor.late)
            Text("LABEL 12 · WAITING ON YOU").font(TrampType.label).tracking(TrampType.labelTracking)
                .foregroundColor(TrampColor.muted)
            Text("Menu 11 · To do").font(TrampType.navLabel).foregroundColor(TrampColor.muted)
        }
        .foregroundColor(TrampColor.text)
    }
}

struct GallerySwatches: View {
    private let names = ["bg", "card", "card2", "chip", "tx", "mu", "fa", "li", "li2", "sel", "late", "latebg", "waittx", "waitbg", "ok", "okbg"]
    private let columns = Array(repeating: GridItem(.flexible(), spacing: 8), count: 5)
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        LazyVGrid(columns: columns, alignment: .leading, spacing: 10) {
            ForEach(names + ["cy", "cy2", "ink", "waitDot"], id: \.self) { name in
                let hex = TrampTokens.hex(name, dark: scheme == .dark) ?? TrampTokens.brand[name] ?? "000000"
                VStack(alignment: .leading, spacing: 3) {
                    RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color(trampHex: hex))
                        .frame(height: 34)
                        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .stroke(TrampColor.separator, lineWidth: 1))
                    Text(name).font(TrampFont.font(10.5, .medium, relativeTo: .caption2)).foregroundColor(TrampColor.text)
                    Text("#" + hex).font(TrampFont.font(9.5, .regular, relativeTo: .caption2)).foregroundColor(TrampColor.muted)
                }
            }
        }
    }
}
