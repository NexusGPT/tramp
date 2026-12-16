import SwiftUI

/// What the payments share, one tile each, a check and "Same" (mockup `.same`).
struct PaidTwiceSame: View {
    let fields: [DuplicateViewSharedFieldsItem]
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let count = typeSize.isAccessibilitySize ? 1 : (fields.count == 4 ? 2 : max(min(fields.count, 3), 1))
        let columns = Array(repeating: GridItem(.flexible(), spacing: TrampMetrics.Space.s, alignment: .top), count: count)
        LazyVGrid(columns: columns, spacing: TrampMetrics.Space.s) {
            ForEach(fields, id: \.self) { field in
                TrampCard(cornerRadius: 16, padding: 0) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(PaidTwiceCopy.fieldName(field)).font(TrampType.rowDetail).foregroundColor(TrampColor.muted)
                            .lineLimit(1).minimumScaleFactor(0.85)
                        HStack(spacing: 6) {
                            TrampIcon(name: .check, size: 10).foregroundColor(PaidTwiceTint.ok)
                                .frame(width: 16, height: 16).background(Circle().fill(PaidTwiceTint.okBackground))
                            Text(PaidTwiceCopy.same).font(TrampFont.font(13, .medium, relativeTo: .subheadline))
                                .foregroundColor(TrampColor.text)
                        }
                    }
                    .padding(.horizontal, TrampMetrics.Space.m)
                    .padding(.vertical, 10)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(PaidTwiceCopy.fieldName(field)): same")
                .accessibilityIdentifier(PaidTwiceID.same)
            }
        }
    }
}
