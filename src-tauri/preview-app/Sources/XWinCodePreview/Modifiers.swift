import SwiftUI

@MainActor
enum Modifiers {
    static func apply(_ node: ViewNode, to base: AnyView, depth: Int, events: PreviewEvents) -> AnyView {
        var view = base
        for mod in node.mods {
            view = apply(mod, to: view, depth: depth, events: events)
        }
        return AnyView(view.disabled(node.has("disabled")))
    }

    private static func apply(_ mod: Mod, to view: AnyView, depth: Int, events: PreviewEvents) -> AnyView {
        switch mod.kind {
        case "padding":
            let insets = EdgeInsets(
                top: mod.value("top"),
                leading: mod.value("leading"),
                bottom: mod.value("bottom"),
                trailing: mod.value("trailing")
            )
            return AnyView(view.padding(insets))
        case "frame":
            return frame(mod, view)
        case "font":
            guard let font = Typography.font(mod.fields["font"]) else { return view }
            return AnyView(view.font(font))
        case "bold":
            return AnyView(view.bold())
        case "italic":
            return AnyView(view.italic())
        case "fontWeight":
            guard let weight = Typography.weight(mod.string("weight")) else { return view }
            return AnyView(view.fontWeight(weight))
        case "fontDesign":
            guard let design = Typography.design(mod.string("design")) else { return view }
            return AnyView(view.fontDesign(design))
        case "monospaced":
            return AnyView(view.monospaced())
        case "underline":
            return AnyView(view.underline())
        case "strikethrough":
            return AnyView(view.strikethrough())
        case "textCase":
            return AnyView(view.textCase(mod.string("value") == "lowercase" ? .lowercase : .uppercase))
        case "lineSpacing":
            return AnyView(view.lineSpacing(mod.value("value")))
        case "foreground":
            guard let style = Palette.style(mod.fields["color"]) else { return view }
            return AnyView(view.foregroundStyle(style))
        case "tint":
            guard let color = Palette.color(mod.fields["color"]) else { return view }
            return AnyView(view.tint(color))
        case "background":
            return background(mod, view, depth: depth)
        case "overlay":
            let alignment = Layout.alignment(mod.string("alignment"))
            return AnyView(view.overlay(alignment: alignment) {
                NodeList(nodes: mod.nodes, depth: depth + 1)
            })
        case "clip":
            guard let shape = ShapeKind.make(mod.fields["shape"]) else { return view }
            return AnyView(view.clipShape(shape))
        case "cornerRadius":
            let radius = max(mod.value("radius"), 0)
            return AnyView(view.clipShape(RoundedRectangle(cornerRadius: radius, style: .circular)))
        case "border":
            let style = Palette.style(mod.fields["color"]) ?? AnyShapeStyle(Color.primary)
            return AnyView(view.border(style, width: max(mod.value("width", default: 1), 0)))
        case "shadow":
            let color = Palette.color(mod.fields["color"]) ?? Color.black.opacity(0.33)
            let radius = min(max(mod.value("radius"), 0), 1000)
            return AnyView(view.shadow(color: color, radius: radius, x: mod.value("x"), y: mod.value("y")))
        case "opacity":
            return AnyView(view.opacity(min(max(mod.number("value") ?? 1, 0), 1)))
        case "animation":
            return AnyView(view.animation(Motion.animation(mod.fields["curve"]), value: mod.string("value") ?? ""))
        case "transition":
            let enter = Motion.transition(mod.string("kind"), edge: mod.string("edge"))
            guard let leave = mod.string("leave") else { return AnyView(view.transition(enter)) }
            return AnyView(view.transition(.asymmetric(insertion: enter, removal: Motion.transition(leave, edge: mod.string("leaveEdge")))))
        case "symbolEffect":
            return SymbolMotion.apply(mod, to: view)
        case "content":
            return SymbolMotion.content(mod.string("kind"), view)
        case "match":
            return AnyView(view.modifier(MatchMod(mod: mod)))
        case "offset":
            return AnyView(view.offset(x: mod.value("x"), y: mod.value("y")))
        case "rotation":
            return AnyView(view.rotationEffect(.degrees(mod.number("degrees") ?? 0)))
        case "scale":
            return AnyView(view.scaleEffect(mod.value("value", default: 1)))
        case "align":
            return AnyView(view.multilineTextAlignment(Layout.text(mod.string("value"))))
        case "lineLimit":
            let limit = mod.number("value").map { Int(min(max($0, 0), 10_000)) }
            let least = mod.number("min").map { Int(min(max($0, 0), 10_000)) } ?? 0
            if least > 0, let limit, limit >= least { return AnyView(view.lineLimit(least...limit)) }
            if least > 0 { return AnyView(view.lineLimit(least...)) }
            return AnyView(view.lineLimit(limit.flatMap { $0 > 0 ? $0 : nil }))
        case "buttonStyle":
            return buttonStyle(mod.string("value"), view)
        case "controlSize":
            return AnyView(view.controlSize(controlSize(mod.string("value"))))
        case "navTitle":
            return AnyView(
                view
                    .navigationTitle(mod.string("title") ?? "")
                    .navigationBarTitleDisplayMode(titleMode(mod.string("mode")))
            )
        case "ignoresSafeArea":
            return AnyView(view.ignoresSafeArea())
        case "scheme":
            return AnyView(view.preferredColorScheme(scheme(mod.string("value"))))
        case "aspect":
            let ratio = mod.number("ratio").flatMap { $0 > 0 ? CGFloat(min($0, 100_000)) : nil }
            let mode: ContentMode = mod.string("mode") == "fill" ? .fill : .fit
            return AnyView(view.aspectRatio(ratio, contentMode: mode))
        case "imageScale":
            return AnyView(view.imageScale(imageScale(mod.string("value"))))
        case "hidden":
            return AnyView(view.hidden())
        case "listStyle":
            return listStyle(mod.string("value"), view)
        case "pickerStyle":
            return pickerStyle(mod.string("value"), view)
        case "textFieldStyle":
            return textFieldStyle(mod.string("value"), view)
        case "onTap":
            guard let id = mod.string("event"), !id.isEmpty else { return view }
            return AnyView(view.onTapGesture(count: Int(min(max(mod.number("count") ?? 1, 1), 5)), coordinateSpace: .local) { point in
                events.send(id, "tap", .object(["x": .number(Double(point.x)), "y": .number(Double(point.y))]))
            })
        case "gesture":
            return AnyView(view.modifier(PreviewGesture(mod: mod)))
        case "present":
            guard mod.string("kind") == "popover" else { return view }
            return AnyView(view.modifier(PopoverMod(mod: mod, depth: depth)))
        case "menu":
            let items = MenuItems(nodes: mod.nodes, depth: depth + 1)
            if mod.extra.isEmpty {
                return AnyView(view.contextMenu { items })
            }
            return AnyView(view.contextMenu { items } preview: { NodeList(nodes: mod.extra, depth: depth + 1) })
        case "swipe":
            guard mod.fields["remove"]?.bool != true else { return view }
            return AnyView(view.swipeActions(edge: mod.string("edge") == "leading" ? .leading : .trailing, allowsFullSwipe: mod.fields["full"]?.bool ?? true) {
                NodeList(nodes: mod.nodes, depth: depth + 1)
            })
        case "refresh":
            return AnyView(view.refreshable {
                if let id = mod.string("event"), !id.isEmpty { events.send(id, "tap", .null) }
                try? await Task.sleep(for: .milliseconds(900))
            })
        case "select":
            return AnyView(view.modifier(RowSelect(mod: mod)))
        case "toolbar":
            return toolbar(mod, view, depth: depth)
        case "inset":
            return inset(mod, view, depth: depth)
        case "accessory":
            return Glass26.accessory(mod.nodes, view, depth: depth)
        case "glass":
            return Glass26.effect(mod, view)
        case "effect":
            return effect(mod, view)
        case "position":
            return AnyView(view.position(x: mod.value("x"), y: mod.value("y")))
        case "badge":
            return AnyView(view.badge(Text(verbatim: mod.string("text") ?? "")))
        case "search":
            return AnyView(view.modifier(SearchMod(mod: mod)))
        case "mask":
            return AnyView(view.mask {
                NodeList(nodes: mod.nodes, depth: depth + 1)
            })
        case "track":
            return AnyView(view.tracking(mod.value("value")))
        case "baseline":
            return AnyView(view.baselineOffset(mod.value("value")))
        case "digits":
            return AnyView(view.monospacedDigit())
        case "shrink":
            return AnyView(view.minimumScaleFactor(min(max(mod.value("value", default: 1), 0.05), 1)))
        case "fixed":
            return AnyView(view.fixedSize(horizontal: mod.fields["x"]?.bool == true, vertical: mod.fields["y"]?.bool == true))
        case "priority":
            return AnyView(view.layoutPriority(mod.number("value") ?? 0))
        case "z":
            return AnyView(view.zIndex(mod.number("value") ?? 0))
        case "blend":
            return AnyView(view.blendMode(Blends.mode(mod.string("value"))))
        case "multiply":
            guard let color = Palette.color(mod.fields["color"]) else { return view }
            return AnyView(view.colorMultiply(color))
        case "redacted":
            return AnyView(view.redacted(reason: .placeholder))
        case "relative":
            return relative(mod, view)
        case "contentPad":
            return AnyView(
                view
                    .contentMargins(.top, mod.value("top"), for: .scrollContent)
                    .contentMargins(.bottom, mod.value("bottom"), for: .scrollContent)
                    .contentMargins(.leading, mod.value("leading"), for: .scrollContent)
                    .contentMargins(.trailing, mod.value("trailing"), for: .scrollContent)
            )
        case "listGap":
            if let row = mod.number("row") {
                return AnyView(view.listRowSpacing(CGFloat(max(row, 0))))
            }
            return AnyView(view.listSectionSpacing(CGFloat(max(mod.number("section") ?? 18, 0))))
        case "prominent":
            return AnyView(view.headerProminence(.increased))
        case "borderShape":
            return borderShape(mod, view)
        case "toggleStyle":
            return mod.string("value") == "button" ? AnyView(view.toggleStyle(.button)) : AnyView(view.toggleStyle(.switch))
        case "labelsHidden":
            return AnyView(view.labelsHidden())
        case "symbolVariant":
            return AnyView(view.symbolVariant(Blends.variant(mod.string("value"))))
        case "bars":
            var out = view
            if mod.fields["nav"]?.bool == true { out = AnyView(out.toolbar(.hidden, for: .navigationBar)) }
            if mod.fields["tab"]?.bool == true { out = AnyView(out.toolbar(.hidden, for: .tabBar)) }
            if mod.fields["back"]?.bool == true { out = AnyView(out.navigationBarBackButtonHidden(true)) }
            return out
        case "gridSpan":
            return AnyView(view.gridCellColumns(max(1, Int(min(mod.number("value") ?? 1, 64)))))
        case "scrollBg":
            return AnyView(view.scrollContentBackground(mod.fields["hidden"]?.bool == true ? .hidden : .automatic))
        case "rowSep":
            return AnyView(view.listRowSeparator(mod.fields["hidden"]?.bool == true ? .hidden : .automatic))
        case "rowInsets":
            let insets = EdgeInsets(
                top: mod.value("top"),
                leading: mod.value("leading"),
                bottom: mod.value("bottom"),
                trailing: mod.value("trailing")
            )
            return AnyView(view.listRowInsets(insets))
        case "rowBg":
            if !mod.nodes.isEmpty {
                return AnyView(view.listRowBackground(NodeList(nodes: mod.nodes, depth: depth + 1)))
            }
            guard let fill = Palette.color(mod.fields["color"]) else { return view }
            return AnyView(view.listRowBackground(fill))
        default:
            return view
        }
    }

    private static func borderShape(_ mod: Mod, _ view: AnyView) -> AnyView {
        switch mod.string("value") {
        case "capsule":
            return AnyView(view.buttonBorderShape(.capsule))
        case "circle":
            return AnyView(view.buttonBorderShape(.circle))
        case "roundedRectangle":
            guard let radius = mod.number("radius") else { return AnyView(view.buttonBorderShape(.roundedRectangle)) }
            return AnyView(view.buttonBorderShape(.roundedRectangle(radius: CGFloat(min(max(radius, 0), 1000)))))
        default:
            return view
        }
    }

    private static func relative(_ mod: Mod, _ view: AnyView) -> AnyView {
        func rule(_ key: String) -> (scale: CGFloat, plus: CGFloat)? {
            guard let fields = mod.fields[key]?.object, let scale = fields["scale"]?.number else { return nil }
            return (CGFloat(scale), CGFloat(fields["plus"]?.number ?? 0))
        }
        let across = rule("x")
        let down = rule("y")
        var axes: Axis.Set = []
        if across != nil { axes.insert(.horizontal) }
        if down != nil { axes.insert(.vertical) }
        return AnyView(
            view.containerRelativeFrame(axes, alignment: Layout.alignment(mod.string("alignment"))) { length, axis in
                guard let rule = axis == .horizontal ? across : down else { return length }
                return max(length * rule.scale + rule.plus, 0)
            }
        )
    }

    private static func toolbar(_ mod: Mod, _ view: AnyView, depth: Int) -> AnyView {
        func placed(_ test: (String) -> Bool) -> [ViewNode] {
            mod.nodes.filter { test($0.string("placement") ?? "automatic") }.flatMap(\.children)
        }
        let isLeading: (String) -> Bool = { $0.lowercased().contains("leading") || $0 == "cancellationAction" || $0 == "navigation" }
        let isBottom: (String) -> Bool = { $0 == "bottomBar" || $0 == "status" }
        let leading = placed(isLeading)
        let bottom = placed(isBottom)
        let principal = placed { $0 == "principal" }
        let trailing = placed { !isLeading($0) && !isBottom($0) && $0 != "principal" && $0 != "keyboard" }
        return AnyView(
            view.toolbar {
                if !leading.isEmpty {
                    ToolbarItemGroup(placement: .topBarLeading) {
                        NodeList(nodes: leading, depth: depth + 1)
                    }
                }
                if !principal.isEmpty {
                    ToolbarItem(placement: .principal) {
                        NodeList(nodes: principal, depth: depth + 1)
                    }
                }
                if !trailing.isEmpty {
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        NodeList(nodes: trailing, depth: depth + 1)
                    }
                }
                if !bottom.isEmpty {
                    ToolbarItemGroup(placement: .bottomBar) {
                        NodeList(nodes: bottom, depth: depth + 1)
                    }
                }
            }
        )
    }

    private static func inset(_ mod: Mod, _ view: AnyView, depth: Int) -> AnyView {
        switch mod.string("edge") {
        case "top":
            return AnyView(view.safeAreaInset(edge: .top) {
                NodeList(nodes: mod.nodes, depth: depth + 1)
            })
        case "leading":
            return AnyView(view.safeAreaInset(edge: .leading) {
                NodeList(nodes: mod.nodes, depth: depth + 1)
            })
        case "trailing":
            return AnyView(view.safeAreaInset(edge: .trailing) {
                NodeList(nodes: mod.nodes, depth: depth + 1)
            })
        default:
            return AnyView(view.safeAreaInset(edge: .bottom) {
                NodeList(nodes: mod.nodes, depth: depth + 1)
            })
        }
    }

    private static func effect(_ mod: Mod, _ view: AnyView) -> AnyView {
        let value = mod.number("value") ?? 0
        switch mod.string("kind") {
        case "blur":
            return AnyView(view.blur(radius: CGFloat(min(max(value, 0), 500))))
        case "brightness":
            return AnyView(view.brightness(min(max(value, -1), 1)))
        case "contrast":
            return AnyView(view.contrast(min(max(value, 0), 10)))
        case "saturation":
            return AnyView(view.saturation(min(max(value, 0), 10)))
        case "grayscale":
            return AnyView(view.grayscale(min(max(value, 0), 1)))
        case "hueRotation":
            return AnyView(view.hueRotation(.degrees(value)))
        case "colorInvert":
            return AnyView(view.colorInvert())
        default:
            return view
        }
    }

    private static func frame(_ mod: Mod, _ view: AnyView) -> AnyView {
        let alignment = Layout.alignment(mod.string("alignment"))
        let minWidth = mod.size("minWidth")
        let minHeight = mod.size("minHeight")
        var maxWidth = mod.limit("maxWidth")
        var maxHeight = mod.limit("maxHeight")
        if let low = minWidth, let high = maxWidth, high < low {
            maxWidth = low
        }
        if let low = minHeight, let high = maxHeight, high < low {
            maxHeight = low
        }
        let fixed = view.frame(width: mod.size("width"), height: mod.size("height"), alignment: alignment)
        return AnyView(
            fixed.frame(
                minWidth: minWidth,
                maxWidth: maxWidth,
                minHeight: minHeight,
                maxHeight: maxHeight,
                alignment: alignment
            )
        )
    }

    private static func background(_ mod: Mod, _ view: AnyView, depth: Int) -> AnyView {
        if !mod.nodes.isEmpty {
            return AnyView(view.background {
                NodeList(nodes: mod.nodes, depth: depth + 1)
            })
        }
        let shape = ShapeKind.make(mod.fields["shape"])
        if let material = Palette.material(mod.string("material")) {
            if let shape {
                return AnyView(view.background(material, in: shape))
            }
            return AnyView(view.background(material))
        }
        if let style = Palette.style(mod.fields["color"]) {
            if let shape {
                return AnyView(view.background(style, in: shape))
            }
            return AnyView(view.background(style))
        }
        if let shape {
            return AnyView(view.background(in: shape))
        }
        return view
    }

    private static func buttonStyle(_ name: String?, _ view: AnyView) -> AnyView {
        switch name {
        case "borderedProminent": return AnyView(view.buttonStyle(.borderedProminent))
        case "bordered": return AnyView(view.buttonStyle(.bordered))
        case "plain", "custom": return AnyView(view.buttonStyle(.plain))
        case "borderless": return AnyView(view.buttonStyle(.borderless))
        case "glass": return Glass26.button(false, view)
        case "glassProminent": return Glass26.button(true, view)
        default: return AnyView(view.buttonStyle(.automatic))
        }
    }

    private static func listStyle(_ name: String?, _ view: AnyView) -> AnyView {
        switch name {
        case "insetGrouped": return AnyView(view.listStyle(.insetGrouped))
        case "plain": return AnyView(view.listStyle(.plain))
        case "grouped": return AnyView(view.listStyle(.grouped))
        case "inset": return AnyView(view.listStyle(.inset))
        case "sidebar": return AnyView(view.listStyle(.sidebar))
        default: return AnyView(view.listStyle(.automatic))
        }
    }

    private static func pickerStyle(_ name: String?, _ view: AnyView) -> AnyView {
        switch name {
        case "segmented": return AnyView(view.pickerStyle(.segmented))
        case "menu": return AnyView(view.pickerStyle(.menu))
        case "wheel": return AnyView(view.pickerStyle(.wheel))
        case "inline": return AnyView(view.pickerStyle(.inline))
        default: return AnyView(view.pickerStyle(.automatic))
        }
    }

    private static func textFieldStyle(_ name: String?, _ view: AnyView) -> AnyView {
        switch name {
        case "roundedBorder": return AnyView(view.textFieldStyle(.roundedBorder))
        case "plain": return AnyView(view.textFieldStyle(.plain))
        default: return AnyView(view.textFieldStyle(.automatic))
        }
    }

    private static func controlSize(_ name: String?) -> ControlSize {
        switch name {
        case "mini": return .mini
        case "small": return .small
        case "large": return .large
        case "extraLarge": return .extraLarge
        default: return .regular
        }
    }

    private static func titleMode(_ name: String?) -> NavigationBarItem.TitleDisplayMode {
        switch name {
        case "large": return .large
        case "inline": return .inline
        default: return .automatic
        }
    }

    private static func scheme(_ name: String?) -> ColorScheme? {
        switch name {
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }

    private static func imageScale(_ name: String?) -> Image.Scale {
        switch name {
        case "small": return .small
        case "large": return .large
        default: return .medium
        }
    }
}

enum Blends {
    static func mode(_ name: String?) -> BlendMode {
        switch name {
        case "multiply": return .multiply
        case "screen": return .screen
        case "overlay": return .overlay
        case "darken": return .darken
        case "lighten": return .lighten
        case "colorDodge": return .colorDodge
        case "colorBurn": return .colorBurn
        case "softLight": return .softLight
        case "hardLight": return .hardLight
        case "difference": return .difference
        case "exclusion": return .exclusion
        case "hue": return .hue
        case "saturation": return .saturation
        case "color": return .color
        case "luminosity": return .luminosity
        case "plusLighter": return .plusLighter
        case "plusDarker": return .plusDarker
        case "sourceAtop": return .sourceAtop
        case "destinationOver": return .destinationOver
        case "destinationOut": return .destinationOut
        default: return .normal
        }
    }

    static func variant(_ name: String?) -> SymbolVariants {
        switch name {
        case "fill": return .fill
        case "circle": return .circle
        case "square": return .square
        case "slash": return .slash
        case "rectangle": return .rectangle
        default: return .none
        }
    }
}
