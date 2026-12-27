import SwiftUI

private struct InListKey: EnvironmentKey {
    static let defaultValue = false
}

private struct SpaceKey: EnvironmentKey {
    static let defaultValue: Namespace.ID? = nil
}

extension EnvironmentValues {
    var previewInList: Bool {
        get { self[InListKey.self] }
        set { self[InListKey.self] = newValue }
    }

    var previewSpace: Namespace.ID? {
        get { self[SpaceKey.self] }
        set { self[SpaceKey.self] = newValue }
    }
}

struct PreviewGesture: ViewModifier {
    let mod: Mod
    @Environment(\.previewEvents) private var events
    @State private var active = false
    @State private var fired = false
    @State private var stamp = Date.distantPast

    private struct Sample {
        var at = CGPoint.zero
        var start = CGPoint.zero
        var speed = CGSize.zero
        var scale = 1.0
        var angle = 0.0
    }

    func body(content: Content) -> some View {
        let least = max(mod.value("min"), 0)
        switch mod.string("kind") {
        case "drag":
            content
                .contentShape(Rectangle())
                .gesture(
                    DragGesture(minimumDistance: least)
                        .onChanged { move(Self.sample($0)) }
                        .onEnded { finish(Self.sample($0)) }
                )
        case "magnify":
            content.simultaneousGesture(
                MagnifyGesture()
                    .onChanged { move(Sample(at: $0.startLocation, start: $0.startLocation, scale: Double($0.magnification))) }
                    .onEnded { finish(Sample(at: $0.startLocation, start: $0.startLocation, scale: Double($0.magnification))) }
            )
        case "rotate":
            content.simultaneousGesture(
                RotateGesture()
                    .onChanged { move(Sample(at: $0.startLocation, start: $0.startLocation, angle: $0.rotation.degrees)) }
                    .onEnded { finish(Sample(at: $0.startLocation, start: $0.startLocation, angle: $0.rotation.degrees)) }
            )
        case "longPress":
            content
                .contentShape(Rectangle())
                .onLongPressGesture(minimumDuration: min(max(mod.number("duration") ?? 0.5, 0.05), 20), maximumDistance: max(least, 10)) {
                    fired = true
                    send("changed", Sample())
                    send("ended", Sample())
                } onPressingChanged: { pressing in
                    if pressing {
                        fired = false
                        send("began", Sample())
                    } else {
                        Task { @MainActor in
                            if !fired { send("cancelled", Sample()) }
                        }
                    }
                }
        default:
            content
                .contentShape(Rectangle())
                .onTapGesture(count: Int(min(max(mod.number("count") ?? 1, 1), 5)), coordinateSpace: .local) { point in
                    send("ended", Sample(at: point, start: point))
                }
        }
    }

    private static func sample(_ value: DragGesture.Value) -> Sample {
        Sample(at: value.location, start: value.startLocation, speed: value.velocity)
    }

    private func move(_ sample: Sample) {
        if !active {
            active = true
            send("began", sample)
        }
        let now = Date()
        guard now.timeIntervalSince(stamp) > 0.012 else { return }
        stamp = now
        send("changed", sample)
    }

    private func finish(_ sample: Sample) {
        active = false
        send("ended", sample)
    }

    private func send(_ phase: String, _ sample: Sample) {
        guard let id = mod.string("event"), !id.isEmpty else { return }
        events.send(id, "set", .object([
            "phase": .string(phase),
            "x": .number(Double(sample.at.x)),
            "y": .number(Double(sample.at.y)),
            "startX": .number(Double(sample.start.x)),
            "startY": .number(Double(sample.start.y)),
            "vx": .number(Double(sample.speed.width)),
            "vy": .number(Double(sample.speed.height)),
            "scale": .number(sample.scale),
            "angle": .number(sample.angle),
        ]))
    }
}

struct SearchMod: ViewModifier {
    let mod: Mod
    @Environment(\.previewEvents) private var events
    @State private var echo: Echo<String>

    init(mod: Mod) {
        self.mod = mod
        _echo = State(initialValue: Echo(mod.string("text") ?? ""))
    }

    func body(content: Content) -> some View {
        content
            .searchable(text: Binding(get: { echo.shown }, set: { update($0) }), prompt: Text(verbatim: mod.string("prompt") ?? ""))
            .modifier(EchoSync(echo: $echo, incoming: mod.string("text") ?? ""))
    }

    private func update(_ value: String) {
        guard let id = mod.string("event"), !id.isEmpty else {
            echo.shown = value
            return
        }
        if echo.edit(value) {
            events.send(id, "set", .string(value))
        }
    }
}

struct MatchMod: ViewModifier {
    let mod: Mod
    @Environment(\.previewSpace) private var space

    func body(content: Content) -> some View {
        if let space {
            content.matchedGeometryEffect(id: mod.string("id") ?? "", in: space, isSource: mod.fields["source"]?.bool ?? true)
        } else {
            content
        }
    }
}

struct RowSelect: ViewModifier {
    let mod: Mod
    @Environment(\.previewEvents) private var events
    @Environment(\.editMode) private var editing

    func body(content: Content) -> some View {
        let on = mod.fields["on"]?.bool == true
        HStack(spacing: 12) {
            if editing?.wrappedValue.isEditing == true {
                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(on ? AnyShapeStyle(.tint) : AnyShapeStyle(.tertiary))
                    .imageScale(.large)
            }
            content.frame(maxWidth: .infinity, alignment: .leading)
        }
        .contentShape(Rectangle())
        .onTapGesture {
            if let id = mod.string("event"), !id.isEmpty { events.send(id, "tap", .null) }
        }
        .listRowBackground(on ? Color(uiColor: .systemGray4) : nil)
    }
}

final class PageCache {
    var pages: [String: ViewNode] = [:]
}

struct StackNode: View {
    let node: ViewNode
    let depth: Int
    @Environment(\.previewEvents) private var events
    @State private var path: [String] = []
    @State private var cache = PageCache()

    var body: some View {
        let _ = remember()
        NavigationStack(path: Binding(get: { path }, set: { change($0) })) {
            NodeList(nodes: node.children, depth: depth + 1)
                .navigationDestination(for: String.self) { id in
                    NodeList(nodes: cache.pages[id]?.children ?? [], depth: depth + 1)
                }
        }
        .onChange(of: node.label.map(\.id), initial: true) { _, ids in
            if path != ids { path = ids }
        }
    }

    private func remember() {
        for page in node.label {
            cache.pages[page.id] = page
        }
    }

    private func change(_ next: [String]) {
        guard next.count < path.count else { return }
        path = next
        guard next.count < node.label.count, let id = node.label[next.count].event else { return }
        events.send(id, "tap", .null)
    }
}

struct TabNode: View {
    let node: ViewNode
    let depth: Int
    @Environment(\.previewEvents) private var events
    @State private var echo: Echo<Int>

    init(node: ViewNode, depth: Int) {
        self.node = node
        self.depth = depth
        _echo = State(initialValue: Echo(TabNode.index(node)))
    }

    private static func index(_ node: ViewNode) -> Int {
        Int(min(max(node.number("selected") ?? 0, 0), 1000))
    }

    var body: some View {
        let selection = Binding(get: { echo.shown }, set: { update($0) })
        let tabs = Array(node.children.enumerated())
        Group {
            if node.string("style") == "page" || node.string("style") == "verticalPage" {
                TabView(selection: selection) {
                    ForEach(tabs, id: \.element.id) { index, child in
                        NodeView(node: child, depth: depth + 1).tag(index)
                    }
                }
                .tabViewStyle(.page)
            } else if #available(iOS 18.0, *) {
                TabView(selection: selection) {
                    ForEach(tabs, id: \.element.id) { index, child in
                        Tab(value: index, role: child.string("role") == "search" ? .search : nil) {
                            NodeView(node: child, depth: depth + 1)
                        } label: {
                            Primitives.label(child.mod("tabItem")?.nodes ?? [])
                        }
                    }
                }
            } else {
                TabView(selection: selection) {
                    ForEach(tabs, id: \.element.id) { index, child in
                        NodeView(node: child, depth: depth + 1)
                            .tabItem {
                                Primitives.label(child.mod("tabItem")?.nodes ?? [])
                            }
                            .tag(index)
                    }
                }
            }
        }
        .modifier(EchoSync(echo: $echo, incoming: TabNode.index(node)))
    }

    private func update(_ value: Int) {
        guard let id = node.event else {
            echo.shown = value
            return
        }
        if echo.edit(value) {
            events.send(id, "set", .number(Double(value)))
        }
    }
}

struct NodeList: View {
    let nodes: [ViewNode]
    let depth: Int
    @Environment(\.previewEvents) private var events

    var body: some View {
        if nodes.contains(where: { $0.has("move") || $0.removal != nil }) {
            ForEach(nodes) { node in
                NodeView(node: node, depth: depth)
                    .moveDisabled(!node.has("move"))
                    .deleteDisabled(node.removal == nil)
            }
            .onMove(perform: move)
            .onDelete(perform: delete)
        } else {
            ForEach(nodes) { node in
                NodeView(node: node, depth: depth)
            }
        }
    }

    private func delete(_ rows: IndexSet) {
        for row in rows where nodes.indices.contains(row) {
            if let id = nodes[row].removal { events.send(id, "tap", .null) }
        }
    }

    private func move(_ rows: IndexSet, to target: Int) {
        guard let row = rows.first, nodes.indices.contains(row), let mod = nodes[row].mod("move"), let id = mod.string("event") else { return }
        let base = row - Int(mod.value("index"))
        events.send(id, "set", .number(Double(max(0, target - base))))
    }
}

extension ViewNode {
    var removal: String? {
        mods.first { $0.kind == "swipe" && $0.fields["remove"]?.bool == true }?.nodes.first?.event
    }
}
