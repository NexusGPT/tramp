import SwiftUI

/// The camera card (mockup `.dcard.pho`, 470 high): the viewfinder under two frosted bars. The top bar
/// says which payment the document is for; the bottom bar holds the shutter and its two alternatives.
struct PaymentCameraCard: View {
    let movement: GetMovementResponse
    let feed: CameraFeed
    let camera: CameraController?
    let uploading: Bool
    let busy: Bool
    let onPickFile: () -> Void
    let onShutter: () -> Void
    let onNoDocument: () -> Void
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: TrampMetrics.Radius.hero, style: .continuous)
        ZStack {
            viewfinder
            if feed.canShoot { AimGuides(found: isFixture) }
            VStack(spacing: 0) {
                PaymentCardHeader(movement: movement)
                Spacer(minLength: 0)
                PaymentCameraControls(canShoot: feed.canShoot, uploading: uploading, busy: busy,
                                      onPickFile: onPickFile, onShutter: onShutter, onNoDocument: onNoDocument)
            }
            .padding(10)
        }
        .frame(maxWidth: .infinity)
        .frame(height: PaymentStyle.cardHeight)
        .background(PaymentStyle.photoGround)
        .clipShape(shape)
        .shadow(color: .black.opacity(scheme == .dark ? 0.45 : 0.08), radius: 20, y: 16)
    }

    private var isFixture: Bool {
        if case .fixture = feed { return true }
        return false
    }

    @ViewBuilder private var viewfinder: some View {
        switch feed {
        case .fixture(let aim, _):
            Color.clear.overlay(Image(uiImage: aim).resizable().scaledToFill())
                .clipped().accessibilityHidden(true)
        case .live:
            if let camera { CameraPreview(session: camera.session).accessibilityHidden(true) }
        case .asking, .refused, .unavailable:
            NoCameraNotice(feed: feed, onPickFile: onPickFile)
        }
    }
}

/// The aiming frame over the picture: four cyan corners, the scan line and, when an invoice is in
/// view, the "Invoice found · hold still" pill (drawing positions, scaled with the card).
private struct AimGuides: View {
    let found: Bool

    var body: some View {
        GeometryReader { g in
            let sx = g.size.width / 346, sy = g.size.height / 470
            ZStack(alignment: .topLeading) {
                corner(.topLeft).offset(x: 58 * sx, y: 96 * sy)
                corner(.topRight).offset(x: g.size.width - 52 * sx - 30, y: 86 * sy)
                corner(.bottomLeft).offset(x: 64 * sx, y: g.size.height - 118 * sy - 30)
                corner(.bottomRight).offset(x: g.size.width - 46 * sx - 30, y: g.size.height - 126 * sy - 30)
                LinearGradient(colors: [.clear, TrampColor.cyan, .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: g.size.width - 60, height: 2)
                    .shadow(color: TrampColor.cyan.opacity(0.55), radius: 7)
                    .shadow(color: TrampColor.cyan.opacity(0.35), radius: 3)
                    .offset(x: 30, y: g.size.height / 2)
                pill.frame(width: g.size.width).offset(y: 84 * sy)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(!found)
    }

    private func corner(_ c: AimCorner.Corner) -> some View {
        AimCorner(corner: c)
            .stroke(TrampColor.cyan, style: StrokeStyle(lineWidth: 3, lineCap: .round))
            .frame(width: 30, height: 30)
            .shadow(color: TrampColor.cyan.opacity(0.8), radius: 3)
    }

    private var pill: some View {
        HStack(spacing: 6) {
            if found { Circle().fill(PaymentStyle.foundDot).frame(width: 7, height: 7) }
            Text(found ? "Invoice found · hold still" : "Aim at the invoice")
                .font(TrampType.rowDetail).foregroundColor(PaymentStyle.onGlass).lineLimit(1)
        }
        .padding(.horizontal, 12).padding(.vertical, 6)
        .background(Capsule().fill(PaymentStyle.glassTint))
        .background(Capsule().fill(.ultraThinMaterial).environment(\.colorScheme, .dark))
        .clipShape(Capsule())
    }
}

/// No picture to aim with: the camera is refused, still being asked, or absent. The file pick stays.
private struct NoCameraNotice: View {
    let feed: CameraFeed
    let onPickFile: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            TrampIcon(name: .camera, size: 24).foregroundColor(PaymentStyle.onGlassMuted)
            Text(message)
                .font(TrampType.body).foregroundColor(PaymentStyle.onGlass)
                .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            if feed != .asking {
                Button(action: onPickFile) {
                    Label { Text(PaymentWording.pickFile) } icon: { TrampIcon(name: .folderOpen, size: 16) }
                        .font(TrampType.rowTitle).foregroundColor(TrampColor.ink)
                        .padding(.horizontal, 18).frame(minHeight: 44)
                        .background(Capsule().fill(TrampColor.cyan))
                }
                .buttonStyle(TrampPressStyle())
                .accessibilityIdentifier(PaymentA11y.noCameraPickFile)
            }
        }
        .padding(.horizontal, 40)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(PaymentA11y.noCamera)
    }

    private var message: String {
        switch feed {
        case .refused: return "Camera access is off for tramp. Pick a file, or allow the camera in Settings."
        case .asking: return "tramp asks to use the camera, to photograph the invoice."
        default: return "This device has no camera. Pick a photo or a PDF of the invoice."
        }
    }
}
