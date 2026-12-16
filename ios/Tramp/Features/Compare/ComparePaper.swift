import SwiftUI

/// The document as tramp read it (mockup `.paper3`, lines 698-709): a white sheet, tilted 1.2°, each
/// read value ringed green (equal) or red (differs) with its numbered pin. The sheet stays paper-white
/// in dark mode (#F3F5F8), so its ink is fixed, never a theme token.
struct ComparePaper: View {
    let sheet: CompareSheet

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                PaperValue(text: sheet.paperSupplier, detail: sheet.detail(.supplier), size: 14, weight: .semibold)
                    .layoutPriority(1)
                Spacer(minLength: 12)
                VStack(alignment: .trailing, spacing: 10) {
                    Text(CompareText.invoice).font(TrampFont.font(10, .regular, relativeTo: .caption2))
                        .foregroundColor(PaperInk.faint)
                    PaperValue(text: sheet.paperReference, detail: sheet.detail(.reference), size: 12, weight: .medium)
                }
                .padding(.trailing, 6)
            }
            .padding(.bottom, 16)
            PaperLine(fraction: 0.72)
            PaperLine(fraction: 0.54)
            HStack {
                Text(CompareText.date).font(TrampFont.font(12, .regular, relativeTo: .caption)).foregroundColor(PaperInk.soft)
                Spacer()
                PaperValue(text: sheet.paperDate, detail: sheet.detail(.date), size: 12, weight: .medium)
            }
            .padding(.top, 12)
            HStack {
                Text(CompareText.total).font(TrampFont.font(12, .regular, relativeTo: .caption)).foregroundColor(PaperInk.soft)
                Spacer()
                PaperValue(text: sheet.paperTotalCents.map { EuroParts(cents: $0).full } ?? "Not found",
                           detail: sheet.detail(.total), size: 16, weight: .semibold)
            }
            .padding(.top, 12)
            .overlay(alignment: .top) {
                Line().stroke(PaperInk.rule, style: StrokeStyle(lineWidth: 1, dash: [4, 3])).frame(height: 1)
            }
            .padding(.top, 14)
        }
        .padding(.vertical, 22).padding(.horizontal, 20)
        .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(PaperInk.sheet))
        .shadow(color: Color(trampHex: "10182824"), radius: 30, y: 30)
        .shadow(color: Color(trampHex: "1018280F"), radius: 3, y: 2)
        .rotationEffect(.degrees(-1.2))
        // A picture of the printed page: its type grows only to xLarge; the list below carries the values.
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(CompareID.paper)
    }
}

/// The fixed ink of the paper sheet (it is a printed document in both themes).
enum PaperInk {
    static let sheet = Color.trampDynamic(light: "FFFFFF", dark: "F3F5F8")
    static let text = Color(trampHex: "10131A")
    static let soft = Color(trampHex: "5A6270")
    static let faint = Color(trampHex: "6B7280")
    static let line = Color(trampHex: "E3E7ED")
    static let rule = Color(trampHex: "D9DEE5")
    static let equal = Color(trampHex: "22C55E")
    static let differs = Color(trampHex: "FF5C6C")
}

/// One read value, ringed and pinned with its detail number.
private struct PaperValue: View {
    let text: String
    let detail: CompareSheet.Detail?
    let size: CGFloat
    let weight: TrampFont.Weight

    var body: some View {
        let ring = (detail?.equal ?? true) ? PaperInk.equal : PaperInk.differs
        Text(text)
            .font(TrampFont.font(size, weight, relativeTo: .subheadline))
            .foregroundColor(PaperInk.text)
            .lineLimit(2)
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(RoundedRectangle(cornerRadius: 7).fill(ring.opacity(0.09)))
            .overlay(RoundedRectangle(cornerRadius: 7).stroke(ring, lineWidth: 2))
            .overlay(alignment: .topTrailing) {
                if let detail {
                    Text("\(detail.pin)").font(TrampFont.font(10, .semibold, relativeTo: .caption2))
                        .dynamicTypeSize(...DynamicTypeSize.large)
                        .foregroundColor(.white)
                        .frame(width: 20, height: 20).background(Circle().fill(ring))
                        .offset(x: 10, y: -10)
                        .accessibilityHidden(true)
                }
            }
            .accessibilityLabel(detail.map { "\(text), \($0.equal ? "matches" : "differs")" } ?? text)
    }
}

private struct PaperLine: View {
    let fraction: CGFloat
    var body: some View {
        GeometryReader { geo in
            RoundedRectangle(cornerRadius: 3).fill(PaperInk.line).frame(width: geo.size.width * fraction, height: 5)
        }
        .frame(height: 5).padding(.bottom, 8)
        .accessibilityHidden(true)
    }
}

private struct Line: Shape {
    func path(in rect: CGRect) -> Path {
        var p = Path(); p.move(to: .zero); p.addLine(to: CGPoint(x: rect.width, y: 0)); return p
    }
}
