import AppIntents
import Foundation

/// Buttons of the workout Live Activity. The widget extension draws them, but
/// iOS runs a `LiveActivityIntent` inside the app's process (launching it in
/// the background if needed), where `AppDelegate` has installed `handler`.
enum WorkoutActivityAction {
    case logSet(key: String)
    case adjustReps(key: String, by: Int)
    case addRest(seconds: Int)
    case skipRest

    @MainActor static var handler: (@MainActor (WorkoutActivityAction) async -> Void)?
}

@available(iOS 17.0, *)
struct LogSetIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "סימון הסט הבא"
    static let isDiscoverable = false

    @Parameter(title: "Set") var key: String

    init() {}
    init(key: String) { self.key = key }

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.logSet(key: key))
        return .result()
    }
}

@available(iOS 17.0, *)
struct AdjustRepsIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "שינוי חזרות"
    static let isDiscoverable = false

    @Parameter(title: "Set") var key: String
    @Parameter(title: "Delta") var delta: Int

    init() {}
    init(key: String, delta: Int) {
        self.key = key
        self.delta = delta
    }

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.adjustReps(key: key, by: delta))
        return .result()
    }
}

@available(iOS 17.0, *)
struct AddRestIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "שינוי זמן המנוחה"
    static let isDiscoverable = false

    @Parameter(title: "Seconds") var seconds: Int

    init() {}
    init(seconds: Int) { self.seconds = seconds }

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.addRest(seconds: seconds))
        return .result()
    }
}

@available(iOS 17.0, *)
struct SkipRestIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "דילוג על המנוחה"
    static let isDiscoverable = false

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.skipRest)
        return .result()
    }
}
