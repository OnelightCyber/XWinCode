import SwiftData
import SwiftUI

struct NoteEditor: View {
    @Bindable var note: Note

    var body: some View {
        Form {
            TextField("%noteTitle%", text: $note.title)
                .font(.headline)
            TextField("%noteText%", text: $note.text, axis: .vertical)
                .lineLimit(6...)
            Toggle("%pin%", isOn: $note.pinned)
        }
        .navigationTitle(note.title)
        .navigationBarTitleDisplayMode(.inline)
    }
}
