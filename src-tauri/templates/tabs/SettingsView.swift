import SwiftUI

enum Theme: String, CaseIterable, Identifiable {
    case system, light, dark

    var id: Self { self }

    var title: String {
        switch self {
        case .system: "%system%"
        case .light: "%light%"
        case .dark: "%dark%"
        }
    }

    var scheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

struct SettingsView: View {
    @AppStorage("theme") private var theme = Theme.system
    @AppStorage("notifications") private var notifications = true

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("%theme%", selection: $theme) {
                        ForEach(Theme.allCases) { theme in
                            Text(theme.title).tag(theme)
                        }
                    }
                    Toggle("%notifications%", isOn: $notifications)
                }
                Section {
                    LabeledContent("%version%", value: "1.0")
                }
            }
            .navigationTitle("%settings%")
        }
    }
}

#Preview {
    SettingsView()
}
