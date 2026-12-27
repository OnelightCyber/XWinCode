import SwiftData
import SwiftUI

@Model
final class Folder {
    @Attribute(.unique) var name: String
    @Relationship(deleteRule: .cascade, inverse: \Note.folder) var notes: [Note] = []

    init(name: String) {
        self.name = name
    }
}

@Model
final class Note {
    var title: String
    var done: Bool
    var rank: Int
    var folder: Folder?

    init(title: String, done: Bool = false, rank: Int = 0, folder: Folder? = nil) {
        self.title = title
        self.done = done
        self.rank = rank
        self.folder = folder
    }
}

@MainActor
let notesContainer: ModelContainer = {
    do {
        let container = try ModelContainer(for: Note.self, configurations: ModelConfiguration(isStoredInMemoryOnly: true))
        for (index, title) in ["pear", "apple", "fig"].enumerated() {
            container.mainContext.insert(Note(title: title, done: index == 1, rank: index))
        }
        return container
    } catch {
        fatalError("no container")
    }
}()

struct NoteList: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \Note.rank, order: .reverse) private var notes: [Note]
    @Query(filter: #Predicate<Note> { $0.done == true }) private var finished: [Note]

    var body: some View {
        List {
            ForEach(notes) { note in
                Text("row-\(note.title)")
                    .onTapGesture { note.done.toggle() }
            }
            .onDelete { offsets in
                for index in offsets { context.delete(notes[index]) }
            }
        }
        Text("count-\(notes.count)")
        Text("done-\(finished.count)")
        Text("order-\(notes.map(\.title).joined(separator: ","))")
        Button("add") { context.insert(Note(title: "kiwi", rank: 9)) }
        Button("drop") { if let first = notes.first { context.delete(first) } }
        Button("wipe") { try? context.delete(model: Note.self) }
    }
}

struct X01_Container: View {
    var body: some View { NoteList().modelContainer(notesContainer) }
}

struct X02_Empty: View {
    var body: some View { NoteList().modelContainer(for: Note.self, inMemory: true) }
}

struct X03_Computed: View {
    var body: some View {
        let container = try! ModelContainer(for: Note.self, configurations: ModelConfiguration(isStoredInMemoryOnly: true))
        let _ = container.mainContext.insert(Note(title: "seed", rank: 1))
        NoteList().modelContainer(container)
    }
}

struct X04_Samples: View {
    @Query private var notes: [Note]

    var body: some View { Text(notes.isEmpty ? "no-samples" : "samples-\(notes.count)") }
}

struct FilteredNotes: View {
    @Query private var notes: [Note]

    init(search: String) {
        _notes = Query(filter: #Predicate<Note> { search.isEmpty || $0.title.localizedStandardContains(search) }, sort: \Note.title)
    }

    var body: some View { Text("found-\(notes.map(\.title).joined(separator: ","))") }
}

struct X05_Search: View {
    @State private var search = ""

    var body: some View {
        VStack {
            FilteredNotes(search: search)
            Button("find") { search = "AP" }
        }
        .modelContainer(notesContainer)
    }
}

struct X06_Relations: View {
    @Environment(\.modelContext) private var context
    @Query private var folders: [Folder]
    @Query(sort: \Note.title) private var notes: [Note]

    var body: some View {
        VStack {
            Text("folders-\(folders.count)-notes-\(notes.count)")
            Text("inside-\(folders.first?.notes.count ?? -1)")
            Text("owner-\(notes.first?.folder?.name ?? "nobody")")
            Button("make") {
                let folder = Folder(name: "work")
                context.insert(folder)
                folder.notes.append(Note(title: "a"))
                let other = Note(title: "b", folder: folder)
                context.insert(other)
            }
            Button("unlink") { notes.first?.folder = nil }
            Button("again") { context.insert(Folder(name: "work")) }
            Button("burn") { folders.forEach(context.delete) }
        }
        .modelContainer(for: [Folder.self, Note.self])
    }
}

struct X07_Fetch: View {
    @Environment(\.modelContext) private var context
    @State private var result = "none"

    var body: some View {
        VStack {
            Text("result-\(result)")
            Button("fetch") {
                var request = FetchDescriptor<Note>(predicate: #Predicate { $0.rank > 0 }, sortBy: [SortDescriptor(\.title)])
                request.fetchLimit = 1
                let found = (try? context.fetch(request)) ?? []
                let all = (try? context.fetchCount(FetchDescriptor<Note>())) ?? 0
                result = "\(found.map(\.title).joined())-\(all)"
            }
            Button("rollback") {
                context.insert(Note(title: "temp"))
                let changed = context.hasChanges
                context.rollback()
                let all = (try? context.fetchCount(FetchDescriptor<Note>())) ?? 0
                result = "\(changed)-\(all)"
            }
        }
        .modelContainer(X07_Fetch.shared)
    }

    static let shared: ModelContainer = {
        let schema = Schema([Note.self])
        let container = try! ModelContainer(for: schema, configurations: [ModelConfiguration(schema: schema, isStoredInMemoryOnly: true)])
        container.mainContext.insert(Note(title: "z", rank: 3))
        container.mainContext.insert(Note(title: "m", rank: 2))
        container.mainContext.insert(Note(title: "c", rank: 0))
        try? container.mainContext.save()
        return container
    }()
}

struct NoteEditor: View {
    @Bindable var note: Note

    var body: some View { TextField("Title", text: $note.title) }
}

struct X08_Edit: View {
    @Query(sort: \Note.rank) private var notes: [Note]

    var body: some View {
        VStack {
            if let note = notes.first {
                NoteEditor(note: note)
                Text("title-\(note.title)")
            }
        }
        .modelContainer(notesContainer)
    }
}

struct X09_Async: View {
    @Environment(\.modelContext) private var context
    @Query private var notes: [Note]

    var body: some View {
        VStack {
            Text("async-\(notes.map { "\($0.title):\($0.done)" }.joined(separator: ","))")
            Button("load") {
                Task {
                    let note = Note(title: "late")
                    context.insert(note)
                    try? await Task.sleep(for: .milliseconds(30))
                    note.done = true
                    try? await Task.sleep(for: .milliseconds(30))
                    context.insert(Note(title: "last"))
                }
            }
        }
        .modelContainer(for: Note.self)
    }
}

struct NoteSamples: PreviewModifier {
    static func makeSharedContext() async throws -> ModelContainer {
        let container = try ModelContainer(for: Note.self, configurations: .init(isStoredInMemoryOnly: true))
        container.mainContext.insert(Note(title: "shared", rank: 1))
        return container
    }

    func body(content: Content, context: ModelContainer) -> some View {
        content.modelContainer(context)
    }
}

extension PreviewTrait where T == Preview.ViewTraits {
    @MainActor static var noteSamples: Self = .modifier(NoteSamples())
}

#Preview(traits: .noteSamples) {
    NoteList()
}
