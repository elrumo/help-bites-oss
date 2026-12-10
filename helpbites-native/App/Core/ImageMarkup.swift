#if os(iOS)
import ImageIO
import PencilKit
import SwiftUI

/// Draws on a picture with PencilKit: the system tool picker (pen, marker, pencil, eraser, lasso, ruler, colours, undo)
/// over the image, with a finger or Apple Pencil, pinch to zoom. Done writes the picture with the drawing into `file`,
/// a copy this view's owner made, and calls `onSave` with it, then `onClose`; Cancel only calls `onClose`.
/// Compiled into the app and the share extension.
struct ImageMarkupView: UIViewControllerRepresentable {
  let file: URL
  let onSave: (URL) -> Void
  let onClose: () -> Void

  func makeUIViewController(context: Context) -> UINavigationController {
    UINavigationController(rootViewController: ImageMarkupController(file: file, onSave: onSave, onClose: onClose))
  }

  func updateUIViewController(_ controller: UINavigationController, context: Context) {}
}

final class ImageMarkupController: UIViewController, PKCanvasViewDelegate {
  private let file: URL
  private let onSave: (URL) -> Void
  private let onClose: () -> Void
  private let canvas = PKCanvasView()
  private let imageView = UIImageView()
  private let toolPicker = PKToolPicker()
  private var picture: UIImage?
  /// The size the picture is drawn at in the canvas (zoom 1): the drawing's coordinates are in it.
  private var fitted = CGSize.zero

  /// Decoded no larger than this on its long side, so a 48 MP photo stays inside the share extension's memory.
  private static let maxPixels = 4096

  init(file: URL, onSave: @escaping (URL) -> Void, onClose: @escaping () -> Void) {
    self.file = file
    self.onSave = onSave
    self.onClose = onClose
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { nil }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
    title = String(localized: "Mark up")
    navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .cancel, primaryAction: UIAction { [weak self] _ in self?.onClose() })
    navigationItem.rightBarButtonItem = UIBarButtonItem(systemItem: .done, primaryAction: UIAction { [weak self] _ in self?.finish() })

    picture = Self.load(file)
    imageView.image = picture
    imageView.contentMode = .scaleToFill
    canvas.backgroundColor = .clear
    canvas.isOpaque = false
    canvas.drawingPolicy = .anyInput
    canvas.minimumZoomScale = 1
    canvas.maximumZoomScale = 5
    canvas.delegate = self
    canvas.contentInsetAdjustmentBehavior = .never
    canvas.insertSubview(imageView, at: 0)
    canvas.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(canvas)
    NSLayoutConstraint.activate([
      canvas.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      canvas.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      canvas.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
      canvas.bottomAnchor.constraint(equalTo: view.bottomAnchor)
    ])
    toolPicker.addObserver(canvas)
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    toolPicker.setVisible(true, forFirstResponder: canvas)
    canvas.becomeFirstResponder()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    guard let picture, fitted == .zero, canvas.bounds.width > 0 else { return }
    // The picture fits the width (a tall one scrolls), drawn once: the strokes are kept in its coordinates.
    let width = canvas.bounds.width
    fitted = CGSize(width: width, height: (width * picture.size.height / max(picture.size.width, 1)).rounded())
    imageView.frame = CGRect(origin: .zero, size: fitted)
    canvas.contentSize = fitted
    centre()
  }

  func scrollViewDidZoom(_ scrollView: UIScrollView) {
    imageView.frame = CGRect(origin: .zero, size: CGSize(width: fitted.width * scrollView.zoomScale, height: fitted.height * scrollView.zoomScale))
    centre()
  }

  /// A short picture sits in the middle of the screen rather than at its top.
  private func centre() {
    let spare = canvas.bounds.height - canvas.contentSize.height
    canvas.contentInset.top = max(0, spare / 2)
  }

  /// The picture at its own size with the drawing on top, written over `file` (JPEG stays JPEG, the rest becomes PNG).
  private func finish() {
    guard let picture, fitted.width > 0, !canvas.drawing.strokes.isEmpty else { onClose(); return }
    let scale = picture.size.width / fitted.width
    let ink = canvas.drawing.image(from: CGRect(origin: .zero, size: fitted), scale: scale)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let merged = UIGraphicsImageRenderer(size: picture.size, format: format).image { _ in
      picture.draw(in: CGRect(origin: .zero, size: picture.size))
      ink.draw(in: CGRect(origin: .zero, size: picture.size))
    }
    let jpeg = ["jpg", "jpeg"].contains(file.pathExtension.lowercased())
    guard let data = jpeg ? merged.jpegData(compressionQuality: 0.9) : merged.pngData(), (try? data.write(to: file, options: .atomic)) != nil else { onClose(); return }
    onSave(file)
    onClose()
  }

  private static func load(_ file: URL) -> UIImage? {
    guard let source = CGImageSourceCreateWithURL(file as CFURL, nil) else { return nil }
    let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: maxPixels]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary).map { UIImage(cgImage: $0, scale: 1, orientation: .up) }
  }
}

/// A picture on its way to markup: its address on the server, or on this device, copied to a file the editor may change.
struct MarkupJob: Identifiable {
  let id = UUID()
  let file: URL

  /// Copies the picture at `source` (a file or a web address) into the temporary folder, keeping its extension.
  static func make(from source: URL, ext: String) async throws -> MarkupJob {
    let data = source.isFileURL ? try Data(contentsOf: source) : try await URLSession.shared.data(from: source).0
    let file = FileManager.default.temporaryDirectory.appending(path: "markup-\(UUID().uuidString.lowercased()).\(ext.isEmpty ? "png" : ext)")
    try data.write(to: file, options: .atomic)
    return MarkupJob(file: file)
  }

  func discard() { try? FileManager.default.removeItem(at: file) }

  /// Pictures the editor can draw on and write back (not GIF, SVG or video).
  static func canMark(mime: String) -> Bool { mime.hasPrefix("image/") && !mime.hasSuffix("gif") && !mime.hasSuffix("svg+xml") }
}
#endif
