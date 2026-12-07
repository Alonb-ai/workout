import SwiftUI
import WatchCore

/// Iron Track on the wrist: pick a workout, see what to lift, tick the set,
/// rest. The phone stays the source of truth — this app only adds sets to its
/// draft — and "סיום ושמירה" stays on the phone.
@main
struct IronTrackWatchApp: App {
    @StateObject private var model = WatchModel()
    @StateObject private var rest = RestTimer()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .environmentObject(rest)
                .environment(\.locale, Locale(identifier: "he"))
                .tint(Theme.accent)
        }
    }
}

enum Theme {
    static let accent = Color(red: 1.0, green: 0.478, blue: 0.102)       // #ff7a1a
    static let accentText = Color(red: 1.0, green: 0.635, blue: 0.341)   // #ffa257
    static let good = Color(red: 0.239, green: 0.863, blue: 0.518)       // #3ddc84
    static let field = Color(red: 0.086, green: 0.102, blue: 0.122)      // #161a1f
    static let dim = Color(red: 0.604, green: 0.639, blue: 0.678)        // #9aa3ad
}

enum Route: Hashable {
    case workout(String)
    case exercise(workoutId: String, exerciseId: String)
}

extension View {
    /// Hebrew content reads right to left. Applied per screen, not to the
    /// NavigationStack: forcing RTL on the navigation chrome of a watch whose
    /// system language is left-to-right moved the back button under the clock.
    func hebrewContent() -> some View {
        environment(\.layoutDirection, .rightToLeft)
    }
}
