import SwiftUI

struct Place: Identifiable, Hashable {
    let name: String
    let country: String
    let symbol: String
    let color: Color

    var id: String { name }

    static let all = [
        Place(name: "Lisbon", country: "Portugal", symbol: "sun.max.fill", color: .orange),
        Place(name: "Kyoto", country: "Japan", symbol: "leaf.fill", color: .pink),
        Place(name: "Oslo", country: "Norway", symbol: "snowflake", color: .cyan),
        Place(name: "Marrakesh", country: "Morocco", symbol: "building.columns.fill", color: .red),
        Place(name: "Montréal", country: "Canada", symbol: "music.note", color: .indigo),
    ]
}
