import AppIntents
import Foundation

enum MusicCommand: String {
    case toggle, next, previous
    /// Only look at what is playing.
    case refresh
}

/// Buttons of the workout Live Activity. The widget extension draws them, but
/// iOS runs a `LiveActivityIntent` inside the app's process (launching it in
/// the background if needed), where `AppDelegate` has installed `handler`.
enum WorkoutActivityAction {
    case logSet(key: String)
    case undo
    /// 0 = skipped.
    case rate(key: String, rpe: Int)
    case adjust(key: String, up: Bool)
    case switchField
    case addRest(seconds: Int)
    case skipRest
    case switchView
    case music(MusicCommand)

    @MainActor static var handler: (@MainActor (WorkoutActivityAction) async -> Void)?
}

@available(iOS 17.0, *)
struct LogSetIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "סימון הסט הבא"
    static let isDiscoverable = false

    @Parameter(title: "Set") var key: String

    init() {}
    init(key: String) {
        self.key = key
    }

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.logSet(key: key))
        return .result()
    }
}

@available(iOS 17.0, *)
struct UndoSetIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "ביטול הסט האחרון"
    static let isDiscoverable = false

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.undo)
        return .result()
    }
}

@available(iOS 17.0, *)
struct RateSetIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "דירוג מאמץ"
    static let isDiscoverable = false

    @Parameter(title: "Set") var key: String
    @Parameter(title: "RPE") var rpe: Int

    init() {}
    init(key: String, rpe: Int) {
        self.key = key
        self.rpe = rpe
    }

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.rate(key: key, rpe: rpe))
        return .result()
    }
}

@available(iOS 17.0, *)
struct AdjustSetIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "שינוי משקל או חזרות"
    static let isDiscoverable = false

    @Parameter(title: "Set") var key: String
    @Parameter(title: "Up") var up: Bool

    init() {}
    init(key: String, up: Bool) {
        self.key = key
        self.up = up
    }

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.adjust(key: key, up: up))
        return .result()
    }
}

@available(iOS 17.0, *)
struct SwitchFieldIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "מעבר בין משקל לחזרות"
    static let isDiscoverable = false

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.switchField)
        return .result()
    }
}

@available(iOS 17.0, *)
struct AddRestIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "שינוי זמן המנוחה"
    static let isDiscoverable = false

    @Parameter(title: "Seconds") var seconds: Int

    init() {}
    init(seconds: Int) {
        self.seconds = seconds
    }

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

@available(iOS 17.0, *)
struct SwitchViewIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "מעבר בין האימון לנגן"
    static let isDiscoverable = false

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.switchView)
        return .result()
    }
}

@available(iOS 17.0, *)
struct MusicIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "שליטה ב-Spotify"
    static let isDiscoverable = false

    @Parameter(title: "Command") var command: String

    init() {}
    init(command: String) {
        self.command = command
    }

    func perform() async throws -> some IntentResult {
        await WorkoutActivityAction.handler?(.music(MusicCommand(rawValue: command) ?? .refresh))
        return .result()
    }
}
