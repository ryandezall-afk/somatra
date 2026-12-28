import UIKit
import Capacitor
import HealthKit
import WatchConnectivity

final class WatchSessionBridge: NSObject, WCSessionDelegate {
    static let shared = WatchSessionBridge()

    private let healthStore = HKHealthStore()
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
        if session.activationState == .notActivated {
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

    // MARK: - iPhone -> Apple Watch Workout Control

    static func workoutConfiguration(for rawActivityType: String) -> HKWorkoutConfiguration {
        let key = rawActivityType
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: " ", with: "_")

        let configuration = HKWorkoutConfiguration()

        if key.contains("treadmill") || key == "indoor_run" {
            configuration.activityType = .running
            configuration.locationType = .indoor
        } else if key.contains("run") || key.contains("jog") {
            configuration.activityType = .running
            configuration.locationType = .outdoor
        } else if key.contains("walk") || key.contains("hike") {
            configuration.activityType = .walking
            configuration.locationType = .outdoor
        } else if key.contains("spin") || key == "indoor_cycle" || key == "indoor_cycling" {
            configuration.activityType = .cycling
            configuration.locationType = .indoor
        } else if key.contains("cycl") || key.contains("bike") || key.contains("ride") {
            configuration.activityType = .cycling
            configuration.locationType = .outdoor
        } else if key.contains("strength") || key.contains("weight") || key.contains("lift") || key.contains("upper") || key.contains("lower") {
            configuration.activityType = .traditionalStrengthTraining
            configuration.locationType = .indoor
        } else if key.contains("yoga") || key.contains("pilates") || key.contains("meditation") || key.contains("mindful") {
            configuration.activityType = .yoga
            configuration.locationType = .indoor
        } else if key.contains("mobility") || key.contains("stretch") || key.contains("flex") || key.contains("recovery") || key.contains("cooldown") || key.contains("warmup") {
            configuration.activityType = .flexibility
            configuration.locationType = .indoor
        } else if key.contains("core") || key.contains("abs") {
            configuration.activityType = .coreTraining
            configuration.locationType = .indoor
        } else {
            // HIIT, Cardio, Boxing, Conditioning, Full Body, or unknown category
            configuration.activityType = .highIntensityIntervalTraining
            configuration.locationType = .indoor
        }

        return configuration
    }

    func startWatchWorkout(
        activityType: String,
        title: String?,
        completion: @escaping (_ launched: Bool, _ reason: String?) -> Void
    ) {
        guard HKHealthStore.isHealthDataAvailable() else {
            completion(false, "healthkit_unavailable")
            return
        }

        activate()

        if WCSession.isSupported() {
            let wcSession = WCSession.default
            if wcSession.activationState == .activated {
                if !wcSession.isPaired {
                    completion(false, "watch_not_paired")
                    return
                }
                if !wcSession.isWatchAppInstalled {
                    completion(false, "watch_app_not_installed")
                    return
                }
            }
        }

        let configuration = Self.workoutConfiguration(for: activityType)
        let cleanTitle = title?.trimmingCharacters(in: .whitespacesAndNewlines)

        healthStore.startWatchApp(with: configuration) { [weak self] success, error in
            if success {
                if let cleanTitle, !cleanTitle.isEmpty {
                    self?.sendWatchPayload([
                        "command": "start",
                        "title": cleanTitle,
                        "activityType": activityType,
                        "timestamp": Int(Date().timeIntervalSince1970 * 1000),
                    ])
                }
                completion(true, nil)
                return
            }

            if let error {
                CAPLog.print("[SomatraWatchBridge] startWatchApp skipped: \(error.localizedDescription)")
                completion(false, error.localizedDescription)
            } else {
                completion(false, "watch_launch_unavailable")
            }
        }
    }

    @discardableResult
    func sendCommandToWatch(_ command: String) -> Bool {
        return sendWatchPayload([
            "command": command,
            "timestamp": Int(Date().timeIntervalSince1970 * 1000),
        ])
    }

    @discardableResult
    private func sendWatchPayload(_ payload: [String: Any]) -> Bool {
        guard WCSession.isSupported() else { return false }
        activate()
        let wcSession = WCSession.default
        guard wcSession.activationState == .activated, wcSession.isPaired else {
            return false
        }

        if wcSession.isReachable {
            wcSession.sendMessage(payload, replyHandler: nil) { error in
                CAPLog.print("[SomatraWatchBridge] sendMessage error: \(error.localizedDescription)")
            }
        }

        do {
            try wcSession.updateApplicationContext(payload)
        } catch {
            // Non-fatal: live sendMessage handles foreground watch delivery
        }

        return true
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

@objc(SomatraWatchPlugin)
public final class SomatraWatchPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SomatraWatchPlugin"
    public let jsName = "SomatraWatch"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "startWatchWorkout", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pauseWatchWorkout", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resumeWatchWorkout", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endWatchWorkout", returnType: CAPPluginReturnPromise),
    ]

    @objc func startWatchWorkout(_ call: CAPPluginCall) {
        let activityType = call.getString("activityType") ?? "hiit"
        let title = call.getString("title")

        WatchSessionBridge.shared.startWatchWorkout(activityType: activityType, title: title) { launched, reason in
            var result: [String: Any] = ["launched": launched]
            if let reason {
                result["reason"] = reason
            }
            call.resolve(result)
        }
    }

    @objc func pauseWatchWorkout(_ call: CAPPluginCall) {
        let sent = WatchSessionBridge.shared.sendCommandToWatch("pause")
        call.resolve(["sent": sent])
    }

    @objc func resumeWatchWorkout(_ call: CAPPluginCall) {
        let sent = WatchSessionBridge.shared.sendCommandToWatch("resume")
        call.resolve(["sent": sent])
    }

    @objc func endWatchWorkout(_ call: CAPPluginCall) {
        let sent = WatchSessionBridge.shared.sendCommandToWatch("end")
        call.resolve(["sent": sent])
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
