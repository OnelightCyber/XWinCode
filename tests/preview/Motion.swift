import SwiftUI

enum Beat: CaseIterable {
    case small, big
}

struct Y01_Phases: View {
    var body: some View {
        PhaseAnimator(Beat.allCases) { beat in
            Text("phase-\(beat == .big ? "big" : "small")")
                .scaleEffect(beat == .big ? 1.4 : 1)
        } animation: { _ in
            .linear(duration: 0.2)
        }
    }
}

struct Y02_PhaseTrigger: View {
    @State private var count = 0

    var body: some View {
        VStack {
            Color.red
                .frame(width: 60, height: 60)
                .phaseAnimator([0, 1, 2], trigger: count) { content, step in
                    content.offset(y: Double(step) * -20)
                    Text("step-\(step)")
                } animation: { step in
                    step == 1 ? .bouncy : .easeOut(duration: 0.3)
                }
            Button("go") { count += 1 }
        }
    }
}

struct Pose {
    var scale = 1.0
    var angle = Angle.zero
}

struct Y03_Keyframes: View {
    @State private var count = 0

    var body: some View {
        VStack {
            Image(systemName: "bell.fill")
                .keyframeAnimator(initialValue: Pose(), trigger: count) { content, pose in
                    VStack {
                        content.scaleEffect(pose.scale).rotationEffect(pose.angle)
                        Text("scale-\(String(format: "%.1f", pose.scale))")
                        Text("angle-\(Int(pose.angle.degrees))")
                    }
                } keyframes: { _ in
                    KeyframeTrack(\.scale) {
                        LinearKeyframe(2.0, duration: 0.2)
                        CubicKeyframe(1.0, duration: 0.3)
                    }
                    KeyframeTrack(\.angle) {
                        MoveKeyframe(.degrees(0))
                        LinearKeyframe(.degrees(0), duration: 0.2)
                        SpringKeyframe(.degrees(90), duration: 0.4)
                    }
                }
            Button("go") { count += 1 }
        }
    }
}

struct Y04_Symbols: View {
    @Namespace private var space
    @State private var likes = 3
    @State private var open = false

    var body: some View {
        VStack {
            Image(systemName: "heart.fill").symbolEffect(.bounce, value: likes)
            Image(systemName: "wifi").symbolEffect(.pulse)
            Text("\(likes)").contentTransition(.numericText())
            if open {
                RoundedRectangle(cornerRadius: 24)
                    .fill(.orange)
                    .matchedGeometryEffect(id: "hero", in: space)
                    .frame(width: 260, height: 260)
            } else {
                HStack {
                    RoundedRectangle(cornerRadius: 10)
                        .fill(.orange)
                        .matchedGeometryEffect(id: "hero", in: space)
                        .frame(width: 60, height: 60)
                    Spacer()
                }
            }
            if !open {
                Text("leaving").transition(.asymmetric(insertion: .move(edge: .leading), removal: .opacity))
            }
            Button("like") { withAnimation { likes += 7 } }
            Button("open") { withAnimation(.easeInOut(duration: 0.6)) { open.toggle() } }
        }
        .padding()
    }
}

struct Y05_Repeat: View {
    @State private var on = false

    var body: some View {
        Circle()
            .fill(.blue)
            .frame(width: 80, height: 80)
            .scaleEffect(on ? 1.5 : 1)
            .animation(.easeInOut(duration: 0.5).repeatForever(autoreverses: true).delay(0.1), value: on)
            .onAppear { on = true }
    }
}

struct Y06_Rows: View {
    @State private var items = ["one", "two", "three"]

    var body: some View {
        VStack(spacing: 12) {
            ForEach(items, id: \.self) { item in
                Text("row-\(item)").padding().background(.yellow)
            }
            Button("top") { withAnimation { items.insert("zero", at: 0) } }
            Button("flip") { withAnimation { items.reverse() } }
            Button("cut") { withAnimation { _ = items.removeFirst() } }
        }
    }
}
