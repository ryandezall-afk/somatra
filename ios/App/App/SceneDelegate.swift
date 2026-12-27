import UIKit
import Capacitor
import WatchConnectivity

final class WatchSessionBridge: NSObject, WCSessionDelegate {
    static let shared = WatchSessionBridge()

    private weak var bridgeViewController: CAPBridgeViewController?
    private var pendingWorkoutEndedPayload: [String: Any]?

    private override init() {
        super.init()
    }

    func activate() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        if session.delegate !== self {
            session.delegate = self
        }
        if session.activationState != .activated {
            session.activate()
        }
    }

    func attach(bridgeViewController: CAPBridgeViewController) {
        self.bridgeViewController = bridgeViewController
        activate()

        if let pending = pendingWorkoutEndedPayload {
            pendingWorkoutEndedPayload = nil
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
                self?.forwardToWebView(payload: pending)
            }
        }
    }

    // MARK: - WCSessionDelegate

    func session(
        _ session: WCSession,
        activationDidCompleteWith activationState: WCSessionActivationState,
        error: Error?
    ) {
        if let error {
            CAPLog.print("[SomatraWatchBridge] WCSession activation error: \(error.localizedDescription)")
        }
    }

    func sessionDidBecomeInactive(_ session: WCSession) {}

    func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        forwardToWebView(payload: message)
    }

    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        forwardToWebView(payload: userInfo)
    }

    // MARK: - WebView Dispatch

    private func forwardToWebView(payload: [String: Any]) {
        let sanitized = sanitizeForJSON(payload)
        let type = (sanitized["type"] as? String) ?? "telemetry"
        let eventName = (type == "workout_ended")
            ? "somatraWatchWorkoutEnded"
            : "somatraWatchTelemetry"

        guard JSONSerialization.isValidJSONObject(sanitized),
              let jsonData = try? JSONSerialization.data(withJSONObject: sanitized, options: []),
              let jsonString = String(data: jsonData, encoding: .utf8)
        else {
            return
        }

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            guard let webView = self.bridgeViewController?.webView else {
                if type == "workout_ended" {
                    self.pendingWorkoutEndedPayload = sanitized
                }
                return
            }

            let js = """
            (function(){
              try {
                window.dispatchEvent(new CustomEvent('\(eventName)', { detail: \(jsonString) }));
              } catch (e) {}
            })();
            """
            webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func sanitizeForJSON(_ dictionary: [String: Any]) -> [String: Any] {
        var result: [String: Any] = [:]
        for (key, value) in dictionary {
            switch value {
            case let str as String:
                result[key] = str
            case let num as NSNumber:
                result[key] = num
            case let dict as [String: Any]:
                result[key] = sanitizeForJSON(dict)
            default:
                result[key] = String(describing: value)
            }
        }
        return result
    }
}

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
        let bridgeVC = SomatraBridgeViewController()
        win.rootViewController = bridgeVC
        win.makeKeyAndVisible()
        self.window = win

        WatchSessionBridge.shared.attach(bridgeViewController: bridgeVC)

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
