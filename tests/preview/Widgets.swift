import SwiftUI
import WidgetKit
import AppIntents

struct StepsEntry: TimelineEntry {
    let date: Date
    let steps: Int
    var goal = 8000
}

struct StepsProvider: TimelineProvider {
    func placeholder(in context: Context) -> StepsEntry {
        StepsEntry(date: .now, steps: 1)
    }

    func getSnapshot(in context: Context, completion: @escaping (StepsEntry) -> Void) {
        completion(StepsEntry(date: .now, steps: 2))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<StepsEntry>) -> Void) {
        var entries: [StepsEntry] = []
        for hour in 0..<5 {
            let date = Calendar.current.date(byAdding: .hour, value: hour, to: .now)!
            entries.append(StepsEntry(date: date, steps: 6240 + hour))
        }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

struct StepsView: View {
    @Environment(\.widgetFamily) private var family
    var entry: StepsProvider.Entry

    var body: some View {
        switch family {
        case .accessoryCircular:
            Gauge(value: Double(entry.steps), in: 0...Double(entry.goal)) {
                Image(systemName: "figure.walk")
            }
            .gaugeStyle(.accessoryCircular)
        case .systemMedium:
            HStack {
                Text("wide \(entry.steps)")
                Spacer()
                Text("goal \(entry.goal)")
            }
        default:
            VStack(alignment: .leading) {
                Label("Steps", systemImage: "figure.walk").font(.caption)
                Spacer()
                Text("small \(entry.steps)").font(.title2.bold())
                ProgressView(value: 0.78)
            }
        }
    }
}

struct StepsWidget: Widget {
    let kind = "StepsWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: StepsProvider()) { entry in
            StepsView(entry: entry)
                .containerBackground(.orange.gradient, for: .widget)
        }
        .configurationDisplayName("Daily steps")
        .description("Your steps today.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular])
    }
}

struct CityIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "City"
    @Parameter(title: "City", default: "Paris") var city: String
}

struct CityEntry: TimelineEntry {
    let date: Date
    let city: String
}

struct CityProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> CityEntry { CityEntry(date: .now, city: "empty") }
    func snapshot(for configuration: CityIntent, in context: Context) async -> CityEntry { CityEntry(date: .now, city: "snapshot") }
    func timeline(for configuration: CityIntent, in context: Context) async -> Timeline<CityEntry> {
        try? await Task.sleep(for: .seconds(1))
        return Timeline(entries: [CityEntry(date: .now, city: "Hello \(configuration.city)")], policy: .never)
    }
}

struct CityWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "City", intent: CityIntent.self, provider: CityProvider()) { entry in
            Text(entry.city).containerBackground(for: .widget) { Color.blue }
        }
        .configurationDisplayName("City")
        .supportedFamilies([.systemSmall])
    }
}

@main
struct AllWidgets: WidgetBundle {
    var body: some Widget {
        StepsWidget()
        CityWidget()
    }
}

#Preview("Timeline", as: .systemMedium) {
    StepsWidget()
} timeline: {
    StepsEntry(date: .now, steps: 77)
    StepsEntry(date: .now, steps: 99)
}

struct Steps_Previews: PreviewProvider {
    static var previews: some View {
        StepsView(entry: StepsEntry(date: .now, steps: 55))
            .containerBackground(.fill.tertiary, for: .widget)
            .previewContext(WidgetPreviewContext(family: .systemMedium))
    }
}
