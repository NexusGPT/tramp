import SwiftUI

/// Six boxes over one hidden field (mockup `.code`: 56 high, radius 16, gap 8, the next box ringed cyan).
/// The field is the iPhone's one-time-code field, so the code from the email fills itself in.
struct CodeBoxes: View {
    let code: String
    var wrong = false
    var disabled = false
    var focused: FocusState<Bool>.Binding
    var onChange: (String) -> Void

    var body: some View {
        HStack(spacing: TrampMetrics.Space.s) {
            ForEach(0..<SignInModel.codeDigits, id: \.self) { index in box(index) }
        }
        .accessibilityHidden(true)
        .overlay {
            TextField("", text: Binding(get: { code }, set: onChange))
                .textContentType(.oneTimeCode)
                .keyboardType(.numberPad)
                .focused(focused)
                .disabled(disabled)
                .foregroundColor(.clear).tint(.clear)
                .opacity(0.02)
                .accessibilityLabel(SignInWording.codeLabel)
                .accessibilityValue(code.isEmpty ? "empty" : code.map(String.init).joined(separator: " "))
                .accessibilityIdentifier(SignInID.code)
        }
        .contentShape(Rectangle())
        .onTapGesture { if !disabled { focused.wrappedValue = true } }
        .opacity(disabled ? 0.5 : 1)
    }

    private func box(_ index: Int) -> some View {
        let digits = Array(code)
        let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
        let isNext = index == digits.count && !disabled
        let ring: Color = wrong ? TrampColor.late : (isNext ? TrampColor.cyan : .clear)
        return Text(index < digits.count ? String(digits[index]) : " ")
            .font(SignInType.digit)
            .foregroundColor(TrampColor.text)
            .lineLimit(1).minimumScaleFactor(0.5)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(shape.fill(TrampColor.card))
            .trampCardShadow()
            .overlay(shape.strokeBorder(ring, lineWidth: 2))
    }
}
