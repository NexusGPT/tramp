import AVFoundation
import SwiftUI
import UIKit

/// What the viewfinder shows and where the shutter's photo comes from.
enum CameraFeed: Equatable {
    /// Test builds only: a still of the invoice in the viewfinder, and fixed photo bytes from the shutter.
    case fixture(aim: UIImage, shot: Data)
    /// The back camera, allowed by the person.
    case live
    /// Camera access not decided yet: the system asks when the screen opens.
    case asking
    /// Camera access refused or restricted: the file pick is the way in.
    case refused
    /// No camera on this device (the simulator): the file pick is the way in.
    case unavailable

    var canShoot: Bool {
        switch self {
        case .fixture, .live: return true
        case .asking, .refused, .unavailable: return false
        }
    }

    /// The feed this launch gets: the test fixture, else the camera's permission state.
    static func resolve() -> CameraFeed {
        #if DEBUG
        if let fixture = PaymentFixture.fromLaunch() { return fixture }
        #endif
        guard AVCaptureDevice.default(for: .video) != nil else { return .unavailable }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: return .live
        case .notDetermined: return .asking
        default: return .refused
        }
    }

    /// Asks the system once; the answer decides between the live camera and the file pick.
    static func request() async -> CameraFeed {
        await AVCaptureDevice.requestAccess(for: .video) ? .live : .refused
    }
}

/// The back camera: one session, one photo output. Runs on its own queue, never on the main thread.
final class CameraController: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
    let session = AVCaptureSession()
    private let output = AVCapturePhotoOutput()
    private let queue = DispatchQueue(label: "tramp.payment.camera")
    private var configured = false
    private var pending: CheckedContinuation<Data, Error>?

    struct NoPhoto: Error {}

    func start() {
        queue.async { [self] in
            if !configured { configure() }
            if configured && !session.isRunning { session.startRunning() }
        }
    }

    func stop() {
        queue.async { [self] in if session.isRunning { session.stopRunning() } }
    }

    /// One JPEG photo, its bytes exactly as the camera wrote them.
    func capture() async throws -> Data {
        try await withCheckedThrowingContinuation { cont in
            queue.async { [self] in
                guard configured, pending == nil else { return cont.resume(throwing: NoPhoto()) }
                pending = cont
                output.capturePhoto(with: AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg]),
                                    delegate: self)
            }
        }
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        queue.async { [self] in
            let cont = pending
            pending = nil
            if let data = photo.fileDataRepresentation(), error == nil { cont?.resume(returning: data) }
            else { cont?.resume(throwing: error ?? NoPhoto()) }
        }
    }

    private func configure() {
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
              let input = try? AVCaptureDeviceInput(device: device) else { return }
        session.beginConfiguration()
        session.sessionPreset = .photo
        if session.canAddInput(input) { session.addInput(input) }
        if session.canAddOutput(output) { session.addOutput(output) }
        session.commitConfiguration()
        configured = true
    }
}

/// The live picture of the back camera, filling its frame.
struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var preview: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.preview.session = session
        view.preview.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) {}
}
