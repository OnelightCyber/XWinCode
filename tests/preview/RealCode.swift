import Combine
import SwiftUI

enum Session {
    case guest
    case member(name: String, level: Int)
}

struct BoxWidget {
    struct Entry {
        var orders: Int
        static let preview = Entry(orders: 7)
    }
}

struct CakeWidget {
    struct Entry {
        var flavour: String
        static let preview = Entry(flavour: "Glaze")
    }
}

struct BoxEntryView: View {
    var entry: BoxWidget.Entry
    var body: some View { Text("Orders \(entry.orders)") }
}

struct CakeEntryView: View {
    var entry: CakeWidget.Entry
    var body: some View { Text("Flavour \(entry.flavour)") }
}

struct Item {
    var code = "MA-1"
    var category: String { category(for: code) }

    private func category(for code: String) -> String {
        code.hasPrefix("MA") ? "Creator" : "Plain"
    }

    func label(_ value: Int) -> String { "number \(value)" }
    func label(_ value: String) -> String { "word \(value)" }
}

extension [Item] {
    var codes: String { map(\.code).joined(separator: "+") }
}

extension Image {
    func framed(side: CGFloat) -> some View {
        resizable().frame(width: side, height: side)
    }
}

extension Text {
    func shout() -> Text { bold() }
}

struct TitleStyle: ViewModifier {
    func body(content: Content) -> some View {
        VStack {
            content
            Text("styled")
        }
    }
}

struct RealPatterns: View {
    var session: Session? = .member(name: "Ada", level: 3)

    var body: some View {
        VStack {
            if case let .member(name, level) = session {
                Text("\(name) at \(level)")
            } else {
                Text("no session")
            }
            rows
            Text(Item().category)
            Text(Item().label(4))
            Text(Item().label("five"))
            Text([Item(), Item(code: "ZZ")].codes)
            BoxEntryView(entry: .preview)
            CakeEntryView(entry: .preview)
            Image(systemName: "star").framed(side: 20)
            Text("loud").shout()
            ModifiedContent(content: Text("inside"), modifier: TitleStyle())
        }
    }

    private var rows: some View {
        ForEach([1, 2], id: \.self, content: row(value:))
    }

    private func row(value: Int) -> some View { Text("row \(value)") }
}

struct RealSyntax: View {
    var body: some View {
        VStack {
            Text("drained \(drain())")
            Text("once \(once())")
            Text("pair \(pair())")
            Text("same \(same())")
            Text("count \(locked())")
            Text(bright() ? "is red" : "not red")
        }
    }

    private func drain() -> Int {
        var queue = [1, 2, 3]
        var total = 0
        while let next = queue.popLast(), total < 5 {
            total += next
        }
        return total
    }

    private func once() -> Int {
        var runs = 0
        repeat {
            runs += 1
        } while runs < 0
        return runs
    }

    private func pair() -> String {
        let found: (String, Int)? = ("left", 2)
        guard let (side, amount) = found else { return "none" }
        return "\(side) \(amount)"
    }

    private func same() -> Bool {
        "one line"
            == "one line"
    }

    private func locked() -> Int {
        let lock = OSAllocatedUnfairLock(initialState: 1)
        lock.withLock { $0 += 2 }
        return lock.withLock { $0 }
    }

    private func bright() -> Bool {
        let tone = Color.red.resolve(in: EnvironmentValues())
        return tone.red > tone.blue
    }
}

final class SearchModel: ObservableObject {
    @Published var query = "ann"
    @Published var shown = ""
    @Published var length = 0
    private var bag = Set<AnyCancellable>()

    init() {
        $query
            .removeDuplicates()
            .map { $0.uppercased() }
            .receive(on: DispatchQueue.main)
            .sink { [weak self] value in self?.shown = value }
            .store(in: &bag)
        $query
            .map(\.count)
            .assign(to: &$length)
    }
}

struct RealCombine: View {
    @StateObject private var model = SearchModel()

    var body: some View {
        VStack {
            Text("shown \(model.shown)")
            Text("length \(model.length)")
            Button("Change") { model.query = "robert" }
        }
    }
}

struct Flow: Layout {
    var alignment: Alignment = .leading
    var gap: CGFloat = 10

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Void) -> CGSize {
        rows(in: proposal.replacingUnspecifiedDimensions().width, subviews: subviews).size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Void) {
        let result = rows(in: bounds.width, subviews: subviews)
        for (index, origin) in zip(subviews.indices, result.origins) {
            subviews[index].place(at: CGPoint(x: bounds.minX + origin.x, y: bounds.minY + origin.y), anchor: .topLeading, proposal: .unspecified)
        }
    }

    private func rows(in width: CGFloat, subviews: Subviews) -> (size: CGSize, origins: [CGPoint]) {
        var origins: [CGPoint] = []
        var x: CGFloat = 0
        var y: CGFloat = 0
        var tallest: CGFloat = 0
        var widest: CGFloat = 0
        for subview in subviews {
            let box = subview.sizeThatFits(.unspecified)
            if x > 0 && x + box.width > width {
                next(&x, &y, by: tallest)
                tallest = 0
            }
            origins.append(CGPoint(x: x, y: y))
            tallest = max(tallest, box.height)
            x += box.width + gap
            widest = max(widest, x - gap)
        }
        return (CGSize(width: widest, height: y + tallest), origins)
    }

    private func next(_ x: inout CGFloat, _ y: inout CGFloat, by height: CGFloat) {
        x = 0
        y += height + gap
    }
}

struct Weight: LayoutValueKey {
    static let defaultValue: CGFloat = 1
}

struct Shares: Layout {
    struct Cache { var total: CGFloat = 0 }

    func makeCache(subviews: Subviews) -> Cache { Cache() }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize {
        cache.total = subviews.reduce(0) { $0 + $1[Weight.self] }
        switch (proposal.width, proposal.height) {
        case (.some(.infinity), _), (nil, _): return CGSize(width: 50, height: 20)
        case (.some(let width), _): return CGSize(width: width, height: 20)
        }
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) {
        var x = bounds.minX
        for subview in subviews {
            let width = bounds.width * subview[Weight.self] / cache.total
            subview.place(at: CGPoint(x: x + width / 2, y: bounds.midY), anchor: .center, proposal: ProposedViewSize(width: width, height: bounds.height))
            x += width
        }
    }
}

struct RealFlow: View {
    let tags = ["Swift", "Rust", "Go"]
    var body: some View {
        Flow(gap: 10) {
            ForEach(tags, id: \.self) { Text($0) }
        }
    }
}

struct RealShares: View {
    var body: some View {
        Shares {
            Text("one")
            Text("three").layoutValue(key: Weight.self, value: 3)
        }
    }
}

struct RealStacks: View {
    var wide = true
    var body: some View {
        let layout = wide ? AnyLayout(HStackLayout(spacing: 4)) : AnyLayout(VStackLayout())
        VStack {
            layout {
                Text("left")
                Text("right")
            }
            ViewThatFits(in: .horizontal) {
                Text("A long title that needs room")
                Text("Short")
            }
            Text("total \(total())")
            Text("swapped \(swapped())")
        }
    }

    private func add(_ amount: Int, to total: inout Int, log: inout [String]) {
        total += amount
        log.append("\(amount)")
    }

    private func total() -> String {
        var sum = 1
        var log: [String] = []
        add(4, to: &sum, log: &log)
        add(5, to: &sum, log: &log)
        func double(_ value: inout Int) { value *= 2 }
        double(&sum)
        return "\(sum) from \(log.joined(separator: ","))"
    }

    private func swapped() -> String {
        var a = "x"
        var b = "y"
        swap(&a, &b)
        return a + b
    }
}

struct ListLedger {
    var rows = [Row]()
    var names = [String: Int]()
    var total = 0

    struct Row {
        var value: Int
    }

    init(_ values: [Int]) {
        for value in values {
            add(value)
        }
        func add(_ value: Int) {
            rows.append(Row(value: value))
            names["n\(value)"] = value
            total += value
        }
    }
}

struct RealLists: View {
    @State private var picked = [Int]()
    @State private var zeros = [Int](repeating: 0, count: 3)
    let ledger = ListLedger([4, 5, 6])

    var body: some View {
        VStack {
            Text("rows \(ledger.rows.count) names \(ledger.names.count) total \(ledger.total)")
            Text("last \(ledger.rows.last?.value ?? -1)")
            Text("picked \(picked.count) zeros \(zeros.count)")
        }
    }
}

struct SkyHour: Identifiable {
    let id = UUID(), name: String, degrees: String
    static let today = [SkyHour(name: "Now", degrees: "23")]
}

struct SkyPoint {
    let x, y: Int
    var a = 1, b = 2
}

struct RealGroupedLets: View {
    @State private var u = 3, v = 4

    var body: some View {
        let point = SkyPoint(x: 5, y: 6)
        VStack {
            ForEach(SkyHour.today) { hour in
                Text("\(hour.name) \(hour.degrees)")
            }
            Text("\(point.x) \(point.y) \(point.a) \(point.b) \(u) \(v)")
        }
    }
}

struct SkyBox {
    var n: Int
    var m = 7
}

extension SkyBox {
    init(double n: Int) {
        self.init(n: n * 2)
    }

    static func twice(_ n: Int) -> Self {
        self.init(double: n)
    }
}

struct SkyTag: View {
    let title: String
    var big = false

    var body: some View {
        Text(big ? title.uppercased() : title)
    }
}

extension SkyTag {
    init(loud title: String) {
        self.init(title: title, big: true)
    }
}

struct RealExtensionInits: View {
    var body: some View {
        let box = SkyBox(double: 3)
        VStack {
            Text("box \(box.n) \(box.m) \(SkyBox.twice(4).n)")
            SkyTag(loud: "hey")
            SkyTag(title: "low")
        }
    }
}

struct SkyTile: View {
    private let number: Int?
    private let label: String

    init(number: Int) {
        self.number = number
        label = "tile \(number)"
    }

    private init() {
        number = nil
        label = "empty"
    }

    static func empty() -> Self {
        return self.init()
    }

    static func plain() -> Self {
        Self()
    }

    var body: some View {
        Text("\(label) \(number ?? -1)")
    }
}

struct RealStaticFactories: View {
    var body: some View {
        VStack {
            SkyTile.empty()
            SkyTile.plain()
            SkyTile(number: 4)
        }
    }
}
