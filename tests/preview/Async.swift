import SwiftUI

enum Shelf: String, Codable {
    case fresh
    case dried = "dry"
}

struct Produce: Codable, Identifiable {
    let id: Int
    var name: String
    var pricePerKilo: Double
    var shelf: Shelf
    var picked: Date?
    var tags: [String]
    var origin: Origin
    var note: String?

    struct Origin: Codable {
        let city: String
    }

    enum CodingKeys: String, CodingKey {
        case id, name, shelf, picked, tags, origin, note
        case pricePerKilo = "price_kg"
    }
}

enum ShopError: LocalizedError {
    case closed(Int)
    case empty

    var errorDescription: String? {
        switch self {
        case .closed(let code): return "shop closed \(code)"
        case .empty: return "shop empty"
        }
    }
}

@Observable
class Shop {
    var items: [Produce] = []
    var loading = false
    var message = "idle"
    var tries = 0

    func load(_ address: String) async {
        loading = true
        tries += 1
        defer { loading = false }
        do {
            guard let url = URL(string: address) else { throw URLError(.badURL) }
            let (data, response) = try await URLSession.shared.data(from: url)
            guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
                throw ShopError.closed((response as? HTTPURLResponse)?.statusCode ?? 0)
            }
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .iso8601
            items = try decoder.decode([Produce].self, from: data)
            message = "loaded-\(items.count)"
        } catch let error as ShopError {
            message = error.localizedDescription
        } catch {
            message = "other: \(error.localizedDescription)"
        }
    }
}

struct V01_Load: View {
    @State private var shop = Shop()
    var address = "https://api.example.com/produce"

    var body: some View {
        VStack {
            if shop.loading { ProgressView("loading") }
            Text("message-\(shop.message)")
            Text("tries-\(shop.tries)")
            ForEach(shop.items) { item in
                Text("\(item.name)-\(item.pricePerKilo, specifier: "%.2f")-\(item.origin.city)-\(item.tags.count)-\(item.note ?? "none")")
                Text(item.shelf == .dried ? "\(item.name)-is-dried" : "\(item.name)-is-fresh")
                if let picked = item.picked {
                    Text("year-\(Calendar.current.component(.year, from: picked))")
                }
            }
        }
        .task { await shop.load(address) }
    }
}

struct V02_Failure: View {
    @State private var shop = Shop()

    var body: some View {
        VStack {
            Text("message-\(shop.message)")
            Button("missing") { Task { await shop.load("https://api.example.com/gone") } }
            Button("offline") { Task { await shop.load("https://offline.example.com/x") } }
            Button("broken") { Task { await shop.load("https://api.example.com/broken") } }
        }
    }
}

struct V03_Sleep: View {
    @State private var step = "first"
    @State private var left = 3

    var body: some View {
        VStack {
            Text("step-\(step)")
            Text("left-\(left)")
        }
        .task {
            try? await Task.sleep(for: .seconds(1))
            step = "second"
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            step = "third"
            while left > 0 {
                try? await Task.sleep(for: .milliseconds(500))
                left -= 1
            }
            step = "done"
        }
    }
}

struct V04_Timer: View {
    let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()
    @State private var seconds = 0
    @State private var late = "waiting"

    var body: some View {
        VStack {
            Text("seconds-\(seconds)")
            Text("late-\(late)")
        }
        .onReceive(timer) { _ in seconds += 1 }
        .onAppear {
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { late = "arrived" }
        }
    }
}

struct Client {
    let base = "https://api.example.com"

    func fetch<T: Decodable>(_ path: String, query: [URLQueryItem] = []) async throws -> T {
        var parts = URLComponents(string: base + path)!
        parts.queryItems = query
        var request = URLRequest(url: parts.url!)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, _) = try await URLSession.shared.data(for: request)
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return try decoder.decode(T.self, from: data)
    }

    func users() async throws -> [Account] {
        try await fetch("/users", query: [URLQueryItem(name: "page", value: "1")])
    }
}

struct Account: Decodable, Identifiable {
    let id: Int
    let firstName: String
    let isActive: Bool
}

struct Page<Item: Decodable>: Decodable {
    let total: Int
}

struct V05_Generic: View {
    @State private var accounts: [Account] = []
    @State private var one: Account?

    var body: some View {
        VStack {
            ForEach(accounts) { Text("user-\($0.firstName)-\($0.isActive ? "on" : "off")") }
            Text("one-\(one?.firstName ?? "nobody")")
        }
        .task {
            accounts = (try? await Client().users()) ?? []
            one = try? await Client().fetch("/me")
        }
    }
}

struct Landmark: Codable, Identifiable {
    var id: Int
    var name: String
    var isFavorite: Bool
}

var landmarks: [Landmark] = load("landmarks.json")

func load<T: Decodable>(_ filename: String) -> T {
    let data: Data
    guard let file = Bundle.main.url(forResource: filename, withExtension: nil) else {
        fatalError("Couldn't find \(filename) in main bundle.")
    }
    do {
        data = try Data(contentsOf: file)
    } catch {
        fatalError("Couldn't load \(filename) from main bundle:\n\(error)")
    }
    do {
        let decoder = JSONDecoder()
        return try decoder.decode(T.self, from: data)
    } catch {
        fatalError("Couldn't parse \(filename) as \(T.self):\n\(error)")
    }
}

struct V06_Bundle: View {
    var body: some View {
        List(landmarks) { mark in
            Text("mark-\(mark.name)-\(mark.isFavorite ? "star" : "plain")")
        }
    }
}

struct V07_TaskID: View {
    @State private var query = "a"
    @State private var result = "none"
    @State private var search: Task<Void, Never>?

    var body: some View {
        VStack {
            Text("result-\(result)")
            Button("type-b") { query = "b" }
            Button("cancel-later") {
                search?.cancel()
                search = Task {
                    try? await Task.sleep(for: .seconds(1))
                    result = "should-not-show"
                }
                search?.cancel()
            }
        }
        .task(id: query) {
            try? await Task.sleep(for: .seconds(1))
            result = "found-\(query)"
        }
    }
}

struct V08_Errors: View {
    @State private var log: [String] = []

    func half(_ n: Int) throws -> Int {
        guard n % 2 == 0 else { throw ShopError.empty }
        return n / 2
    }

    func risky(_ n: Int) throws -> Int {
        defer { log.append("defer\(n)") }
        if n == 1 { throw ShopError.empty }
        if n == 2 { throw ShopError.closed(7) }
        return n
    }

    var body: some View {
        VStack {
            Text("log-\(log.joined(separator: ","))")
            Text("soft-\((try? half(8)) ?? 0)-\((try? half(3)) ?? 0)")
        }
        .onAppear {
            for n in 1...3 {
                do {
                    let value = try risky(n)
                    log.append("ok\(value)")
                } catch ShopError.empty {
                    log.append("empty")
                } catch ShopError.closed(let code) {
                    log.append("closed\(code)")
                } catch {
                    log.append("other")
                }
            }
        }
    }
}

struct V09_AsyncImage: View {
    var body: some View {
        VStack {
            AsyncImage(url: URL(string: "https://img.example.com/ok.png")) { image in
                image.resizable().scaledToFit()
            } placeholder: {
                Text("picture-loading")
            }
            AsyncImage(url: URL(string: "https://img.example.com/bad.png")) { phase in
                switch phase {
                case .success(let image): image.resizable()
                case .failure: Text("picture-failed")
                case .empty: Text("picture-empty")
                @unknown default: EmptyView()
                }
            }
        }
    }
}

struct StoredBadge: View {
    @AppStorage("visits") private var visits = 0
    var body: some View { Text("badge-\(visits)") }
}

struct V10_Defaults: View {
    @AppStorage("visits") private var visits = 0
    @State private var name = UserDefaults.standard.string(forKey: "name") ?? "unknown"

    var body: some View {
        VStack {
            StoredBadge()
            Text("name-\(name)")
            Button("visit") { visits += 1 }
            Button("save") {
                UserDefaults.standard.set("Ada", forKey: "name")
                name = UserDefaults.standard.string(forKey: "name") ?? "lost"
            }
        }
    }
}

struct V11_Groups: View {
    @State private var total = 0
    @State private var pair = ""

    func slow(_ n: Int) async -> Int {
        try? await Task.sleep(for: .milliseconds(200))
        return n * 10
    }

    var body: some View {
        VStack {
            Text("total-\(total)")
            Text("pair-\(pair)")
        }
        .task {
            async let a = slow(1)
            async let b = slow(2)
            let both = await (a, b)
            pair = "\(both.0)+\(both.1)"
            total = await withTaskGroup(of: Int.self) { group in
                for n in 1...3 {
                    group.addTask { await slow(n) }
                }
                var sum = 0
                for await value in group { sum += value }
                return sum
            }
        }
    }
}

struct V12_Encode: View {
    var text: String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        let data = try! encoder.encode(Landmark(id: 4, name: "Arch", isFavorite: true))
        return String(data: data, encoding: .utf8) ?? "nothing"
    }

    var back: Landmark? {
        try? JSONDecoder().decode(Landmark.self, from: Data(text.utf8))
    }

    var body: some View {
        VStack {
            Text(text)
            Text("back-\(back?.name ?? "none")")
        }
    }
}

struct Event: Decodable {
    var title: String
    var seats: Int
    var place: String

    enum CodingKeys: String, CodingKey { case title, seats, venue }
    enum VenueKeys: String, CodingKey { case place }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: CodingKeys.self)
        title = try box.decode(String.self, forKey: .title).uppercased()
        seats = try box.decodeIfPresent(Int.self, forKey: .seats) ?? 50
        let venue = try box.nestedContainer(keyedBy: VenueKeys.self, forKey: .venue)
        place = try venue.decode(String.self, forKey: .place)
    }
}

struct V13_CustomDecode: View {
    var events: [Event] {
        let json = """
        [{"title": "concert", "venue": {"place": "Hall"}}, {"title": "match", "seats": 9, "venue": {"place": "Arena"}}]
        """
        return (try? JSONDecoder().decode([Event].self, from: Data(json.utf8))) ?? []
    }

    var body: some View {
        VStack {
            ForEach(events, id: \.title) { Text("\($0.title)-\($0.seats)-\($0.place)") }
        }
    }
}
