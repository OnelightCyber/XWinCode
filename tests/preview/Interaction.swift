import SwiftUI

struct Fruit: Identifiable, Hashable {
    let id: Int
    var name: String

    static let basket = [Fruit(id: 1, name: "Apple"), Fruit(id: 2, name: "Banana"), Fruit(id: 3, name: "Cherry")]
}

struct FruitCard: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.isPresented) private var isPresented
    @State private var count = 0
    let fruit: Fruit

    var body: some View {
        VStack {
            Text("card-\(fruit.name)")
            Text("presented-\(isPresented ? "yes" : "no")")
            Button("bump-\(count)") { count += 1 }
            Button("close-card") { dismiss() }
        }
    }
}

struct U01_Sheet: View {
    @State private var open = false
    @State private var closed = 0

    var body: some View {
        VStack {
            Text("closed-\(closed)")
            Button("open-sheet") { open = true }
        }
        .sheet(isPresented: $open, onDismiss: { closed += 1 }) {
            FruitCard(fruit: Fruit.basket[0])
                .presentationDetents([.medium, .height(200), .fraction(0.8)])
                .presentationDragIndicator(.visible)
                .presentationCornerRadius(30)
        }
    }
}

struct U02_SheetItem: View {
    @State private var picked: Fruit?

    var body: some View {
        List(Fruit.basket) { fruit in
            Button("pick-\(fruit.name)") { picked = fruit }
        }
        .fullScreenCover(item: $picked) { fruit in
            FruitCard(fruit: fruit)
        }
    }
}

struct U03_Alert: View {
    @State private var asking = false
    @State private var log = "none"
    @State private var target: Fruit? = Fruit.basket[1]

    var body: some View {
        VStack {
            Text("log-\(log)")
            Button("ask") { asking = true }
        }
        .alert("Delete fruit?", isPresented: $asking, presenting: target) { fruit in
            Button("Remove", role: .destructive) { log = "removed \(fruit.name)" }
            Button("Keep", role: .cancel) {}
        } message: { fruit in
            Text("about-\(fruit.name)")
        }
    }
}

struct U04_OldAlert: View {
    @State private var asking = false
    @State private var log = "none"

    var body: some View {
        VStack {
            Text("log-\(log)")
            Button("ask") { asking = true }
        }
        .alert(isPresented: $asking) {
            Alert(
                title: Text("Old title"),
                message: Text("old message"),
                primaryButton: .destructive(Text("Wipe")) { log = "wiped" },
                secondaryButton: .cancel()
            )
        }
    }
}

enum SaveError: LocalizedError {
    case full

    var errorDescription: String? { "disk-full" }
}

struct U05_Dialog: View {
    @State private var asking = false
    @State private var failing = false
    @State private var error: SaveError?
    @State private var log = "none"

    var body: some View {
        VStack {
            Text("log-\(log)")
            Button("share") { asking = true }
        }
        .confirmationDialog("Share with", isPresented: $asking, titleVisibility: .visible) {
            Button("Mail") { log = "mail" }
            Button("Fail") {
                error = .full
                failing = true
            }
        }
        .alert(isPresented: $failing, error: error) {
            Button("Fine") {}
        }
    }
}

struct U06_Navigation: View {
    @State private var path: [Fruit] = []

    var body: some View {
        NavigationStack(path: $path) {
            List {
                ForEach(Fruit.basket) { fruit in
                    NavigationLink("row-\(fruit.name)", value: fruit)
                }
                Button("jump") { path = [Fruit.basket[0], Fruit.basket[2]] }
                Text("depth-\(path.count)")
            }
            .navigationTitle("Fruits")
            .navigationDestination(for: Fruit.self) { fruit in
                FruitCard(fruit: fruit)
                    .navigationTitle("page-\(fruit.name)")
            }
        }
    }
}

struct U07_LinkDestination: View {
    @State private var total = 0
    @State private var showing = false

    var body: some View {
        NavigationStack {
            VStack {
                NavigationLink("open-counter") {
                    VStack {
                        Text("inside-\(total)")
                        Button("add") { total += 1 }
                        NavigationLink(destination: Text("deepest")) { Text("go-deeper") }
                    }
                }
                Button("program") { showing = true }
            }
            .navigationDestination(isPresented: $showing) {
                Text("programmatic")
            }
        }
    }
}

struct U08_EditableList: View {
    @State private var fruits = Fruit.basket
    @State private var log = "none"

    var body: some View {
        NavigationStack {
            List {
                Text("log-\(log)")
                ForEach(fruits) { fruit in
                    Text("item-\(fruit.name)")
                        .swipeActions(edge: .leading) {
                            Button("Pin") { log = "pinned \(fruit.name)" }
                        }
                        .contextMenu {
                            Button("Copy", systemImage: "doc.on.doc") { log = "copied \(fruit.name)" }
                        }
                }
                .onDelete { offsets in fruits.remove(atOffsets: offsets) }
                .onMove { source, target in fruits.move(fromOffsets: source, toOffset: target) }
            }
            .refreshable { log = "refreshed" }
            .toolbar { EditButton() }
        }
    }
}

struct U09_Gestures: View {
    @GestureState private var live = CGSize.zero
    @State private var offset = CGSize.zero
    @State private var held = false
    @State private var zoom = 1.0

    var body: some View {
        VStack {
            Text("offset \(Int(offset.width)),\(Int(offset.height)) live \(Int(live.width))")
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .updating($live) { value, state, _ in state = value.translation }
                        .onEnded { value in
                            offset.width += value.translation.width
                            offset.height += value.translation.height
                        }
                )
            Text("held-\(held ? "yes" : "no")")
                .onLongPressGesture(minimumDuration: 0.3) { held.toggle() }
            Text("zoom \(zoom, specifier: "%.1f")")
                .gesture(MagnifyGesture().onChanged { zoom = $0.magnification })
        }
    }
}

struct U10_TabSelection: View {
    enum Page: Hashable { case home, search }
    @State private var page = Page.home

    var body: some View {
        TabView(selection: $page) {
            Tab("Home", systemImage: "house", value: Page.home) {
                Button("go-search") { page = .search }
            }
            Tab("Search", systemImage: "magnifyingglass", value: Page.search) {
                Text("search-page")
            }
        }
    }
}

struct U11_SplitSelection: View {
    @State private var selection: Int?

    var body: some View {
        NavigationSplitView {
            List(Fruit.basket, selection: $selection) { fruit in
                Text("side-\(fruit.name)")
            }
        } detail: {
            if let id = selection, let fruit = Fruit.basket.first(where: { $0.id == id }) {
                Text("detail-\(fruit.name)")
            } else {
                Text("nothing-selected")
            }
        }
    }
}

struct U12_Search: View {
    @State private var query = ""
    private var shown: [Fruit] { query.isEmpty ? Fruit.basket : Fruit.basket.filter { $0.name.localizedCaseInsensitiveContains(query) } }

    var body: some View {
        NavigationStack {
            List(shown) { fruit in Text("hit-\(fruit.name)") }
                .searchable(text: $query, prompt: "Find fruit")
        }
    }
}

struct U13_Menu: View {
    @State private var sort = "name"

    var body: some View {
        Menu("Options") {
            Button("By date") { sort = "date" }
            Divider()
            Menu("More") {
                Button("By size") { sort = "size" }
            }
        }
        Text("sort-\(sort)")
    }
}

struct RowCounter: View {
    let name: String
    @State private var taps = 0

    var body: some View {
        Button("\(name)-\(taps)") { taps += 1 }
    }
}

struct U14_RowIdentity: View {
    @State private var fruits = Fruit.basket

    var body: some View {
        VStack {
            ForEach(fruits) { fruit in RowCounter(name: fruit.name) }
            Button("drop-first") { fruits.removeFirst() }
        }
    }
}
