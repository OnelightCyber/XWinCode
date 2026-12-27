import SwiftUI
import WidgetKit

struct TemplateEntry: TimelineEntry {
    let date: Date

    var target: Date {
        let year = Calendar.current.component(.year, from: date)
        return Calendar.current.date(from: DateComponents(year: year + 1, month: 1, day: 1)) ?? date
    }

    var days: Int {
        let start = Calendar.current.startOfDay(for: date)
        return Calendar.current.dateComponents([.day], from: start, to: target).day ?? 0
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
        let today = Calendar.current.startOfDay(for: .now)
        let tomorrow = Calendar.current.date(byAdding: .day, value: 1, to: today) ?? .now
        completion(Timeline(entries: [TemplateEntry(date: .now)], policy: .after(tomorrow)))
    }
}

struct TemplateView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TemplateEntry

    var body: some View {
        switch family {
        case .accessoryCircular:
            VStack(spacing: 0) {
                Text("\(entry.days)").font(.title2.bold())
                Text("%days%").font(.caption2)
            }
        case .accessoryRectangular:
            VStack(alignment: .leading) {
                Text("%event%").font(.headline)
                Text("\(entry.days) %days%")
            }
        default:
            VStack(alignment: .leading, spacing: 2) {
                Image(systemName: "calendar")
                    .font(.title2)
                    .foregroundStyle(.blue)
                Spacer()
                Text("\(entry.days)")
                    .font(.system(size: family == .systemLarge ? 96 : 40, weight: .bold, design: .rounded))
                    .minimumScaleFactor(0.5)
                Text("%left%")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Text("%event%").font(.headline)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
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
