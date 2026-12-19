import UIKit
import Capacitor

// Okno prowadzi SwiftUI (App.swift). Tu są tylko skróty z ikony na ekranie początkowym (Info.plist,
// UIApplicationShortcutItems): typ skrótu to adres, np. obiadzpromki://lista, który odbiera src/platform.js.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    func windowScene(
        _ windowScene: UIWindowScene,
        performActionFor shortcutItem: UIApplicationShortcutItem,
        completionHandler: @escaping (Bool) -> Void
    ) {
        completionHandler(Self.open(shortcutItem))
    }

    @discardableResult
    static func open(_ item: UIApplicationShortcutItem?) -> Bool {
        guard let type = item?.type, let url = URL(string: type), url.scheme == "obiadzpromki" else { return false }
        SceneDelegateProxy.shared.handle(openURL: url)
        return true
    }
}
