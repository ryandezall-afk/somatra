//
//  WorkoutManager.swift
//  Somatra Watch Watch App
//

import Combine
import Foundation
import HealthKit
import SwiftUI
import WatchConnectivity
import WatchKit

enum SomatraWorkoutType: String, CaseIterable, Identifiable, Sendable {
    case hiit
    case strength
    case yoga
    case mobility
    case run
    case walk
    case cycling
    case core

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .hiit: return "HIIT"
        case .strength: return "Strength"
        case .yoga: return "Yoga"
        case .mobility: return "Mobility"
        case .run: return "Run"
        case .walk: return "Walk"
        case .cycling: return "Cycling"
        case .core: return "Core"
        }
    }

    var symbolName: String {
        switch self {
        case .hiit: return "flame.fill"
        case .strength: return "dumbbell.fill"
        case .yoga: return "figure.yoga"
        case .mobility: return "figure.flexibility"
        case .run: return "figure.run"
        case .walk: return "figure.walk"
        case .cycling: return "figure.outdoor.cycle"
        case .core: return "figure.core.training"
        }
    }

    var accentColor: Color {
        switch self {
        case .hiit: return Color(red: 251 / 255, green: 113 / 255, blue: 133 / 255) // #FB7185
        case .strength: return Color(red: 0 / 255, green: 217 / 255, blue: 245 / 255) // #00D9F5
        case .yoga: return Color(red: 167 / 255, green: 139 / 255, blue: 250 / 255) // #A78BFA
        case .mobility: return Color(red: 56 / 255, green: 189 / 255, blue: 248 / 255) // #38BDF8
        case .run: return Color(red: 0 / 255, green: 245 / 255, blue: 160 / 255) // #00F5A0
        case .walk: return Color(red: 52 / 255, green: 211 / 255, blue: 153 / 255) // #34D399
        case .cycling: return Color(red: 245 / 255, green: 158 / 255, blue: 11 / 255) // #F59E0B
        case .core: return Color(red: 0 / 255, green: 245 / 255, blue: 160 / 255) // #00F5A0
        }
    }

    var hkActivityType: HKWorkoutActivityType {
        switch self {
        case .hiit: return .highIntensityIntervalTraining
        case .strength: return .traditionalStrengthTraining
        case .yoga: return .yoga
        case .mobility: return .flexibility
        case .run: return .running
        case .walk: return .walking
        case .cycling: return .cycling
        case .core: return .coreTraining
        }
    }

    var locationType: HKWorkoutSessionLocationType {
        switch self {
        case .run, .walk, .cycling:
            return .outdoor
        case .hiit, .strength, .yoga, .mobility, .core:
            return .indoor
        }
    }

    static func from(hkActivityType: HKWorkoutActivityType) -> SomatraWorkoutType {
        switch hkActivityType {
        case .highIntensityIntervalTraining, .mixedCardio, .crossTraining, .boxing, .kickboxing:
            return .hiit
        case .traditionalStrengthTraining, .functionalStrengthTraining:
            return .strength
        case .yoga, .pilates, .mindAndBody:
            return .yoga
        case .flexibility, .cooldown, .preparationAndRecovery:
            return .mobility
        case .running:
            return .run
        case .walking, .hiking:
            return .walk
        case .cycling:
            return .cycling
        case .coreTraining:
            return .core
        default:
            return .hiit
        }
    }
}

enum WatchSessionPhase: Equatable {
    case picker
    case active
    case summary
}

struct WorkoutSummary: Equatable {
    let workoutType: SomatraWorkoutType
    let durationSec: TimeInterval
    let averageHeartRate: Double
    let activeCalories: Double
    let savedToHealth: Bool
}

@MainActor
final class WorkoutManager: NSObject, ObservableObject {
    static let shared = WorkoutManager()

    @Published var phase: WatchSessionPhase = .picker
    @Published var selectedWorkout: SomatraWorkoutType?
    @Published var customWorkoutTitle: String?
    @Published var heartRate: Double = 0
    @Published var averageHeartRate: Double = 0
    @Published var activeCalories: Double = 0
    @Published var elapsedSeconds: TimeInterval = 0
    @Published var isPaused: Bool = false
    @Published var isRunning: Bool = false
    @Published var isAuthorized: Bool = false
    @Published var isStarting: Bool = false
    @Published var isEnding: Bool = false
    @Published var errorMessage: String?
    @Published var lastSummary: WorkoutSummary?

    private let healthStore = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var isBuilderCollecting: Bool = false
    private var elapsedTimer: Timer?
    private var heartRateSamples: [Double] = []
    private var lastTelemetrySentAt: Date = .distantPast
    private var fallbackStartDate: Date?

    private var typesToShare: Set<HKSampleType> {
        [
            HKObjectType.workoutType(),
            HKQuantityType(.activeEnergyBurned),
        ]
    }

    private var typesToRead: Set<HKObjectType> {
        [
            HKQuantityType(.heartRate),
            HKQuantityType(.activeEnergyBurned),
            HKQuantityType(.distanceWalkingRunning),
            HKQuantityType(.distanceCycling),
            HKObjectType.workoutType(),
        ]
    }

    override init() {
        super.init()
        ensureWatchConnectivityActivated()
    }

    private func ensureWatchConnectivityActivated() {
        guard WCSession.isSupported() else { return }
        let wcSession = WCSession.default
        if wcSession.delegate !== self {
            wcSession.delegate = self
        }
        if wcSession.activationState == .notActivated {
            wcSession.activate()
        }
    }

    func requestAuthorization() async -> Bool {
        guard HKHealthStore.isHealthDataAvailable() else {
            errorMessage = "HealthKit is unavailable on this Apple Watch."
            isAuthorized = false
            return false
        }

        do {
            try await healthStore.requestAuthorization(toShare: typesToShare, read: typesToRead)
        } catch {
            errorMessage = "HealthKit permission required: \(error.localizedDescription)"
            isAuthorized = false
            return false
        }

        guard healthStore.authorizationStatus(for: .workoutType()) == .sharingAuthorized else {
            errorMessage = "Enable Health access in Watch Settings → Health → Somatra"
            isAuthorized = false
            return false
        }

        isAuthorized = true
        errorMessage = nil
        return true
    }

    func startWorkout(_ workoutType: SomatraWorkoutType, customTitle: String? = nil) {
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = workoutType.hkActivityType
        configuration.locationType = workoutType.locationType
        startWorkoutSession(workoutType: workoutType, configuration: configuration, customTitle: customTitle)
    }

    /// Invoked automatically when the companion iPhone calls `HKHealthStore.startWatchApp(with:)`.
    func startWorkout(from configuration: HKWorkoutConfiguration) {
        let mappedType = SomatraWorkoutType.from(hkActivityType: configuration.activityType)
        if phase == .active, session != nil {
            if isPaused {
                resumeWorkout()
            }
            sendTelemetryIfNeeded(force: true)
            return
        }
        startWorkoutSession(workoutType: mappedType, configuration: configuration, customTitle: customWorkoutTitle)
    }

    private func startWorkoutSession(
        workoutType: SomatraWorkoutType,
        configuration: HKWorkoutConfiguration,
        customTitle: String?
    ) {
        guard !isStarting else { return }
        guard HKHealthStore.isHealthDataAvailable() else {
            errorMessage = "HealthKit is unavailable on this Apple Watch."
            return
        }

        isStarting = true
        errorMessage = nil
        ensureWatchConnectivityActivated()

        Task { @MainActor in
            defer { self.isStarting = false }

            // 1. Await HealthKit authorization BEFORE creating HKWorkoutSession or HKLiveWorkoutBuilder
            let authorized = await requestAuthorization()
            guard authorized else {
                self.isRunning = false
                return
            }

            // 2. Verify workout sharing authorization status before creating session/builder
            guard healthStore.authorizationStatus(for: .workoutType()) == .sharingAuthorized else {
                self.isAuthorized = false
                self.isRunning = false
                self.errorMessage = "Enable Health access in Watch Settings → Health → Somatra"
                return
            }

            // 3. Always discard any prior session/builder so a fresh pair is created per workout
            if let existingSession = self.session {
                if existingSession.state == .running || existingSession.state == .paused {
                    existingSession.end()
                }
                self.cleanupSession()
            }

            var createdSession: HKWorkoutSession?
            var didStartActivity = false
            do {
                let newSession = try HKWorkoutSession(healthStore: healthStore, configuration: configuration)
                createdSession = newSession
                let newBuilder = newSession.associatedWorkoutBuilder()

                newSession.delegate = self
                newBuilder.delegate = self
                newBuilder.dataSource = HKLiveWorkoutDataSource(
                    healthStore: healthStore,
                    workoutConfiguration: configuration
                )

                self.session = newSession
                self.builder = newBuilder
                self.isBuilderCollecting = false
                self.selectedWorkout = workoutType
                self.customWorkoutTitle = customTitle
                self.heartRate = 0
                self.averageHeartRate = 0
                self.activeCalories = 0
                self.elapsedSeconds = 0
                self.isPaused = false
                self.isEnding = false
                self.heartRateSamples = []
                self.lastTelemetrySentAt = .distantPast

                let startDate = Date()
                self.fallbackStartDate = startDate

                newSession.prepare()
                newSession.startActivity(with: startDate)
                didStartActivity = true
                try await newBuilder.beginCollection(at: startDate)

                self.isBuilderCollecting = true
                self.isRunning = true
                self.phase = .active
                self.startElapsedTimer()
                WKInterfaceDevice.current().play(.start)
                self.sendTelemetryIfNeeded(force: true)
            } catch {
                if didStartActivity,
                   let createdSession,
                   createdSession.state == .running || createdSession.state == .paused {
                    createdSession.end()
                }
                // Never call endCollection, finishWorkout, or discardWorkout on a failed builder
                self.stopElapsedTimer()
                self.cleanupSession()
                self.isRunning = false
                self.isPaused = false
                self.phase = .picker
                self.errorMessage = "Could not start workout: \(error.localizedDescription)"
            }
        }
    }

    func pauseWorkout() {
        guard let session, !isPaused else { return }
        session.pause()
        isPaused = true
        WKInterfaceDevice.current().play(.stop)
        sendTelemetryIfNeeded(force: true)
    }

    func resumeWorkout() {
        guard let session, isPaused else { return }
        session.resume()
        isPaused = false
        WKInterfaceDevice.current().play(.start)
        sendTelemetryIfNeeded(force: true)
    }

    func togglePause() {
        if isPaused {
            resumeWorkout()
        } else {
            pauseWorkout()
        }
    }

    func endWorkout() {
        guard phase == .active, !isEnding else { return }
        isEnding = true
        isRunning = false
        stopElapsedTimer()

        let finishedType = selectedWorkout ?? .hiit
        let endDate = Date()
        let activeSession = session
        let activeBuilder = isBuilderCollecting ? builder : nil

        if let activeBuilder {
            elapsedSeconds = max(elapsedSeconds, activeBuilder.elapsedTime)
        }

        let capturedDuration = elapsedSeconds
        let capturedAvgHr = resolvedAverageHeartRate()
        let capturedCalories = activeCalories

        if let activeSession,
           activeSession.state == .running || activeSession.state == .paused {
            activeSession.end()
        }

        Task { @MainActor in
            var saved = false
            if let activeBuilder {
                do {
                    try await activeBuilder.endCollection(at: endDate)
                    let savedWorkout = try await activeBuilder.finishWorkout()
                    saved = savedWorkout != nil
                } catch {
                    self.errorMessage = "Workout ended, but Apple Health save failed: \(error.localizedDescription)"
                }
            }

            let finalDuration = max(capturedDuration, activeBuilder?.elapsedTime ?? 0)
            let finalAvgHr = self.resolvedAverageHeartRate() > 0 ? self.resolvedAverageHeartRate() : capturedAvgHr
            let finalKcal = max(capturedCalories, self.activeCalories)

            self.sendWorkoutEndedPayload(
                workoutType: finishedType,
                durationSec: finalDuration,
                avgBpm: finalAvgHr,
                activeKcal: finalKcal
            )

            self.lastSummary = WorkoutSummary(
                workoutType: finishedType,
                durationSec: finalDuration,
                averageHeartRate: finalAvgHr,
                activeCalories: finalKcal,
                savedToHealth: saved
            )
            self.phase = .summary
            self.isEnding = false
            self.cleanupSession()
            WKInterfaceDevice.current().play(.success)
        }
    }

    func returnToPicker() {
        stopElapsedTimer()
        cleanupSession()
        selectedWorkout = nil
        customWorkoutTitle = nil
        lastSummary = nil
        heartRate = 0
        averageHeartRate = 0
        activeCalories = 0
        elapsedSeconds = 0
        isPaused = false
        errorMessage = nil
        phase = .picker
    }

    private func handleRemoteCommand(_ payload: [String: Any]) {
        if let title = payload["title"] as? String, !title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            customWorkoutTitle = title
        }
        guard let command = payload["command"] as? String else { return }
        switch command {
        case "pause":
            pauseWorkout()
        case "resume":
            resumeWorkout()
        case "end":
            endWorkout()
        default:
            break
        }
    }

    private func startElapsedTimer() {
        stopElapsedTimer()
        elapsedTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                if let builder = self.builder {
                    self.elapsedSeconds = builder.elapsedTime
                } else if let start = self.fallbackStartDate, !self.isPaused {
                    self.elapsedSeconds = Date().timeIntervalSince(start)
                }
                self.sendTelemetryIfNeeded(force: false)
            }
        }
    }

    private func stopElapsedTimer() {
        elapsedTimer?.invalidate()
        elapsedTimer = nil
    }

    private func cleanupSession() {
        session = nil
        builder = nil
        isBuilderCollecting = false
        isRunning = false
        fallbackStartDate = nil
    }

    private func resolvedAverageHeartRate() -> Double {
        if averageHeartRate > 0 {
            return averageHeartRate
        }
        guard !heartRateSamples.isEmpty else { return heartRate }
        let sum = heartRateSamples.reduce(0, +)
        return sum / Double(heartRateSamples.count)
    }

    private func applyCollectedMetrics(latestBpm: Double?, avgBpm: Double?, totalKcal: Double?) {
        if let latestBpm, latestBpm > 0 {
            heartRate = latestBpm
            heartRateSamples.append(latestBpm)
        }
        if let avgBpm, avgBpm > 0 {
            averageHeartRate = avgBpm
        } else if !heartRateSamples.isEmpty {
            averageHeartRate = heartRateSamples.reduce(0, +) / Double(heartRateSamples.count)
        }
        if let totalKcal, totalKcal >= 0 {
            activeCalories = totalKcal
        }
        sendTelemetryIfNeeded(force: false)
    }

    private func sendTelemetryIfNeeded(force: Bool) {
        guard phase == .active, WCSession.isSupported() else { return }
        ensureWatchConnectivityActivated()
        let wcSession = WCSession.default
        guard wcSession.activationState == .activated, wcSession.isReachable else { return }

        let now = Date()
        if !force && now.timeIntervalSince(lastTelemetrySentAt) < 1.0 {
            return
        }
        lastTelemetrySentAt = now

        let payload: [String: Any] = [
            "type": "telemetry",
            "bpm": Int(heartRate.rounded()),
            "activeKcal": Int(activeCalories.rounded()),
            "elapsedSec": Int(elapsedSeconds.rounded()),
            "workoutType": selectedWorkout?.id ?? "workout",
            "state": isPaused ? "paused" : "running",
            "timestamp": Int(now.timeIntervalSince1970 * 1000),
        ]

        wcSession.sendMessage(payload, replyHandler: nil) { _ in
            // Ignore transient reachability errors while screen locks or iPhone backgrounds
        }
    }

    private func sendWorkoutEndedPayload(
        workoutType: SomatraWorkoutType,
        durationSec: TimeInterval,
        avgBpm: Double,
        activeKcal: Double
    ) {
        guard WCSession.isSupported() else { return }
        ensureWatchConnectivityActivated()
        let wcSession = WCSession.default
        guard wcSession.activationState == .activated else { return }

        let payload: [String: Any] = [
            "type": "workout_ended",
            "workoutType": workoutType.id,
            "durationSec": Int(durationSec.rounded()),
            "avgBpm": Int(avgBpm.rounded()),
            "activeKcal": Int(activeKcal.rounded()),
            "timestamp": Int(Date().timeIntervalSince1970 * 1000),
        ]

        // Guaranteed background delivery even if iPhone screen is locked
        wcSession.transferUserInfo(payload)

        // Immediate delivery when iPhone app is foreground & reachable
        if wcSession.isReachable {
            wcSession.sendMessage(payload, replyHandler: nil) { _ in
                // transferUserInfo guarantees delivery even if sendMessage fails
            }
        }
    }
}

// MARK: - HKWorkoutSessionDelegate

extension WorkoutManager: HKWorkoutSessionDelegate {
    nonisolated func workoutSession(
        _ workoutSession: HKWorkoutSession,
        didChangeTo toState: HKWorkoutSessionState,
        from fromState: HKWorkoutSessionState,
        date: Date
    ) {
        Task { @MainActor [weak self] in
            guard let self, self.session === workoutSession else { return }
            switch toState {
            case .paused:
                self.isPaused = true
                self.isRunning = true
            case .running:
                self.isPaused = false
                self.isRunning = true
            case .ended, .stopped:
                self.isRunning = false
            default:
                break
            }
        }
    }

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        let message = error.localizedDescription
        Task { @MainActor [weak self] in
            guard let self else { return }
            if self.session === workoutSession {
                self.stopElapsedTimer()
                self.cleanupSession()
            }
            self.errorMessage = "Workout session error: \(message)"
        }
    }
}

// MARK: - HKLiveWorkoutBuilderDelegate

extension WorkoutManager: HKLiveWorkoutBuilderDelegate {
    nonisolated func workoutBuilder(
        _ workoutBuilder: HKLiveWorkoutBuilder,
        didCollectDataOf collectedTypes: Set<HKSampleType>
    ) {
        let heartRateType = HKQuantityType.quantityType(forIdentifier: .heartRate)
        let activeEnergyType = HKQuantityType.quantityType(forIdentifier: .activeEnergyBurned)

        var latestBpm: Double?
        var avgBpm: Double?
        var totalKcal: Double?

        for type in collectedTypes {
            guard let quantityType = type as? HKQuantityType,
                  let statistics = workoutBuilder.statistics(for: quantityType)
            else {
                continue
            }

            if let heartRateType, quantityType == heartRateType {
                let unit = HKUnit.count().unitDivided(by: HKUnit.minute())
                if let recent = statistics.mostRecentQuantity()?.doubleValue(for: unit) {
                    latestBpm = recent
                }
                if let avg = statistics.averageQuantity()?.doubleValue(for: unit) {
                    avgBpm = avg
                }
            } else if let activeEnergyType, quantityType == activeEnergyType {
                if let sum = statistics.sumQuantity()?.doubleValue(for: .kilocalorie()) {
                    totalKcal = sum
                }
            }
        }

        if latestBpm != nil || avgBpm != nil || totalKcal != nil {
            Task { @MainActor [weak self] in
                self?.applyCollectedMetrics(
                    latestBpm: latestBpm,
                    avgBpm: avgBpm,
                    totalKcal: totalKcal
                )
            }
        }
    }

    nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {
        // No-op: pause/resume events are reflected via HKWorkoutSessionDelegate
    }
}

// MARK: - WCSessionDelegate

extension WorkoutManager: WCSessionDelegate {
    nonisolated func session(
        _ session: WCSession,
        activationDidCompleteWith activationState: WCSessionActivationState,
        error: Error?
    ) {
        // Session ready for sendMessage / transferUserInfo
    }

    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        Task { @MainActor [weak self] in
            self?.handleRemoteCommand(message)
        }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        Task { @MainActor [weak self] in
            self?.handleRemoteCommand(applicationContext)
        }
    }
}
