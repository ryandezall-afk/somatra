//
//  ContentView.swift
//  Somatra Watch Watch App
//

import SwiftUI

private enum SomatraPalette {
    static let obsidian = Color(red: 10 / 255, green: 12 / 255, blue: 16 / 255) // #0A0C10
    static let surface = Color(red: 19 / 255, green: 23 / 255, blue: 32 / 255) // #131720
    static let mint = Color(red: 0 / 255, green: 245 / 255, blue: 160 / 255) // #00F5A0
    static let cyan = Color(red: 0 / 255, green: 217 / 255, blue: 245 / 255) // #00D9F5
    static let heartCrimson = Color(red: 251 / 255, green: 113 / 255, blue: 133 / 255) // #FB7185
}

struct ContentView: View {
    @EnvironmentObject private var workoutManager: WorkoutManager

    var body: some View {
        ZStack {
            SomatraPalette.obsidian
                .ignoresSafeArea()

            switch workoutManager.phase {
            case .picker:
                WorkoutPickerView()
            case .active:
                LiveSessionView()
            case .summary:
                WorkoutSummaryView()
            }
        }
        .preferredColorScheme(.dark)
    }
}

// MARK: - 1. Workout Picker

private struct WorkoutPickerView: View {
    @EnvironmentObject private var workoutManager: WorkoutManager

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    Circle()
                        .fill(
                            LinearGradient(
                                colors: [SomatraPalette.mint, SomatraPalette.cyan],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                        )
                        .frame(width: 8, height: 8)

                    Text("SOMATRA")
                        .font(.system(size: 12, weight: .black, design: .rounded))
                        .tracking(1.4)
                        .foregroundStyle(.white)

                    Spacer()
                }
                .padding(.horizontal, 4)
                .padding(.top, 2)

                if let error = workoutManager.errorMessage {
                    Text(error)
                        .font(.caption2)
                        .foregroundStyle(SomatraPalette.heartCrimson)
                        .padding(8)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(SomatraPalette.heartCrimson.opacity(0.14))
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                }

                LazyVStack(spacing: 6) {
                    ForEach(SomatraWorkoutType.allCases) { workout in
                        Button {
                            workoutManager.startWorkout(workout)
                        } label: {
                            HStack(spacing: 10) {
                                ZStack {
                                    Circle()
                                        .fill(workout.accentColor.opacity(0.18))
                                        .frame(width: 32, height: 32)
                                    Image(systemName: workout.symbolName)
                                        .font(.system(size: 14, weight: .bold))
                                        .foregroundStyle(workout.accentColor)
                                }

                                Text(workout.displayName)
                                    .font(.system(size: 15, weight: .bold, design: .rounded))
                                    .foregroundStyle(.white)

                                Spacer()

                                Image(systemName: "chevron.right")
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundStyle(.white.opacity(0.35))
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(SomatraPalette.surface)
                            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    .stroke(.white.opacity(0.08), lineWidth: 1)
                            )
                        }
                        .buttonStyle(.plain)
                        .disabled(workoutManager.isStarting)
                    }
                }
            }
            .padding(.horizontal, 4)
            .padding(.bottom, 12)
        }
    }
}

// MARK: - 2. Live Session View

private struct LiveSessionView: View {
    @EnvironmentObject private var workoutManager: WorkoutManager
    @State private var pulseHeart = false
    @State private var confirmEnd = false

    private var activeWorkout: SomatraWorkoutType {
        workoutManager.selectedWorkout ?? .hiit
    }

    var body: some View {
        VStack(spacing: 8) {
            // Header: Workout Name + Status
            HStack(spacing: 6) {
                Image(systemName: activeWorkout.symbolName)
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(activeWorkout.accentColor)
                Text((workoutManager.customWorkoutTitle ?? activeWorkout.displayName).uppercased())
                    .font(.system(size: 11, weight: .heavy, design: .rounded))
                    .tracking(0.8)
                    .lineLimit(1)
                    .foregroundStyle(.white.opacity(0.85))
                Spacer()
                if workoutManager.isPaused {
                    Text("PAUSED")
                        .font(.system(size: 9, weight: .black))
                        .foregroundStyle(.black)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color.amberBadge)
                        .clipShape(Capsule())
                }
            }

            // Large Monospaced Elapsed Timer
            Text(formatElapsed(workoutManager.elapsedSeconds))
                .font(.system(size: 32, weight: .black, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(.white)
                .minimumScaleFactor(0.75)
                .lineLimit(1)

            // Live BPM & Active kcal row
            HStack(spacing: 8) {
                // Live BPM
                HStack(spacing: 5) {
                    Image(systemName: "heart.fill")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(SomatraPalette.heartCrimson)
                        .scaleEffect(pulseHeart && !workoutManager.isPaused ? 1.18 : 0.94)
                        .animation(
                            workoutManager.isPaused
                                ? .default
                                : .easeInOut(duration: 0.65).repeatForever(autoreverses: true),
                            value: pulseHeart
                        )

                    VStack(alignment: .leading, spacing: 0) {
                        Text(workoutManager.heartRate > 0 ? "\(Int(workoutManager.heartRate.rounded()))" : "--")
                            .font(.system(size: 20, weight: .heavy, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(SomatraPalette.heartCrimson)
                        Text("BPM")
                            .font(.system(size: 9, weight: .bold))
                            .foregroundStyle(.white.opacity(0.55))
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
                .background(SomatraPalette.surface)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))

                // Active Calories
                HStack(spacing: 5) {
                    Image(systemName: "flame.fill")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(SomatraPalette.mint)

                    VStack(alignment: .leading, spacing: 0) {
                        Text("\(Int(workoutManager.activeCalories.rounded()))")
                            .font(.system(size: 20, weight: .heavy, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(SomatraPalette.mint)
                        Text("KCAL")
                            .font(.system(size: 9, weight: .bold))
                            .foregroundStyle(.white.opacity(0.55))
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 8)
                .padding(.vertical, 6)
                .background(SomatraPalette.surface)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            }

            if let error = workoutManager.errorMessage {
                Text(error)
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(SomatraPalette.heartCrimson)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            Spacer(minLength: 2)

            // Action Controls (with inline confirmation before ending)
            if confirmEnd {
                VStack(spacing: 6) {
                    Text("End & save workout?")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundStyle(.white.opacity(0.8))

                    HStack(spacing: 8) {
                        Button {
                            confirmEnd = false
                        } label: {
                            Text("Keep")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 8)
                                .background(SomatraPalette.surface)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)

                        Button {
                            confirmEnd = false
                            workoutManager.endWorkout()
                        } label: {
                            Text("End")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 8)
                                .background(SomatraPalette.heartCrimson)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .disabled(workoutManager.isEnding)
                    }
                }
            } else {
                HStack(spacing: 8) {
                    Button {
                        workoutManager.togglePause()
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: workoutManager.isPaused ? "play.fill" : "pause.fill")
                                .font(.system(size: 12, weight: .bold))
                            Text(workoutManager.isPaused ? "Resume" : "Pause")
                                .font(.system(size: 13, weight: .bold))
                        }
                        .foregroundStyle(.black)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 9)
                        .background(workoutManager.isPaused ? SomatraPalette.mint : SomatraPalette.cyan)
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)

                    Button {
                        confirmEnd = true
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "stop.fill")
                                .font(.system(size: 11, weight: .bold))
                            Text("End")
                                .font(.system(size: 13, weight: .bold))
                        }
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 9)
                        .background(SomatraPalette.heartCrimson.opacity(0.9))
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .disabled(workoutManager.isEnding)
                }
            }
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
        .onAppear {
            pulseHeart = true
        }
    }
}

// MARK: - 3. Summary View

private struct WorkoutSummaryView: View {
    @EnvironmentObject private var workoutManager: WorkoutManager

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                if let summary = workoutManager.lastSummary {
                    VStack(spacing: 4) {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 28, weight: .bold))
                            .foregroundStyle(SomatraPalette.mint)

                        Text(summary.workoutType.displayName)
                            .font(.system(size: 16, weight: .black, design: .rounded))
                            .foregroundStyle(.white)

                        Text(summary.savedToHealth ? "Saved to Apple Health" : "Workout Finished")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(summary.savedToHealth ? SomatraPalette.mint : .white.opacity(0.65))
                    }
                    .padding(.top, 4)

                    VStack(spacing: 6) {
                        SummaryMetricRow(
                            label: "Duration",
                            value: formatElapsed(summary.durationSec),
                            accent: SomatraPalette.cyan
                        )
                        SummaryMetricRow(
                            label: "Avg BPM",
                            value: summary.averageHeartRate > 0
                                ? "\(Int(summary.averageHeartRate.rounded())) BPM"
                                : "--",
                            accent: SomatraPalette.heartCrimson
                        )
                        SummaryMetricRow(
                            label: "Active Burn",
                            value: "\(Int(summary.activeCalories.rounded())) kcal",
                            accent: SomatraPalette.mint
                        )
                    }
                }

                Button {
                    workoutManager.returnToPicker()
                } label: {
                    Text("Done")
                        .font(.system(size: 14, weight: .black, design: .rounded))
                        .foregroundStyle(.black)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                        .background(
                            LinearGradient(
                                colors: [SomatraPalette.mint, SomatraPalette.cyan],
                                startPoint: .leading,
                                endPoint: .trailing
                            )
                        )
                        .clipShape(Capsule())
                }
                .buttonStyle(.plain)
                .padding(.top, 4)
            }
            .padding(.horizontal, 6)
            .padding(.bottom, 12)
        }
    }
}

private struct SummaryMetricRow: View {
    let label: String
    let value: String
    let accent: Color

    var body: some View {
        HStack {
            Text(label)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.white.opacity(0.65))
            Spacer()
            Text(value)
                .font(.system(size: 14, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(accent)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(SomatraPalette.surface)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

// MARK: - Helpers

private extension Color {
    static let amberBadge = Color(red: 245 / 255, green: 158 / 255, blue: 11 / 255)
}

private func formatElapsed(_ seconds: TimeInterval) -> String {
    let total = max(0, Int(seconds.rounded(.down)))
    let hours = total / 3600
    let minutes = (total % 3600) / 60
    let secs = total % 60
    if hours > 0 {
        return String(format: "%d:%02d:%02d", hours, minutes, secs)
    }
    return String(format: "%02d:%02d", minutes, secs)
}

#Preview {
    ContentView()
        .environmentObject(WorkoutManager.shared)
}
