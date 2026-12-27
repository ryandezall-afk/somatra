import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let win = UIWindow(windowScene: windowScene)
        win.backgroundColor = UIColor(red: 10.0 / 255.0, green: 12.0 / 255.0, blue: 16.0 / 255.0, alpha: 1.0)
        win.rootViewController = SomatraBridgeViewController()
        win.makeKeyAndVisible()
        self.window = win

        if let urlContext = connectionOptions.urlContexts.first {
            SceneDelegateProxy.shared.handle(openURL: urlContext.url, scene: scene)
        }
        if let userActivity = connectionOptions.userActivities.first {
            SceneDelegateProxy.shared.handle(userActivity: userActivity, scene: scene)
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        if let url = URLContexts.first?.url {
            SceneDelegateProxy.shared.handle(openURL: url, scene: scene)
        }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.handle(userActivity: userActivity, scene: scene)
    }
}
