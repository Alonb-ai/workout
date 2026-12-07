import Foundation

// Wire format between the phone and the watch. Mirror of
// `src/features/watch/protocol.ts` — change both together, and bump
// `watchProtocolVersion` if an older build could misread the new shape.
// All weights are NET kg (plates / stack only), as everywhere in the app.

public let watchProtocolVersion = 1

public struct WatchSet: Codable, Equatable, Sendable {
    /// 0-based position in the exercise's set list (drop sets included).
    public var index: Int
    /// Logged / typed net kg; nil when nothing was typed.
    public var weight: Double?
    public var reps: Int?
    /// What the one-tap ✓ adopts when nothing was typed.
    public var ghostWeight: Double?
    public var ghostReps: Int?
    public var done: Bool
    public var isDrop: Bool

    public init(index: Int, weight: Double? = nil, reps: Int? = nil, ghostWeight: Double? = nil,
                ghostReps: Int? = nil, done: Bool = false, isDrop: Bool = false) {
        self.index = index
        self.weight = weight
        self.reps = reps
        self.ghostWeight = ghostWeight
        self.ghostReps = ghostReps
        self.done = done
        self.isDrop = isDrop
    }
}

public struct WatchPrescription: Codable, Equatable, Sendable {
    public var kind: String
    /// Hebrew label, e.g. "עוד חזרה".
    public var label: String
    public var weight: Double
    /// "10,10,9" or "8".
    public var reps: String

    public init(kind: String, label: String, weight: Double, reps: String) {
        self.kind = kind
        self.label = label
        self.weight = weight
        self.reps = reps
    }
}

public struct WatchExercise: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var targetSets: Int
    public var repsMin: Int
    public var repsMax: Int
    public var restSec: Int
    public var stepKg: Double
    public var prescription: WatchPrescription?
    public var supersetGroup: String?
    public var sets: [WatchSet]

    public init(id: String, name: String, targetSets: Int, repsMin: Int, repsMax: Int, restSec: Int,
                stepKg: Double, prescription: WatchPrescription? = nil, supersetGroup: String? = nil,
                sets: [WatchSet]) {
        self.id = id
        self.name = name
        self.targetSets = targetSets
        self.repsMin = repsMin
        self.repsMax = repsMax
        self.restSec = restSec
        self.stepKg = stepKg
        self.prescription = prescription
        self.supersetGroup = supersetGroup
        self.sets = sets
    }
}

public struct WatchWorkout: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var code: String
    public var name: String
    public var sessionDate: String
    public var inProgress: Bool
    public var exercises: [WatchExercise]

    public init(id: String, code: String, name: String, sessionDate: String, inProgress: Bool,
                exercises: [WatchExercise]) {
        self.id = id
        self.code = code
        self.name = name
        self.sessionDate = sessionDate
        self.inProgress = inProgress
        self.exercises = exercises
    }
}

public struct WatchPack: Codable, Equatable, Sendable {
    public var v: Int
    /// Epoch ms. A pack older than the one held is ignored.
    public var generatedAt: Double
    public var suggestedWorkoutId: String?
    public var workouts: [WatchWorkout]

    public init(v: Int = watchProtocolVersion, generatedAt: Double, suggestedWorkoutId: String?,
                workouts: [WatchWorkout]) {
        self.v = v
        self.generatedAt = generatedAt
        self.suggestedWorkoutId = suggestedWorkoutId
        self.workouts = workouts
    }

    /// Decodes a pack, refusing one from an incompatible protocol version.
    public static func decode(_ json: String) -> WatchPack? {
        guard let data = json.data(using: .utf8),
              let pack = try? JSONDecoder().decode(WatchPack.self, from: data),
              pack.v == watchProtocolVersion else { return nil }
        return pack
    }
}

/// One tap on the watch: "set N of exercise X is now done / not done".
public struct WatchEvent: Codable, Equatable, Identifiable, Sendable {
    public var v: Int
    public var id: String
    /// Epoch ms of the tap.
    public var at: Double
    public var workoutId: String
    public var exerciseId: String
    public var exerciseName: String
    public var setIndex: Int
    public var done: Bool
    public var weight: Double
    public var reps: Int

    public init(id: String = UUID().uuidString, at: Double, workoutId: String, exerciseId: String,
                exerciseName: String, setIndex: Int, done: Bool, weight: Double, reps: Int) {
        self.v = watchProtocolVersion
        self.id = id
        self.at = at
        self.workoutId = workoutId
        self.exerciseId = exerciseId
        self.exerciseName = exerciseName
        self.setIndex = setIndex
        self.done = done
        self.weight = weight
        self.reps = reps
    }

    public func json() -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        guard let data = try? encoder.encode(self), let s = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return s
    }
}

/// Epoch milliseconds, the unit every timestamp on the wire uses.
public func epochMs(_ date: Date = Date()) -> Double {
    (date.timeIntervalSince1970 * 1000).rounded()
}
