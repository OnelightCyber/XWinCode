import SwiftData
import SwiftUI

struct ContentView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \Note.created, order: .reverse) private var notes: [Note]
    @State private var path: [Note] = []

    var body: some View {
        NavigationStack(path: $path) {
            List {
                ForEach(notes) { note in
                    NavigationLink(value: note) {
                        NoteRow(note: note)
                    }
                    .swipeActions(edge: .leading) {
                        Button {
                            note.pinned.toggle()
                        } label: {
                            Label("%pin%", systemImage: note.pinned ? "pin.slash" : "pin")
                        }
                        .tint(.orange)
                    }
                }
                .onDelete { offsets in
                    for index in offsets {
                        context.delete(notes[index])
                    }
                }
            }
            .overlay {
                if notes.isEmpty {
                    ContentUnavailableView("%empty%", systemImage: "note.text", description: Text("%emptyHint%"))
                }
            }
            .navigationTitle("%title%")
            .navigationDestination(for: Note.self) { note in
                NoteEditor(note: note)
            }
            .toolbar {
                Button("%add%", systemImage: "square.and.pencil", action: add)
            }
        }
    }

    private func add() {
        let note = Note(title: "%new%")
        context.insert(note)
        path = [note]
    }
}

struct NoteRow: View {
    let note: Note

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 3) {
                Text(note.title)
                    .font(.headline)
                Text(note.created, format: .dateTime.day().month().hour().minute())
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            if note.pinned {
                Image(systemName: "pin.fill")
                    .foregroundStyle(.orange)
            }
        }
    }
}

#Preview {
    ContentView()
        .modelContainer(for: Note.self, inMemory: true)
}
