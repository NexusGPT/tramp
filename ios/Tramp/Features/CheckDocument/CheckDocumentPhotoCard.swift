import SwiftUI
import UIKit

/// The photo just taken, full card, with the payment on a dark glass bar at the top and the four
/// read details on one at the bottom (mockup `#zs3`, `.dcard.pho.taken` and `.gbar`).
struct CheckDocumentPhotoCard: View {
    let content: CheckDocumentContent
    let photo: Data?
    /// The drawn 560 points (less with the pill); nil at accessibility text sizes, where the card grows
    /// with its words and keeps a strip of the photo between the two bars.
    let height: CGFloat?
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: TrampMetrics.Radius.hero, style: .continuous)
        ZStack {
            DocumentPhoto(photo: photo)
            VStack(spacing: 0) {
                PhotoGlassBar { PaymentHeader(content: content, orbScheme: scheme) }
                Spacer(minLength: height == nil ? 160 : TrampMetrics.Space.m)
                PhotoGlassBar { CheckDocumentReadDetails(content: content) }
            }
            .padding(10)
        }
        .frame(maxWidth: .infinity)
        .frame(height: height)
        .clipShape(shape)
        .shadow(color: Color(trampHex: "10182814"), radius: 20, y: 16)
    }
}

/// The document photo once its bytes arrived, else the table grey (the card keeps its shape).
private struct DocumentPhoto: View {
    let photo: Data?

    var body: some View {
        Color(trampHex: "2B2D30")
            .overlay {
                if let photo, let image = UIImage(data: photo) {
                    Image(uiImage: image).resizable().scaledToFill()
                }
            }
            .clipped()
            .accessibilityElement()
            .accessibilityLabel("Photo of the document")
            .accessibilityAddTraits(.isImage)
    }
}

/// A dark frosted bar over the photo (`.gbar`): readable on any picture, in both themes.
private struct PhotoGlassBar<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 22, style: .continuous)
        content()
            .padding(.horizontal, TrampMetrics.Space.m)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(shape.fill(Color(trampHex: "0A0C10B8")))
            .background(shape.fill(.ultraThinMaterial))
            .clipShape(shape)
            .environment(\.colorScheme, .dark)
    }
}

/// Supplier, payment date and account, amount, and the verdict word (`.hc` in the drawing).
private struct PaymentHeader: View {
    let content: CheckDocumentContent
    /// The orb keeps the screen's own theme (a light orb in light mode), as drawn.
    let orbScheme: ColorScheme
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let large = typeSize.isAccessibilitySize
        let layout = large ? AnyLayout(VStackLayout(alignment: .leading, spacing: TrampMetrics.Space.s))
                           : AnyLayout(HStackLayout(spacing: 10))
        return layout {
            Orb(initials: Orb.initials(of: content.supplierName), tone: .forName(content.supplierName),
                size: TrampMetrics.Size.orbSmall)
                .environment(\.colorScheme, orbScheme)
            VStack(alignment: .leading, spacing: 2) {
                Text(content.supplierName).font(TrampType.rowTitle).foregroundColor(TrampColor.text)
                    .lineLimit(large ? nil : 2)
                Text(content.paidLine).font(TrampType.rowDetail).foregroundColor(TrampColor.muted)
                    .lineLimit(large ? nil : 1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: large ? .leading : .trailing, spacing: 2) {
                MoneyText(cents: content.amountCents, font: TrampFont.font(18, .semibold, relativeTo: .title3),
                          centsScale: 0.6, baseSize: 18)
                Text(content.status).font(TrampFont.font(11, .regular, relativeTo: .caption2))
                    .foregroundColor(content.tone.color).lineLimit(large ? nil : 1)
            }
            .fixedSize(horizontal: !large, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}
