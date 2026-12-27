import AVKit
import MapKit
import PhotosUI
import SwiftUI
import WebKit

struct MapNode: View {
    let node: ViewNode
    let depth: Int
    @Environment(\.previewEvents) private var events
    @State private var camera: MapCameraPosition = .automatic
    @State private var seen: MKCoordinateRegion?
    @State private var picked: String?

    var body: some View {
        GeometryReader { box in
            Map(position: $camera, interactionModes: node.bool("interactive") == false ? [] : .all, selection: $picked) {
                ForEach(node.children) { item in
                    content(item)
                }
            }
            .onMapCameraChange(frequency: .onEnd) { context in
                seen = context.region
                report(context.region, box.size)
            }
        }
        .onChange(of: node.props["region"], initial: true) { _, value in
            guard let next = Self.region(value) else { return }
            if let seen, Self.near(seen, next) { return }
            withAnimation { camera = .region(next) }
        }
        .onChange(of: picked) { _, id in
            guard let id, let event = node.children.first(where: { $0.id == id })?.event else { return }
            events.send(event, "tap", .null)
        }
        .onChange(of: node.children.first { $0.bool("selected") == true }?.id, initial: true) { _, id in
            if picked != id { picked = id }
        }
    }

    private func report(_ region: MKCoordinateRegion, _ size: CGSize) {
        guard let id = node.event else { return }
        events.send(id, "set", .object([
            "lat": .number(region.center.latitude),
            "lon": .number(region.center.longitude),
            "dLat": .number(region.span.latitudeDelta),
            "dLon": .number(region.span.longitudeDelta),
            "width": .number(Double(size.width)),
            "height": .number(Double(size.height)),
            "user": .bool(camera.positionedByUser),
        ]))
    }

    private static func region(_ value: JSONValue?) -> MKCoordinateRegion? {
        guard let fields = value?.object, let lat = fields["lat"]?.number, let lon = fields["lon"]?.number else { return nil }
        let span = MKCoordinateSpan(latitudeDelta: min(max(fields["dLat"]?.number ?? 0.05, 0.0002), 170), longitudeDelta: min(max(fields["dLon"]?.number ?? 0.05, 0.0002), 350))
        return MKCoordinateRegion(center: place(lat, lon), span: span)
    }

    private static func near(_ a: MKCoordinateRegion, _ b: MKCoordinateRegion) -> Bool {
        let slack = max(b.span.latitudeDelta, 0.0002) * 0.02
        return abs(a.center.latitude - b.center.latitude) < slack
            && abs(a.center.longitude - b.center.longitude) < slack
            && abs(a.span.longitudeDelta - b.span.longitudeDelta) < max(b.span.longitudeDelta * 0.05, 0.0002)
    }

    private static func place(_ lat: Double, _ lon: Double) -> CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: min(max(lat, -90), 90), longitude: min(max(lon, -180), 180))
    }

    private static func points(_ item: ViewNode) -> [CLLocationCoordinate2D] {
        (item.props["points"]?.array ?? []).prefix(5000).compactMap { point in
            guard let pair = point.array, pair.count == 2, let lat = pair[0].number, let lon = pair[1].number else { return nil }
            return place(lat, lon)
        }
    }

    @MapContentBuilder
    private func content(_ item: ViewNode) -> some MapContent {
        let at = Self.place(item.number("lat") ?? 0, item.number("lon") ?? 0)
        let title = item.string("title") ?? ""
        let paint = Palette.color(item.mod("fill")?.fields["color"] ?? item.mod("foreground")?.fields["color"])
        let line = Palette.color(item.mod("stroke")?.fields["color"]) ?? .blue
        let width = max(item.mod("stroke")?.value("width", default: 3) ?? 3, 0.5)
        switch item.string("kind") {
        case "line":
            MapPolyline(coordinates: Self.points(item)).stroke(line, lineWidth: width)
        case "polygon":
            MapPolygon(coordinates: Self.points(item)).foregroundStyle(paint ?? .blue.opacity(0.25)).stroke(line, lineWidth: width)
        case "circle":
            MapCircle(center: at, radius: max(item.number("radius") ?? 100, 1)).foregroundStyle(paint ?? .blue.opacity(0.25)).stroke(line, lineWidth: width)
        case "view":
            Annotation(title, coordinate: at) {
                NodeList(nodes: item.children, depth: depth + 1)
            }
            .tag(item.id)
        case "user":
            Annotation("", coordinate: at) {
                Circle().fill(.blue).stroke(.white, lineWidth: 3).frame(width: 20, height: 20).shadow(radius: 3)
            }
        default:
            let tint = Palette.color(item.mod("tint")?.fields["color"]) ?? .red
            if let symbol = item.string("system") {
                Marker(title, systemImage: symbol, coordinate: at).tint(tint).tag(item.id)
            } else if let letters = item.string("monogram") {
                Marker(title, monogram: Text(verbatim: String(letters.prefix(3))), coordinate: at).tint(tint).tag(item.id)
            } else {
                Marker(title, coordinate: at).tint(tint).tag(item.id)
            }
        }
    }
}

struct MissingMedia: View {
    let symbol: String
    let text: String

    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: symbol).font(.title)
            Text(verbatim: text).font(.footnote).lineLimit(2)
        }
        .foregroundStyle(.secondary)
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(uiColor: .secondarySystemBackground))
    }
}

struct VideoNode: View {
    let node: ViewNode
    let depth: Int
    @Environment(\.previewEvents) private var events
    @State private var player = AVPlayer()
    @State private var wanted = false

    private var url: URL? {
        node.string("url").flatMap(URL.init(string:)).flatMap { ["http", "https"].contains($0.scheme?.lowercased() ?? "") ? $0 : nil }
    }

    var body: some View {
        Group {
            if url == nil {
                MissingMedia(symbol: "play.slash", text: node.string("url").flatMap { $0.split(separator: "/").last.map(String.init) } ?? "")
            } else if node.bool("controls") == false {
                VideoPlayer(player: player).allowsHitTesting(false)
            } else {
                VideoPlayer(player: player) {
                    NodeList(nodes: node.children, depth: depth + 1)
                }
            }
        }
        .onChange(of: url, initial: true) { _, url in
            player.replaceCurrentItem(with: url.map { AVPlayerItem(url: $0) })
            follow(node.bool("playing") ?? false)
        }
        .onChange(of: node.bool("playing") ?? false) { _, playing in
            follow(playing)
        }
        .onChange(of: node.number("jumps") ?? 0) { _, _ in
            player.seek(to: CMTime(seconds: max(node.number("position") ?? 0, 0), preferredTimescale: 600))
        }
        .onChange(of: node.bool("muted") ?? false, initial: true) { _, muted in
            player.isMuted = muted
        }
        .onChange(of: node.number("volume") ?? 1, initial: true) { _, volume in
            player.volume = Float(min(max(volume, 0), 1))
        }
        .onReceive(player.publisher(for: \.timeControlStatus).receive(on: DispatchQueue.main)) { status in
            guard status != .waitingToPlayAtSpecifiedRate, player.currentItem != nil else { return }
            let playing = status == .playing
            guard playing != wanted else { return }
            wanted = playing
            tell(["playing": .bool(playing), "position": .number(position)])
        }
        .onReceive(NotificationCenter.default.publisher(for: AVPlayerItem.didPlayToEndTimeNotification)) { note in
            guard let item = note.object as? AVPlayerItem, item === player.currentItem, node.bool("loops") == true else { return }
            player.seek(to: .zero)
            player.play()
        }
        .task(id: node.bool("watched") == true && node.bool("playing") == true) {
            guard node.bool("watched") == true, node.bool("playing") == true else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(500))
                guard !Task.isCancelled else { return }
                tell(["position": .number(position)])
            }
        }
        .onDisappear {
            player.pause()
        }
    }

    private var position: Double {
        let seconds = player.currentTime().seconds
        return seconds.isFinite ? seconds : 0
    }

    private func follow(_ playing: Bool) {
        wanted = playing
        if playing {
            player.play()
        } else {
            player.pause()
        }
    }

    private func tell(_ value: [String: JSONValue]) {
        guard let id = node.event else { return }
        events.send(id, "set", .object(value))
    }
}

struct WebNode: UIViewRepresentable {
    let url: String
    let html: String?

    final class Coordinator {
        var shown: String?
    }

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        let setup = WKWebViewConfiguration()
        setup.websiteDataStore = .nonPersistent()
        setup.allowsInlineMediaPlayback = true
        let view = WKWebView(frame: .zero, configuration: setup)
        view.allowsBackForwardNavigationGestures = true
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        let key = html ?? url
        guard context.coordinator.shown != key else { return }
        context.coordinator.shown = key
        if let html {
            view.loadHTMLString(html, baseURL: nil)
        } else if let address = URL(string: url), ["http", "https"].contains(address.scheme?.lowercased() ?? "") {
            view.load(URLRequest(url: address))
        }
    }
}

struct TableNode: View {
    let node: ViewNode
    let depth: Int
    @Environment(\.previewEvents) private var events

    var body: some View {
        List {
            Section {
                ForEach(node.children) { row in
                    HStack(spacing: 12) {
                        ForEach(row.children) { cell in
                            HStack {
                                NodeList(nodes: cell.children, depth: depth + 3)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    .contentShape(Rectangle())
                    .onTapGesture {
                        if let id = row.event { events.send(id, "tap", .null) }
                    }
                    .listRowBackground(row.bool("on") == true ? Color(uiColor: .systemGray4) : nil)
                }
            } header: {
                if node.bool("compact") != true {
                    HStack(spacing: 12) {
                        ForEach(node.label) { head in
                            header(head)
                        }
                    }
                }
            }
        }
        .listStyle(.plain)
    }

    private func header(_ head: ViewNode) -> some View {
        Button {
            if let id = head.event { events.send(id, "tap", .null) }
        } label: {
            HStack(spacing: 4) {
                Text(verbatim: head.string("title") ?? "")
                if let order = head.string("sorted") {
                    Image(systemName: order == "down" ? "chevron.down" : "chevron.up")
                }
            }
            .font(.footnote.weight(.semibold))
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(.plain)
        .disabled(head.event == nil)
    }
}

struct PhotoNode: View {
    let node: ViewNode
    @Environment(\.previewEvents) private var events
    @State private var picked: [PhotosPickerItem] = []
    @State private var sending = false

    private var many: Bool { node.bool("many") == true }

    var body: some View {
        VStack(spacing: 0) {
            if many {
                HStack {
                    Spacer()
                    Button("Add") { send(picked) }
                        .fontWeight(.semibold)
                        .disabled(picked.isEmpty || sending)
                }
                .padding()
            }
            PhotosPicker(selection: $picked, maxSelectionCount: limit, selectionBehavior: many ? .continuousAndOrdered : .continuous, matching: .images) {
                EmptyView()
            }
            .photosPickerStyle(.inline)
            .photosPickerDisabledCapabilities(.selectionActions)
            .overlay {
                if sending { ProgressView().controlSize(.large) }
            }
        }
        .onChange(of: picked) { _, items in
            if !many, !items.isEmpty { send(items) }
        }
    }

    private var limit: Int {
        many ? Int(min(max(node.number("limit") ?? 12, 1), 12)) : 1
    }

    private func send(_ items: [PhotosPickerItem]) {
        guard !sending, let id = node.event else { return }
        sending = true
        Task { @MainActor in
            var list: [JSONValue] = []
            for item in items.prefix(limit) {
                if let data = try? await item.loadTransferable(type: Data.self), let small = Self.shrink(data) {
                    list.append(.string("data:image/jpeg;base64,\(small.base64EncodedString())"))
                }
            }
            sending = false
            if !list.isEmpty { events.send(id, "set", .array(list)) }
        }
    }

    private static func shrink(_ data: Data) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 1200,
        ]
        guard let bitmap = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return UIImage(cgImage: bitmap).jpegData(compressionQuality: 0.8)
    }
}
