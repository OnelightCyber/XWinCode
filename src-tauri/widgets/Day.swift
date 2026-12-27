import SwiftUI
import WidgetKit

struct TemplateEntry: TimelineEntry {
    let date: Date

    var progress: Double {
        let start = Calendar.current.startOfDay(for: date)
        return min(max(date.timeIntervalSince(start) / 86_400, 0), 1)
    }
}

struct TemplateProvider: TimelineProvider {
    func placeholder(in context: Context) -> TemplateEntry {
        TemplateEntry(date: .now)
    }

    func getSnapshot(in context: Context, completion: @escaping (TemplateEntry) -> Void) {
        completion(TemplateEntry(date: .now))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TemplateEntry>) -> Void) {
        let entries = (0..<24).map { step in
            TemplateEntry(date: Date.now.addingTimeInterval(Double(step) * 900))
        }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

struct TemplateView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TemplateEntry

    private var percent: String {
        "\(Int(entry.progress * 100))%"
    }

    var body: some View {
        switch family {
        case .accessoryCircular:
            Gauge(value: entry.progress) {
                Image(systemName: "sun.max.fill")
            } currentValueLabel: {
                Text(percent)
            }
            .gaugeStyle(.accessoryCircularCapacity)
        case .accessoryRectangular:
            VStack(alignment: .leading) {
                Text("%day%").font(.headline)
                ProgressView(value: entry.progress)
                Text(percent).font(.caption)
            }
        case .systemSmall:
            VStack(spacing: 10) {
                ring(width: 11)
                Text("%day%").font(.caption).foregroundStyle(.secondary)
            }
        default:
            HStack(spacing: 20) {
                ring(width: 14)
                VStack(alignment: .leading, spacing: 6) {
                    Text("%day%").font(.headline)
                    Text(entry.date, style: .date).foregroundStyle(.secondary)
                    ProgressView(value: entry.progress).tint(.orange)
                }
            }
        }
    }

    private func ring(width: CGFloat) -> some View {
        ZStack {
            Circle().stroke(.orange.opacity(0.2), lineWidth: width)
            Circle()
                .trim(from: 0, to: entry.progress)
                .stroke(.orange, style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Text(percent).font(.title3.bold())
        }
        .padding(width / 2)
    }
}

@main
struct Template: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "Template", provider: TemplateProvider()) { entry in
            TemplateView(entry: entry)
                .containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("%title%")
        .supportedFamilies([%families%])
    }
}
