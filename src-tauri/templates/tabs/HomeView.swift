import SwiftUI

struct HomeView: View {
    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 14) {
                    ForEach(Place.all) { place in
                        NavigationLink(value: place) {
                            PlaceCard(place: place)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding()
            }
            .navigationTitle("%home%")
            .navigationDestination(for: Place.self) { place in
                PlaceView(place: place)
            }
        }
    }
}

struct PlaceCard: View {
    let place: Place

    var body: some View {
        HStack(spacing: 16) {
            Image(systemName: place.symbol)
                .font(.title2)
                .foregroundStyle(.white)
                .frame(width: 54, height: 54)
                .background(place.color.gradient, in: .rect(cornerRadius: 14))
            VStack(alignment: .leading, spacing: 3) {
                Text(place.name)
                    .font(.headline)
                Text(place.country)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Image(systemName: "chevron.right")
                .font(.footnote.bold())
                .foregroundStyle(.tertiary)
        }
        .padding(14)
        .background(.quaternary.opacity(0.5), in: .rect(cornerRadius: 20))
    }
}

struct PlaceView: View {
    let place: Place

    var body: some View {
        VStack(spacing: 20) {
            Image(systemName: place.symbol)
                .font(.system(size: 72))
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .frame(height: 260)
                .background(place.color.gradient, in: .rect(cornerRadius: 28))
            Text(place.country)
                .font(.title3)
                .foregroundStyle(.secondary)
            Spacer()
        }
        .padding()
        .navigationTitle(place.name)
    }
}

#Preview {
    HomeView()
}
