import SwiftUI
import WidgetKit

struct TemplateEntry: TimelineEntry {
    let date: Date
    let text: String
}

struct TemplateProvider: TimelineProvider {
    private let notes = [
        "%note1%",
        "%note2%",
        "%note3%",
    ]

    func placeholder(in context: Context) -> TemplateEntry {
        TemplateEntry(date: .now, text: notes[0])
    }

    func getSnapshot(in context: Context, completion: @escaping (TemplateEntry) -> Void) {
        completion(TemplateEntry(date: .now, text: notes[0]))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<TemplateEntry>) -> Void) {
        let entries = notes.enumerated().map { index, text in
            TemplateEntry(date: Date.now.addingTimeInterval(Double(index) * 3600), text: text)
        }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

struct TemplateView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TemplateEntry

    var body: some View {
        switch family {
        case .accessoryCircular:
            Image(systemName: "quote.opening").font(.title)
        case .accessoryRectangular:
            Text(entry.text).font(.headline)
        default:
            VStack(alignment: .leading, spacing: 8) {
                Image(systemName: "quote.opening")
                    .font(.title3)
                    .foregroundStyle(.purple)
                Text(entry.text)
                    .font(family == .systemLarge ? .largeTitle.bold() : .headline)
                    .minimumScaleFactor(0.7)
                Spacer(minLength: 0)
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
