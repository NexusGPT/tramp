import SwiftUI

/// The top bar of the camera card (mockup `.gbar.top .hc`): who was paid, when, from which account,
/// how much, and the state. A 40-character supplier name wraps to two lines; the amount never shrinks.
struct PaymentCardHeader: View {
    let movement: GetMovementResponse

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        GlassBar {
            if typeSize.isAccessibilitySize {
                // Large text: the amount moves under the name, so neither is ever cut.
                VStack(alignment: .leading, spacing: 4) { names; amount }
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(spacing: 10) {
                    Orb(initials: Orb.initials(of: movement.counterparty), tone: .forName(movement.counterparty),
                        size: TrampMetrics.Size.orbSmall)
                    names.frame(maxWidth: .infinity, alignment: .leading)
                    amount.fixedSize()
                }
            }
        }
    }

    private var names: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(movement.counterparty)
                .font(TrampType.rowTitle).foregroundColor(PaymentStyle.onGlass)
                .lineLimit(2).fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier(A11yID.Payment.cardSupplier)
            Text(PaymentWording.paidLine(movement))
                .font(TrampType.rowDetail).foregroundColor(PaymentStyle.onGlassMuted).lineLimit(1)
        }
    }

    private var amount: some View {
        let state = PaymentWording.stateLine(movement)
        return VStack(alignment: typeSize.isAccessibilitySize ? .leading : .trailing, spacing: 2) {
            MoneyText(cents: movement.amount.cents,
                      font: TrampFont.font(18, .semibold, relativeTo: .title3),
                      color: PaymentStyle.onGlass, centsScale: 0.6, baseSize: 18)
                .environment(\.colorScheme, .dark) // the dimmed cents sit on dark glass in both themes
                .accessibilityIdentifier(A11yID.Payment.cardAmount)
            Text(state.text)
                .font(TrampFont.font(11, .regular, relativeTo: .caption2))
                .foregroundColor(PaymentStyle.tone(state.tone)).lineLimit(1)
                .accessibilityIdentifier(A11yID.Payment.cardState)
        }
    }
}

/// The bottom bar of the camera card (mockup `.gbar.bot .ctl2`): pick a file, the shutter, no document.
struct PaymentCameraControls: View {
    let canShoot: Bool
    let uploading: Bool
    let busy: Bool
    let onPickFile: () -> Void
    let onShutter: () -> Void
    let onNoDocument: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        GlassBar {
            HStack(spacing: 30) {
                side(.folderOpen, PaymentWording.pickFile, onPickFile)
                shutter
                side(.fileQuestion, PaymentWording.noDocument, onNoDocument)
            }
            .frame(maxWidth: .infinity)
        }
    }

    private var shutter: some View {
        Button(action: onShutter) {
            ZStack {
                Circle().fill(Color.white).frame(width: 64, height: 64)
                if uploading { ProgressView().tint(TrampColor.ink) }
            }
            .overlay(ring)
            .frame(width: 76, height: 76)
            .contentShape(Circle())
        }
        .buttonStyle(TrampPressStyle())
        .disabled(!canShoot || busy)
        .opacity(canShoot ? 1 : 0.4)
        .accessibilityLabel(uploading ? "Sending the photo" : "Take the photo")
        .accessibilityIdentifier(A11yID.Payment.shutter)
    }

    /// Light: a soft 3-point halo. Dark: a 4-point gap then a 2-point light ring (drawing lines 338, 908).
    @ViewBuilder private var ring: some View {
        if scheme == .dark {
            Circle().strokeBorder(Color.white.opacity(0.45), lineWidth: 2).frame(width: 76, height: 76)
        } else {
            Circle().strokeBorder(Color.white.opacity(0.25), lineWidth: 3).frame(width: 70, height: 70)
        }
    }

    private func side(_ icon: TrampIconName, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            TrampIcon(name: icon, size: TrampMetrics.Size.iconSmall)
                .foregroundColor(PaymentStyle.onGlass)
                .frame(width: 44, height: 44)
                .background(Circle().fill(PaymentStyle.sideButton))
                .contentShape(Circle())
        }
        .buttonStyle(TrampPressStyle())
        .disabled(busy)
        .accessibilityLabel(label)
    }
}

/// One corner of the aiming frame (mockup `.bk`): two 30-point arms with a 12-point round corner.
struct AimCorner: Shape {
    enum Corner { case topLeft, topRight, bottomLeft, bottomRight }
    let corner: Corner

    func path(in r: CGRect) -> Path {
        var p = Path()
        let k: CGFloat = 12
        p.move(to: CGPoint(x: 0, y: r.height))
        p.addLine(to: CGPoint(x: 0, y: k))
        p.addQuadCurve(to: CGPoint(x: k, y: 0), control: .zero)
        p.addLine(to: CGPoint(x: r.width, y: 0))
        let flipX = corner == .topRight || corner == .bottomRight
        let flipY = corner == .bottomLeft || corner == .bottomRight
        let t = CGAffineTransform(translationX: flipX ? r.width : 0, y: flipY ? r.height : 0)
            .scaledBy(x: flipX ? -1 : 1, y: flipY ? -1 : 1)
        return p.applying(t)
    }
}
