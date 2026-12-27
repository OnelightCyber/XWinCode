import SwiftUI

struct ContentView: View {
    @AppStorage("theme") private var theme = Theme.system

    var body: some View {
        TabView {
            HomeView()
                .tabItem { Label("%home%", systemImage: "house.fill") }
            SearchView()
                .tabItem { Label("%search%", systemImage: "magnifyingglass") }
            SettingsView()
                .tabItem { Label("%settings%", systemImage: "gearshape.fill") }
        }
        .preferredColorScheme(theme.scheme)
    }
}

#Preview {
    ContentView()
}
