import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// The system camera for a bill photo; on a device without a camera (the simulator) it opens the
/// photo library. It hands back a JPEG, or nil when the person cancels.
struct BillsCamera: UIViewControllerRepresentable {
    let onDone: (BillsModel.Picked?) -> Void

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = UIImagePickerController.isSourceTypeAvailable(.camera) ? .camera : .photoLibrary
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onDone: onDone) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let onDone: (BillsModel.Picked?) -> Void
        init(onDone: @escaping (BillsModel.Picked?) -> Void) { self.onDone = onDone }

        func imagePickerController(_ picker: UIImagePickerController,
                                   didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            let image = info[.originalImage] as? UIImage
            onDone(image?.jpegData(compressionQuality: 0.8).map {
                BillsModel.Picked(fileName: "bill-photo.jpg", contentType: .imageJpeg, data: $0, source: .photo)
            })
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { onDone(nil) }
    }
}

enum BillsFiles {
    /// The file kinds the contract accepts for a bill (AddBillBodyFileContentType).
    static let allowed: [UTType] = [.pdf, .jpeg, .png]

    /// Reads a picked file inside its security scope; nil for a kind the contract does not take.
    static func read(_ url: URL) -> BillsModel.Picked? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else { return nil }
        let type: AddBillBodyFileContentType
        switch url.pathExtension.lowercased() {
        case "pdf": type = .applicationPdf
        case "png": type = .imagePng
        case "jpg", "jpeg": type = .imageJpeg
        default: return nil
        }
        return BillsModel.Picked(fileName: url.lastPathComponent, contentType: type, data: data, source: .upload)
    }
}
