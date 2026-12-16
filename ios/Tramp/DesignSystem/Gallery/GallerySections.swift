import SwiftUI

struct GalleryHeader: View {
    var body: some View {
        HStack(spacing: TrampMetrics.Space.l) {
            Orb(initials: "CL", size: 46)
            VStack(alignment: .leading, spacing: 1) {
                Text("Good morning").lineLimit(1).font(TrampFont.font(11.5, .medium, relativeTo: .caption)).foregroundColor(TrampColor.muted)
                Text("Camille").lineLimit(1).font(TrampFont.font(15, .semibold, relativeTo: .headline)).foregroundColor(TrampColor.text)
            }
            Spacer(minLength: 0)
            RoundIconButton(icon: .bell, label: "Notifications", showsDot: true)
            Chip(title: "Aurore", style: .entity, trailingIcon: .chevronDown)
        }
    }
}

struct GalleryHero: View {
    var body: some View {
        HeroAmount(label: "Waiting on you", emphasis: "6 items", cents: 770_613, lateText: "2 late",
                   note: "oldest paid 17 Oct, 31 days ago") {
            RoundIconButton(icon: .eyeOff, label: "Hide amounts", diameter: 40)
        }
    }
}

struct GalleryRows: View {
    var body: some View {
        VStack(spacing: 13) {
            CardRow { ItemRow(title: "Garage Nordique", detail: "Add a document · Paid 17 Oct", cents: 173_140,
                              status: "31 days late", statusKind: .late) }
            CardRow { ItemRow(title: "Cabinet Alpha", detail: "Add a document · Paid 29 Oct", cents: 81_743,
                              status: "Due tomorrow", statusKind: .waiting) }
            CardRow { ItemRow(title: "Studio Quartz Architecture & Intérieur", detail: "Add a document · Paid 18 Nov",
                              cents: 66_751, status: "Matched", statusKind: .ok) }
        }
    }
}

struct GalleryChips: View {
    @Binding var selection: String

    var body: some View {
        HStack(spacing: TrampMetrics.Space.s) {
            ForEach(["All", "Waiting", "Late"], id: \.self) { title in
                Chip(title: title, selected: selection == title) { selection = title }
            }
            Chip(title: "November", trailingIcon: .chevronDown)
        }
    }
}

struct GalleryChecks: View {
    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 8) {
                    TrampIcon(name: .circleCheck, size: TrampMetrics.Size.iconSmall)
                    Text("4 of 4 details match the payment").font(TrampType.chip)
                }
                .foregroundColor(TrampColor.ok)
                .padding(.bottom, 4)
                DetailCheckRow(label: "Supplier", value: "Garage Nordique")
                DetailCheckRow(label: "Total", value: "€1,731.40")
                DetailCheckRow(label: "Date", value: "29 Oct", verdict: .differ(read: "28 Oct"))
                DetailCheckRow(label: "Reference", value: "GN-0937", verdict: .missing, showsSeparator: false)
            }
        }
    }
}

struct GalleryApproval: View {
    var body: some View {
        ApprovalSteps(steps: [
            .init(id: "1", name: "Camille Lefèvre", detail: "Centre manager · approves now", state: .now, tag: "You"),
            .init(id: "2", name: "Marc Dumont-Vanderstraeten", detail: "Parent finance · bills of €500 and more",
                  state: .next, tag: "Next"),
            .init(id: "3", name: "Payment from BNP 2204", detail: "After both approvals", state: .payment),
        ])
    }
}

struct GalleryRings: View {
    var body: some View {
        HStack(alignment: .center, spacing: TrampMetrics.Space.l) {
            MonthRing(percent: 94, label: "Centre Aurore · November", caption: "60 of 64 payments have an invoice")
            Spacer(minLength: 0)
            VStack(spacing: 8) {
                MonthRing(percent: 71, size: .small)
                MonthRing(percent: nil, size: .small)
            }
        }
    }
}
