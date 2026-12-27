import { emptyAST, parseSwift, type FileAST } from "./parser";

const SOURCE = `
struct CLLocationCoordinate2D {
  var latitude: Double = 0
  var longitude: Double = 0
}

struct MKCoordinateSpan {
  var latitudeDelta: Double = 0
  var longitudeDelta: Double = 0
}

struct MKCoordinateRegion {
  var center: CLLocationCoordinate2D
  var span: MKCoordinateSpan

  init() {
    center = CLLocationCoordinate2D(latitude: 0, longitude: 0)
    span = MKCoordinateSpan(latitudeDelta: 120, longitudeDelta: 120)
  }

  init(center: CLLocationCoordinate2D, span: MKCoordinateSpan) {
    self.center = center
    self.span = span
  }

  init(center: CLLocationCoordinate2D, latitudinalMeters: Double, longitudinalMeters: Double) {
    self.center = center
    self.span = MKCoordinateSpan(
      latitudeDelta: latitudinalMeters / 111320.0,
      longitudeDelta: longitudinalMeters / (111320.0 * max(0.01, cos(center.latitude * 3.141592653589793 / 180.0)))
    )
  }
}

struct MapCamera {
  var centerCoordinate: CLLocationCoordinate2D
  var distance: Double = 2000
  var heading: Double = 0
  var pitch: Double = 0
}

class CLLocation {
  var coordinate: CLLocationCoordinate2D
  var altitude: Double = 0
  var speed: Double = 0
  var course: Double = 0
  var horizontalAccuracy: Double = 5

  init(latitude: Double, longitude: Double) {
    coordinate = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
  }

  func distance(from other: CLLocation) -> Double {
    let r = 3.141592653589793 / 180.0
    let a = coordinate.latitude * r
    let b = other.coordinate.latitude * r
    let dLat = (b - a) / 2.0
    let dLon = (other.coordinate.longitude - coordinate.longitude) * r / 2.0
    let h = sin(dLat) * sin(dLat) + cos(a) * cos(b) * sin(dLon) * sin(dLon)
    return 2.0 * 6371000.0 * asin(min(1.0, sqrt(h)))
  }
}

struct CMTime {
  var seconds: Double = 0
  var timescale: Int = 600
  static let zero = CMTime(seconds: 0, preferredTimescale: 1)

  init(seconds: Double, preferredTimescale: Int) {
    self.seconds = seconds
    self.timescale = preferredTimescale
  }

  init(value: Int, timescale: Int) {
    self.seconds = Double(value) / Double(timescale)
    self.timescale = timescale
  }
}

class AVPlayerItem {
  var url: URL?
  init(url: URL) { self.url = url }
}

class AVPlayer {
  var url: URL?
  var rate: Float = 0
  var volume: Float = 1
  var isMuted: Bool = false
  var actionAtItemEnd: String = "pause"
  var position: Double = 0
  var jumps: Int = 0
  var loops: Bool = false
  var observer: Any?

  init() {}
  init(url: URL?) { self.url = url }
  init(playerItem: AVPlayerItem?) { self.url = playerItem?.url }

  func play() { rate = 1 }
  func pause() { rate = 0 }
  func seek(to time: CMTime) {
    position = time.seconds
    jumps += 1
  }
  func currentTime() -> CMTime { CMTime(seconds: position, preferredTimescale: 600) }
  func addPeriodicTimeObserver(forInterval interval: CMTime, queue: DispatchQueue?, using block: @escaping (CMTime) -> Void) -> Int {
    observer = block
    return 1
  }
  func removeTimeObserver(_ token: Any) { observer = nil }
  func replaceCurrentItem(with item: AVPlayerItem?) {
    url = item?.url
    position = 0
    jumps += 1
  }
}

class AVQueuePlayer: AVPlayer {}

class AVPlayerLooper {
  var player: AVQueuePlayer
  init(player: AVQueuePlayer, templateItem: AVPlayerItem) {
    self.player = player
    player.url = templateItem.url
    player.loops = true
  }
}

class AVPlayerViewController {
  var player: AVPlayer?
  var showsPlaybackControls: Bool = true
}

struct URLQueryItem {
  var name: String
  var value: String?
}

struct URLRequest {
  var url: URL?
  var httpMethod: String? = "GET"
  var httpBody: Data?
  var timeoutInterval: Double = 60
  var allHTTPHeaderFields: [String: String] = [:]

  init(url: URL) { self.url = url }
  init(url: URL, cachePolicy: String, timeoutInterval: Double) {
    self.url = url
    self.timeoutInterval = timeoutInterval
  }
  mutating func setValue(_ value: String?, forHTTPHeaderField field: String) { allHTTPHeaderFields[field] = value }
  mutating func addValue(_ value: String, forHTTPHeaderField field: String) { allHTTPHeaderFields[field] = value }
}

class WKWebView {
  var url: URL?
  var html: String?
  var allowsBackForwardNavigationGestures: Bool = false
  init() {}
  init(frame: CGRect) {}
  init(frame: CGRect, configuration: WKWebViewConfiguration) {}
  func load(_ request: URLRequest) { url = request.url }
  func loadHTMLString(_ text: String, baseURL: URL?) { html = text }
  func reload() {}
}

class WebPage {
  var url: URL?
  var html: String?
  var title: String = ""
  var isLoading: Bool = false
  init() {}
  func load(_ request: URLRequest) { url = request.url }
  func load(html text: String, baseURL: URL) { html = text }
  func reload() {}
}

class MKMapView {
  var region: MKCoordinateRegion = MKCoordinateRegion()
  var annotations: [MKPointAnnotation] = []
  var showsUserLocation: Bool = false
  init() {}
  init(frame: CGRect) {}
  func setRegion(_ next: MKCoordinateRegion, animated: Bool) { region = next }
  func addAnnotation(_ item: MKPointAnnotation) { annotations.append(item) }
  func addAnnotations(_ items: [MKPointAnnotation]) { annotations.append(contentsOf: items) }
  func removeAnnotations(_ items: [MKPointAnnotation]) { annotations = [] }
}

class MKPointAnnotation {
  var coordinate: CLLocationCoordinate2D = CLLocationCoordinate2D(latitude: 0, longitude: 0)
  var title: String?
  var subtitle: String?
}

struct PhotosPickerItem {
  var itemIdentifier: String?
  var supportedContentTypes: [String] = []
  func loadTransferable(type: Any.Type) async throws -> Any? { __photo(itemIdentifier, type) }
}

class UIView {
  var backgroundColor: UIColor?
  var subviews: [Any] = []
  init() {}
  init(frame: CGRect) {}
  func addSubview(_ view: Any) { subviews.append(view) }
}

class UIViewController {
  var view: UIView = UIView()
  init() {}
}

class SFSafariViewController {
  var url: URL?
  init(url: URL) { self.url = url }
}

class UIBlurEffect {
  var style: Any?
  init(style: Any) { self.style = style }
}

class UIVisualEffectView {
  var style: Any?
  var effect: UIBlurEffect? { didSet { style = effect?.style } }
  init() {}
  init(effect: UIBlurEffect?) { style = effect?.style }
}

class UILabel {
  var text: String?
  var font: UIFont?
  var textColor: UIColor?
  var numberOfLines: Int = 1
  init() {}
  init(frame: CGRect) {}
}

class UITextView {
  var text: String = ""
  var isEditable: Bool = true
  init() {}
  init(frame: CGRect) {}
}

class UIActivityIndicatorView {
  var isAnimating: Bool = false
  init() {}
  init(style: String) {}
  func startAnimating() { isAnimating = true }
  func stopAnimating() { isAnimating = false }
}

class UIImageView {
  var image: UIImage?
  init() {}
  init(image: UIImage?) { self.image = image }
}
`;

export const KIT_FILE = "<kit>";

let made: FileAST | null = null;

export function kit(): FileAST {
  if (made) return made;
  try {
    made = parseSwift(SOURCE, KIT_FILE, "iOS").ast;
  } catch {
    made = emptyAST();
  }
  return made;
}
