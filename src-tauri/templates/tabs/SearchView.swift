import SwiftUI

struct SearchView: View {
    @State private var text = ""

    private var results: [Place] {
        text.isEmpty ? Place.all : Place.all.filter { $0.name.localizedCaseInsensitiveContains(text) || $0.country.localizedCaseInsensitiveContains(text) }
    }

    var body: some View {
        NavigationStack {
            List(results) { place in
                Label {
                    Text(place.name)
                } icon: {
                    Image(systemName: place.symbol)
                        .foregroundStyle(place.color)
                }
            }
            .overlay {
                if results.isEmpty {
                    ContentUnavailableView.search(text: text)
                }
            }
            .navigationTitle("%search%")
            .searchable(text: $text)
        }
    }
}

#Preview {
    SearchView()
}
