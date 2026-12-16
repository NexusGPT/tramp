import SwiftUI

/// One read detail of a document against the payment (Check the document: "Total  €1,731.40 ✓";
/// Compare: "Date  28 Oct → 29 Oct"). The mark and the word both carry the verdict, never colour alone.
struct DetailCheckRow: View {
    enum Verdict: Equatable {
        case match
        /// The document says `read`; the payment expects the row's value.
        case differ(read: String)
        case missing
    }

    let label: String
    let value: String
    var verdict: Verdict = .match
    var showsSeparator = true

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(alignment: .center, spacing: TrampMetrics.Space.m))
        layout {
            Text(label).font(TrampFont.font(12.5, .regular, relativeTo: .subheadline)).foregroundColor(TrampColor.muted)
            if !typeSize.isAccessibilitySize { Spacer(minLength: TrampMetrics.Space.s) }
            // At accessibility sizes the read value, the expected value and the mark stack, so no value is cut.
            let values = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                : AnyLayout(HStackLayout(spacing: TrampMetrics.Space.s))
            values {
                if case let .differ(read) = verdict {
                    Text(read).strikethrough(true, color: TrampColor.muted).foregroundColor(TrampColor.muted)
                        .font(TrampFont.font(12.5, .regular, relativeTo: .subheadline))
                        .fixedSize(horizontal: false, vertical: true)
                }
                Text(value).font(TrampFont.font(12.5, .medium, relativeTo: .subheadline)).foregroundColor(TrampColor.text)
                    .fixedSize(horizontal: false, vertical: true)
                badge
            }
        }
        .padding(.vertical, 10)
        .frame(minHeight: TrampMetrics.minTap)
        .overlay(alignment: .bottom) {
            if showsSeparator { Rectangle().fill(TrampColor.separator).frame(height: 1) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText)
    }

    /// The verdict mark in the web look's tag colours (`.wl .tag.g` / `.tag.a`): a match on the done
    /// green ground, a differing or missing detail on the waiting amber ground. Red stays for late only.
    /// The theme follows the surface, so on the camera card (dark in both themes) the dark pair draws.
    private var badge: some View {
        let (icon, ink, ground): (TrampIconName, Color, Color) = {
            switch verdict {
            case .match: return (.check, TrampColor.ok, TrampColor.okGround)
            case .differ: return (.x, TrampColor.waitText, TrampColor.waitGround)
            case .missing: return (.minus, TrampColor.waitText, TrampColor.waitGround)
            }
        }()
        return TrampIcon(name: icon, size: 11)
            .foregroundColor(ink)
            .frame(width: 18, height: 18)
            .background(Circle().fill(ground))
    }

    private var accessibilityText: String {
        switch verdict {
        case .match: return "\(label): \(value), matches"
        case let .differ(read): return "\(label): the document says \(read), the payment says \(value)"
        case .missing: return "\(label): \(value), not found on the document"
        }
    }
}
