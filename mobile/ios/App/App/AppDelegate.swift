import UIKit
import Capacitor

class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        return true
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        SceneDelegate.open(options.shortcutItem) // aplikacja uruchomiona skrótem z ikony
        #if DEBUG
        // test w symulatorze nie umie nacisnąć skrótu, więc podaje go w argumencie: -skrot obiadzpromki://lista
        if let type = UserDefaults.standard.string(forKey: "skrot") {
            SceneDelegate.open(UIApplicationShortcutItem(type: type, localizedTitle: type))
        }
        #endif
        return configuration
    }

    func application(
        _ application: UIApplication,
        supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        ApplicationDelegateProxy.shared.application(application, supportedInterfaceOrientationsFor: window)
    }
}
