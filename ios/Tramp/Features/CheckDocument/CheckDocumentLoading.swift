import SwiftUI

/// While the check loads: the photo card's own shape (the two dark bars on the table grey) with
/// placeholder lines, so the first frame already reads as this screen, never as a lone word.
struct CheckDocumentLoading: View {
    let height: CGFloat?

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: TrampMetrics.Radius.hero, style: .continuous)
        VStack(spacing: 0) {
            bar(lines: [0.55, 0.35], height: 56)
            Spacer(minLength: height == nil ? 160 : TrampMetrics.Space.m)
            bar(lines: [0.6, 0.9, 0.7, 0.8, 0.5], height: 206)
        }
        .padding(10)
        .frame(maxWidth: .infinity)
        .frame(height: height ?? 520)
        .background(shape.fill(Color(trampHex: "2B2D30")))
        .clipShape(shape)
        .padding(.top, 14)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Reading the document")
        .accessibilityIdentifier(CheckDocumentID.loading)
    }

    private func bar(lines: [CGFloat], height: CGFloat) -> some View {
        let shape = RoundedRectangle(cornerRadius: 22, style: .continuous)
        return VStack(alignment: .leading, spacing: 14) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, width in
                GeometryReader { geo in
                    Capsule().fill(Color.white.opacity(0.12)).frame(width: geo.size.width * width, height: 10)
                }
                .frame(height: 10)
            }
        }
        .padding(.horizontal, TrampMetrics.Space.m)
        .padding(.vertical, 16)
        .frame(maxWidth: .infinity, minHeight: height, alignment: .topLeading)
        .background(shape.fill(Color(trampHex: "0A0C10B8")))
    }
}

private struct CheckDocumentFilesKey: EnvironmentKey {
    static let defaultValue: URLSession = .shared
}

extension EnvironmentValues {
    /// Where Check the document fetches the photo's signed link: the shared session in the app,
    /// a stubbed one in tests (the link carries its own signature, so no session token is sent).
    var checkDocumentFiles: URLSession {
        get { self[CheckDocumentFilesKey.self] }
        set { self[CheckDocumentFilesKey.self] = newValue }
    }
}
