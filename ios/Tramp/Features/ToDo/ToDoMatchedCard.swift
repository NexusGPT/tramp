import SwiftUI

/// The frosted card "60 of 64 payments matched. 4 need you." (mockup `.v1 .hero`): the sentence, the
/// paper-and-check drawing, a bar of the open payments (red = late, amber = waiting) and the month.
struct ToDoMatchedCard: View {
    let share: MatchedShare
    let lateCount: Int
    let action: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    /// The foot sits on one line; at accessibility text sizes its two parts stack.
    private var footLayout: AnyLayout {
        typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout())
    }

    var body: some View {
        let line = ToDoText.matchedLine(share)
        let foot = ToDoText.matchedFoot(share)
        Button(action: action) {
            GlassCard(cornerRadius: 28, padding: 20) {
                VStack(alignment: .leading, spacing: 0) {
                    (Text(line.lead + (line.need.isEmpty ? "" : " ")).foregroundColor(TrampColor.text)
                        + Text(line.need).foregroundColor(TrampColor.cyanText))
                        .font(TrampFont.font(15.2, .medium, relativeTo: .headline))
                        .lineSpacing(3)
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: 200, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, minHeight: 74, alignment: .topLeading)
                        .overlay(alignment: .topTrailing) { ToDoPaperDrawing().offset(x: 14, y: -16) }
                    bar.padding(.top, 14)
                    footLayout {
                        (Text(foot.figure).font(TrampFont.font(11.4, .semibold, relativeTo: .caption))
                            .foregroundColor(TrampColor.text)
                            + Text(foot.figure.isEmpty ? foot.words : " " + foot.words))
                        if !typeSize.isAccessibilitySize { Spacer(minLength: 8) }
                        Text(foot.period)
                    }
                    .font(TrampFont.font(11.4, .regular, relativeTo: .caption))
                    .foregroundColor(TrampColor.muted)
                    .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                    .padding(.top, 13)
                }
            }
        }
        .buttonStyle(TrampPressStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(line.lead) \(line.need) \(foot.figure) \(foot.words), \(ToDoText.monthName(share.month))")
        .accessibilityAddTraits(.isButton)
        .accessibilityIdentifier(ToDoID.matched)
    }

    /// The matched part, then one segment per open payment (at most eight): late first, then waiting.
    private var bar: some View {
        let open = max(0, share.total - share.matched)
        let late = min(lateCount, open, 8)
        let waiting = min(open - late, 8 - late)
        return GeometryReader { geo in
            HStack(spacing: 5) {
                RoundedRectangle(cornerRadius: 7, style: .continuous)
                    .fill(LinearGradient(colors: [TrampColor.cyanDeep, TrampColor.cyan], startPoint: .leading, endPoint: .trailing))
                    .shadow(color: TrampColor.cyan.opacity(0.45), radius: 9)
                    .frame(width: share.total == 0 ? 0 : open == 0 ? geo.size.width : geo.size.width * 0.58)
                ForEach(0..<(open == 0 ? 0 : 8), id: \.self) { i in
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(i < late ? TrampColor.red : i < late + waiting ? TrampColor.wait : TrampColor.track)
                }
            }
        }
        .frame(height: 22)
        .accessibilityHidden(true)
    }
}

/// The small drawing of the matched card: a dark sheet, a white invoice and a cyan check (mockup `.obj`).
struct ToDoPaperDrawing: View {
    var body: some View {
        ZStack(alignment: .topLeading) {
            Ellipse().fill(TrampColor.cyan.opacity(0.18)).frame(width: 82, height: 13).offset(x: 31, y: 75)
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .fill(LinearGradient(colors: [Color(trampHex: "2A3340"), Color(trampHex: "151A21")], startPoint: .top, endPoint: .bottom))
                .frame(width: 49, height: 61).rotationEffect(.degrees(-14)).offset(x: 46, y: 20)
            ZStack(alignment: .topLeading) {
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(LinearGradient(colors: [.white, Color(trampHex: "B9C6D4")], startPoint: .topLeading, endPoint: .bottomTrailing))
                Capsule().fill(Color(trampHex: "C5D0DB")).frame(width: 24, height: 4).offset(x: 8, y: 11)
                Capsule().fill(Color(trampHex: "D5DDE5")).frame(width: 31, height: 4).offset(x: 8, y: 20)
                Capsule().fill(TrampColor.ink).frame(width: 31, height: 8).offset(x: 8, y: 44)
            }
            .frame(width: 47, height: 61).rotationEffect(.degrees(6)).offset(x: 58, y: 14)
            Circle()
                .fill(LinearGradient(colors: [Color(trampHex: "D8FAFF"), TrampColor.cyan, Color(trampHex: "139FC2")],
                                     startPoint: .topLeading, endPoint: .bottomTrailing))
                .frame(width: 38, height: 38).offset(x: 30, y: 36)
            TrampIcon(name: .check, size: 22).foregroundColor(TrampColor.ink).offset(x: 38, y: 44)
        }
        .frame(width: 118, height: 93, alignment: .topLeading)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
