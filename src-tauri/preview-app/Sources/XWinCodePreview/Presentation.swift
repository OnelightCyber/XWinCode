import SwiftUI

struct Presented: Identifiable {
    let id: String
    let kind: String
    let mod: Mod

    var alert: Bool { kind == "alert" }
    var dialog: Bool { kind == "dialog" }
    var cover: Bool { kind == "cover" }

    static func find(in nodes: [ViewNode]) -> Presented? {
        for node in nodes {
            if let hit = find(in: node) { return hit }
        }
        return nil
    }

    private static func find(in node: ViewNode) -> Presented? {
        for mod in node.mods {
            if mod.kind == "present" {
                if mod.string("kind") == "popover" { continue }
                if let id = mod.string("event"), !id.isEmpty {
                    return Presented(id: id, kind: mod.string("kind") ?? "sheet", mod: mod)
                }
            } else if let hit = find(in: mod.nodes) {
                return hit
            }
        }
        return find(in: node.children) ?? find(in: node.label)
    }
}

struct SheetStyle {
    var detents: Set<PresentationDetent> = [.large]
    var grabber: Visibility = .automatic
    var radius: CGFloat?
    var color: Color?
    var material: Material?
    var locked = false
    var popover = false

    init(nodes: [ViewNode]) {
        read(nodes, level: 0)
    }

    private mutating func read(_ nodes: [ViewNode], level: Int) {
        guard level < 7 else { return }
        for node in nodes {
            for mod in node.mods where mod.kind == "sheetStyle" {
                let sizes = (mod.fields["detents"]?.array ?? []).compactMap(SheetStyle.detent)
                if !sizes.isEmpty { detents = Set(sizes) }
                if let shown = mod.fields["grabber"]?.bool { grabber = shown ? .visible : .hidden }
                if let value = mod.size("radius") { radius = value }
                if let value = Palette.color(mod.fields["color"]) { color = value }
                if let value = Palette.material(mod.string("material")) { material = value }
                if let value = mod.fields["locked"]?.bool { locked = value }
                if let value = mod.fields["popover"]?.bool { popover = value }
            }
            read(node.children, level: level + 1)
        }
    }

    private static func detent(_ value: JSONValue) -> PresentationDetent? {
        if let part = value.object?["fraction"]?.number { return .fraction(min(max(part, 0.05), 1)) }
        switch value {
        case .string("medium"): return .medium
        case .string("large"): return .large
        case .number(let height): return .height(CGFloat(min(max(height, 60), 2000)))
        default: return nil
        }
    }
}

struct PresentHost<Content: View>: View {
    let nodes: [ViewNode]
    let depth: Int
    let content: Content
    @Environment(\.previewEvents) private var events
    @State private var closed: String?
    @State private var answered = false

    init(nodes: [ViewNode], depth: Int, @ViewBuilder content: () -> Content) {
        self.nodes = nodes
        self.depth = depth
        self.content = content()
    }

    var body: some View {
        let found = depth > ViewNode.maxDepth ? nil : Presented.find(in: nodes)
        content
            .sheet(item: item(found) { !$0.alert && !$0.dialog && !$0.cover }) { shown in
                page(shown)
            }
            .fullScreenCover(item: item(found) { $0.cover }) { shown in
                page(shown)
            }
            .alert(title(found), isPresented: flag(found) { $0.alert }, presenting: found) { shown in
                actions(shown)
            } message: { shown in
                message(shown)
            }
            .confirmationDialog(title(found), isPresented: flag(found) { $0.dialog }, titleVisibility: found?.mod.string("title") == nil ? .hidden : .visible, presenting: found) { shown in
                actions(shown)
            } message: { shown in
                message(shown)
            }
            .onChange(of: found?.id) { _, _ in
                closed = nil
                answered = false
            }
    }

    private func page(_ shown: Presented) -> AnyView {
        SheetPage.make(shown.mod.nodes, depth: depth)
    }

    private func title(_ found: Presented?) -> Text {
        Text(verbatim: found?.mod.string("title") ?? "")
    }

    @ViewBuilder
    private func actions(_ shown: Presented) -> some View {
        ForEach(shown.mod.nodes) { node in
            if node.type == "Button" {
                Button(role: ButtonNode.role(node)) {
                    answered = true
                    events.send(node.event ?? shown.id, "tap", .null)
                } label: {
                    Text(verbatim: node.string("title") ?? Primitives.extract(node.label).title ?? "")
                }
            } else {
                NodeView(node: node, depth: depth + 1)
            }
        }
    }

    @ViewBuilder
    private func message(_ shown: Presented) -> some View {
        if let text = Primitives.extract(shown.mod.extra).title {
            Text(verbatim: text)
        }
    }

    private func item(_ found: Presented?, _ test: @escaping (Presented) -> Bool) -> Binding<Presented?> {
        Binding(
            get: { found.flatMap { test($0) && $0.id != closed ? $0 : nil } },
            set: { value in
                guard value == nil, let found, test(found), found.id != closed else { return }
                closed = found.id
                events.send(found.id, "tap", .null)
            }
        )
    }

    private func flag(_ found: Presented?, _ test: @escaping (Presented) -> Bool) -> Binding<Bool> {
        Binding(
            get: { found.map { test($0) && $0.id != closed } ?? false },
            set: { value in
                guard !value, let found, test(found), found.id != closed else { return }
                closed = found.id
                Task { @MainActor in
                    if !answered {
                        events.send(found.id, "tap", .null)
                    }
                }
            }
        )
    }
}

struct MenuItems: View {
    let nodes: [ViewNode]
    let depth: Int
    @Environment(\.previewEvents) private var events

    var body: some View {
        ForEach(nodes) { node in
            row(node)
        }
    }

    private func row(_ node: ViewNode) -> AnyView {
        guard depth <= ViewNode.maxDepth else { return AnyView(EmptyView()) }
        switch node.type {
        case "Button" where node.bool("menu") == true:
            return AnyView(Menu {
                MenuItems(nodes: node.children, depth: depth + 1)
            } label: {
                title(node)
            })
        case "Button":
            return AnyView(
                Button(role: ButtonNode.role(node)) {
                    if let id = node.event { events.send(id, "tap", .null) }
                } label: {
                    title(node)
                }
                .disabled(node.has("disabled"))
            )
        case "Section":
            return AnyView(Section(node.string("header") ?? "") {
                MenuItems(nodes: node.children, depth: depth + 1)
            })
        case "Group":
            return AnyView(MenuItems(nodes: node.children, depth: depth + 1))
        default:
            return AnyView(NodeView(node: node, depth: depth + 1))
        }
    }

    private func title(_ node: ViewNode) -> some View {
        Primitives.label(node.label, fallback: node.string("title") ?? "")
    }
}

@MainActor
enum SheetPage {
    static func make(_ nodes: [ViewNode], depth: Int) -> AnyView {
        let style = SheetStyle(nodes: nodes)
        let inner = PresentHost(nodes: nodes, depth: depth + 1) {
            AnyView(NodeList(nodes: nodes, depth: depth + 1))
        }
        let view = AnyView(
            inner
                .presentationDetents(style.detents)
                .presentationDragIndicator(style.grabber)
                .presentationCornerRadius(style.radius)
                .presentationCompactAdaptation(style.popover ? .popover : .automatic)
                .interactiveDismissDisabled(style.locked)
        )
        if let material = style.material {
            return AnyView(view.presentationBackground(material))
        }
        if let color = style.color {
            return AnyView(view.presentationBackground(color))
        }
        return view
    }
}

struct PopoverMod: ViewModifier {
    let mod: Mod
    let depth: Int
    @Environment(\.previewEvents) private var events
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .popover(isPresented: Binding(get: { shown }, set: { close($0) })) {
                SheetPage.make(mod.nodes, depth: depth)
            }
            .onAppear { shown = true }
            .onChange(of: mod.string("event")) { _, _ in shown = true }
    }

    private func close(_ value: Bool) {
        guard !value, shown else { return }
        shown = false
        if let id = mod.string("event"), !id.isEmpty { events.send(id, "tap", .null) }
    }
}
