import Observation

@MainActor
@Observable
final class AlbumStore {
    private(set) var albums: [Album] = []
    private(set) var problem: String?
    private(set) var loading = false

    func load(_ term: String) async {
        loading = true
        defer { loading = false }
        do {
            albums = try await MusicAPI.albums(matching: term)
            problem = nil
        } catch {
            if !Task.isCancelled {
                problem = error.localizedDescription
            }
        }
    }
}
