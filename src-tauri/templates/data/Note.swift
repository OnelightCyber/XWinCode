import Foundation
import SwiftData

@Model
final class Note {
    var title: String
    var text: String
    var created: Date
    var pinned = false

    init(title: String, text: String = "", created: Date = .now) {
        self.title = title
        self.text = text
        self.created = created
    }
}
