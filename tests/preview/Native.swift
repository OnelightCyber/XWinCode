import SwiftUI
import MapKit
import AVKit
import WebKit
import PhotosUI

struct Stop: Identifiable, Hashable {
    let id = UUID()
    let name: String
    let lat: Double
    let lon: Double
    var coordinate: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: lat, longitude: lon) }
}

let stops = [
    Stop(name: "Louvre", lat: 48.8606, lon: 2.3376),
    Stop(name: "Orsay", lat: 48.8600, lon: 2.3266),
]

struct W01_Map: View {
    @State private var position: MapCameraPosition = .region(
        MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: 48.86, longitude: 2.33), span: MKCoordinateSpan(latitudeDelta: 0.05, longitudeDelta: 0.04))
    )
    @State private var center = "none"

    var body: some View {
        VStack {
            Map(position: $position) {
                ForEach(stops) { stop in
                    Marker(stop.name, systemImage: "building.columns", coordinate: stop.coordinate).tint(.purple)
                }
                Annotation("Here", coordinate: stops[0].coordinate) {
                    Text("custom-pin")
                }
                MapPolyline(coordinates: stops.map(\.coordinate)).stroke(.blue, lineWidth: 4)
                MapCircle(center: stops[1].coordinate, radius: 200).foregroundStyle(.red.opacity(0.3))
            }
            .mapStyle(.standard(elevation: .realistic))
            .mapControls {
                MapUserLocationButton()
                MapCompass()
            }
            .onMapCameraChange { context in
                center = String(format: "%.1f/%.1f", context.region.center.latitude, context.region.center.longitude)
            }
            Text("center-\(center)")
        }
    }
}

struct W02_OldMap: View {
    @State private var region = MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: 40.7, longitude: -74), latitudinalMeters: 5000, longitudinalMeters: 5000)

    var body: some View {
        VStack {
            Map(coordinateRegion: $region, annotationItems: stops) { stop in
                MapMarker(coordinate: stop.coordinate, tint: .green)
            }
            Text("lat-\(region.center.latitude, specifier: "%.2f")")
        }
    }
}

struct W03_MapPick: View {
    @State private var picked: Stop?

    var body: some View {
        Map(selection: $picked) {
            ForEach(stops) { stop in
                Marker(stop.name, coordinate: stop.coordinate).tag(stop)
            }
        }
        .safeAreaInset(edge: .bottom) { Text("picked-\(picked?.name ?? "nothing")") }
    }
}

struct W04_Video: View {
    @State private var player = AVPlayer(url: URL(string: "https://media.example.com/clip.mp4")!)

    var body: some View {
        VStack {
            VideoPlayer(player: player)
                .frame(height: 220)
            Text(player.rate > 0 ? "is-playing" : "is-paused")
            Button("play") { player.play() }
            Button("restart") { player.seek(to: .zero) }
        }
        .onAppear { player.isMuted = true }
    }
}

struct Site: UIViewRepresentable {
    let address: String
    func makeUIView(context: Context) -> WKWebView { WKWebView() }
    func updateUIView(_ view: WKWebView, context: Context) {
        view.load(URLRequest(url: URL(string: address)!))
    }
}

struct W05_Web: View {
    @State private var address = "https://swift.org"

    var body: some View {
        VStack {
            Site(address: address)
            Button("docs") { address = "https://docs.swift.org" }
        }
    }
}

struct Member: Identifiable {
    let id: Int
    let name: String
    let age: Int
}

struct W06_Table: View {
    @State private var people = [Member(id: 1, name: "Zoe", age: 31), Member(id: 2, name: "Adam", age: 44), Member(id: 3, name: "Mia", age: 27)]
    @State private var order = [KeyPathComparator(\Member.age)]
    @State private var chosen: Member.ID?

    var body: some View {
        VStack {
            Table(people, selection: $chosen, sortOrder: $order) {
                TableColumn("Name", value: \.name)
                TableColumn("Age", value: \.age) { Text("age-\($0.age)") }
                    .width(120)
            }
            .onChange(of: order) { _, next in people.sort(using: next) }
            Text("first-\(people[0].name)")
            Text("chosen-\(chosen ?? 0)")
        }
    }
}

struct W07_TableRows: View {
    let people = [Member(id: 1, name: "Zoe", age: 31), Member(id: 2, name: "Adam", age: 44)]

    var body: some View {
        Table(of: Member.self) {
            TableColumn("Who") { Text("who-\($0.name)") }
            TableColumn("Years") { Text("\($0.age)") }
        } rows: {
            ForEach(people) { TableRow($0) }
        }
    }
}

struct W08_Photos: View {
    @State private var item: PhotosPickerItem?
    @State private var photo: Image?
    @State private var bytes = 0

    var body: some View {
        VStack {
            PhotosPicker(selection: $item, matching: .images) { Text("choose") }
            if let photo { photo.resizable().scaledToFit() } else { Text("no-photo") }
            Text(bytes > 0 ? "has-bytes" : "no-bytes")
        }
        .onChange(of: item) { _, next in
            Task {
                photo = try? await next?.loadTransferable(type: Image.self)
                if let data = try? await next?.loadTransferable(type: Data.self) { bytes = data.count }
            }
        }
    }
}

struct W09_PhotoList: View {
    @State private var items: [PhotosPickerItem] = []
    @State private var images: [UIImage] = []

    var body: some View {
        VStack {
            PhotosPicker("many", selection: $items, maxSelectionCount: 3, matching: .images)
            Text("count-\(images.count)")
            ForEach(images, id: \.self) { Image(uiImage: $0).resizable() }
        }
        .onChange(of: items) {
            Task {
                images = []
                for item in items {
                    if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                        images.append(image)
                    }
                }
            }
        }
    }
}

struct Blur: UIViewRepresentable {
    var style: UIBlurEffect.Style
    func makeUIView(context: Context) -> UIVisualEffectView { UIVisualEffectView(effect: UIBlurEffect(style: style)) }
    func updateUIView(_ view: UIVisualEffectView, context: Context) {}
}

struct Caption: UIViewRepresentable {
    var words: String

    class Coordinator: NSObject {
        var made = 0
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> UILabel {
        let label = UILabel()
        context.coordinator.made += 1
        label.textColor = .red
        return label
    }

    func updateUIView(_ label: UILabel, context: Context) {
        label.text = "\(words)-\(context.coordinator.made)"
    }
}

struct W10_Bridges: View {
    @State private var words = "hello"

    var body: some View {
        VStack {
            Blur(style: .systemThinMaterial).frame(height: 60)
            Caption(words: words)
            Button("change") { words = "bye" }
        }
    }
}

struct W11_MapReader: View {
    @State private var spot = "none"

    var body: some View {
        MapReader { proxy in
            Map(initialPosition: .region(MKCoordinateRegion(center: stops[0].coordinate, span: MKCoordinateSpan(latitudeDelta: 0.1, longitudeDelta: 0.1))))
                .onTapGesture { place in
                    if let at = proxy.convert(place, from: .local) {
                        spot = String(format: "%.2f,%.2f", at.latitude, at.longitude)
                    }
                }
        }
        .overlay(alignment: .bottom) { Text("spot-\(spot)") }
    }
}
