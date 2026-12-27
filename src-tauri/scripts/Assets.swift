import SwiftUI
import UIKit

nonisolated enum XWinCodeAssets {
    static let colors: [String: (light: [CGFloat], dark: [CGFloat])] = %colors%

    static let images: [String: (file: String, template: Bool)] = %images%

    static func color(_ name: String) -> UIColor? {
        guard let entry = colors[name] else { return nil }
        return UIColor { traits in
            let c = traits.userInterfaceStyle == .dark ? entry.dark : entry.light
            return UIColor(red: c[0], green: c[1], blue: c[2], alpha: c[3])
        }
    }

    static func image(_ name: String, _ bundle: Bundle? = nil) -> UIImage? {
        guard let entry = images[name] else { return UIImage(named: name, in: bundle ?? .main, compatibleWith: nil) }
        let image = UIImage(named: entry.file, in: %home%, compatibleWith: nil)
        return entry.template ? image?.withRenderingMode(.alwaysTemplate) : image
    }
}

nonisolated struct XWinCodeImage: Hashable, Sendable {
    let name: String
%image_statics%
}

nonisolated extension Color {
    init(_ name: String, bundle: Bundle? = nil) {
        self.init(uiColor: XWinCodeAssets.color(name) ?? .clear)
    }%accent%
%color_statics%
}

nonisolated extension ShapeStyle where Self == Color {
%color_styles%
}

nonisolated extension UIColor {
    @nonobjc convenience init?(named name: String) {
        guard let color = XWinCodeAssets.color(name) else { return nil }
        self.init { color.resolvedColor(with: $0) }
    }
%ui_statics%
}

nonisolated extension Image {
    init(_ name: String, bundle: Bundle? = nil) {
        self.init(uiImage: XWinCodeAssets.image(name, bundle) ?? UIImage())
    }

    init(_ resource: XWinCodeImage) {
        self.init(uiImage: XWinCodeAssets.image(resource.name) ?? UIImage())
    }
}

nonisolated extension UIImage {
    @nonobjc convenience init(resource: XWinCodeImage) {
        if let image = XWinCodeAssets.image(resource.name)?.cgImage {
            self.init(cgImage: image)
        } else {
            self.init()
        }
    }
}
