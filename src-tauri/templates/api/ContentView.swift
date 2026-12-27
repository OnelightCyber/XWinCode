import SwiftUI

struct ContentView: View {
    @State private var store = AlbumStore()
    @State private var text = ""
    @State private var term = "Daft Punk"

    var body: some View {
        NavigationStack {
            List(store.albums) { album in
                AlbumRow(album: album)
            }
            .overlay {
                if let problem = store.problem {
                    ContentUnavailableView {
                        Label("%error%", systemImage: "wifi.slash")
                    } description: {
                        Text(problem)
                    } actions: {
                        Button("%retry%") {
                            Task { await store.load(term) }
                        }
                    }
                } else if store.loading && store.albums.isEmpty {
                    ProgressView()
                }
            }
            .navigationTitle("%title%")
            .searchable(text: $text, prompt: "%search%")
            .onSubmit(of: .search) { term = text }
            .task(id: term) { await store.load(term) }
            .refreshable { await store.load(term) }
        }
    }
}

struct AlbumRow: View {
    let album: Album

    var body: some View {
        HStack(spacing: 14) {
            AsyncImage(url: album.artworkUrl100) { image in
                image.resizable()
            } placeholder: {
                Color.secondary.opacity(0.2)
            }
            .frame(width: 60, height: 60)
            .clipShape(.rect(cornerRadius: 10))
            VStack(alignment: .leading, spacing: 3) {
                Text(album.collectionName)
                    .font(.headline)
                    .lineLimit(2)
                Text(album.artistName)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

#Preview {
    ContentView()
}
