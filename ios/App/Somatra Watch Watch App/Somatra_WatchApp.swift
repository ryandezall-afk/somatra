//
//  Somatra_WatchApp.swift
//  Somatra Watch Watch App
//

import SwiftUI

@main
struct Somatra_Watch_Watch_AppApp: App {
    @StateObject private var workoutManager = WorkoutManager()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(workoutManager)
        }
    }
}
