import Foundation

struct Album: Decodable, Identifiable {
    let collectionId: Int
    let collectionName: String
    let artistName: String
    let artworkUrl100: URL?

    var id: Int { collectionId }
}

enum MusicAPI {
    private struct Answer: Decodable {
        let results: [Album]
    }

    static func albums(matching term: String) async throws -> [Album] {
        var address = URLComponents(string: "https://itunes.apple.com/search")!
        address.queryItems = [
            URLQueryItem(name: "term", value: term),
            URLQueryItem(name: "entity", value: "album"),
            URLQueryItem(name: "limit", value: "30"),
        ]
        let (data, response) = try await URLSession.shared.data(from: address.url!)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(Answer.self, from: data).results
    }
}
