import Foundation
import WatchCore

/// A sample plan for running the watch app on its own: in the simulator with no
/// paired iPhone, in the UI tests, and for screenshots. Debug builds only.
///
/// Launch with `-IronTrackDemo`. The demo keeps its sets in memory and never
/// talks to the phone, so it can't touch a real draft or a real pending set.
enum Demo {
    static let argument = "-IronTrackDemo"

    static var isOn: Bool {
        #if DEBUG
        return ProcessInfo.processInfo.arguments.contains(argument)
        #else
        return false
        #endif
    }

    /// Rest length in the demo; UI tests pass `-IronTrackDemoRest 10` to keep runs short.
    static var restOverride: Int? {
        let args = ProcessInfo.processInfo.arguments
        guard isOn, let i = args.firstIndex(of: "-IronTrackDemoRest"), i + 1 < args.count else { return nil }
        return Int(args[i + 1])
    }

    static func pack(now: Date = Date()) -> WatchPack {
        let today = isoDay(now)
        let rest = restOverride

        func sets(_ ghosts: [(Double, Int)], done: Int = 0) -> [WatchSet] {
            ghosts.enumerated().map { i, g in
                i < done
                    ? WatchSet(index: i, weight: g.0, reps: g.1, ghostWeight: g.0, ghostReps: g.1, done: true)
                    : WatchSet(index: i, ghostWeight: g.0, ghostReps: g.1)
            }
        }

        let push = WatchWorkout(
            id: "demo-a", code: "A", name: "Push — חזה וכתפיים", sessionDate: today, inProgress: true,
            exercises: [
                WatchExercise(id: "demo-bench", name: "לחיצת חזה במוט", targetSets: 3, repsMin: 6, repsMax: 8,
                              restSec: rest ?? 150, stepKg: 2.5,
                              prescription: WatchPrescription(kind: "add-rep", label: "עוד חזרה", weight: 60, reps: "8,7,7"),
                              sets: sets([(60, 8), (60, 7), (60, 7)], done: 1)),
                WatchExercise(id: "demo-incline", name: "לחיצה בשיפוע עם משקולות", targetSets: 3, repsMin: 8, repsMax: 10,
                              restSec: rest ?? 120, stepKg: 2,
                              prescription: WatchPrescription(kind: "increase", label: "העלאת משקל", weight: 22, reps: "8"),
                              sets: sets([(22, 8), (22, 8), (22, 8)])),
                WatchExercise(id: "demo-lateral", name: "הרחקה לצדדים", targetSets: 3, repsMin: 10, repsMax: 15,
                              restSec: rest ?? 60, stepKg: 1, supersetGroup: "ss1",
                              sets: sets([(8, 12), (8, 12), (8, 12)])),
                WatchExercise(id: "demo-pushdown", name: "פשיטת מרפקים בכבל", targetSets: 3, repsMin: 10, repsMax: 12,
                              restSec: rest ?? 60, stepKg: 2.5, supersetGroup: "ss1",
                              sets: sets([(25, 12), (25, 11), (25, 10)])),
                WatchExercise(id: "demo-dips", name: "מקבילים", targetSets: 2, repsMin: 6, repsMax: 12,
                              restSec: rest ?? 90, stepKg: 2.5,
                              sets: sets([(0, 10), (0, 9)])),
            ])

        let legs = WatchWorkout(
            id: "demo-b", code: "B", name: "Legs — רגליים", sessionDate: today, inProgress: false,
            exercises: [
                WatchExercise(id: "demo-squat", name: "סקוואט", targetSets: 3, repsMin: 4, repsMax: 6,
                              restSec: rest ?? 180, stepKg: 2.5,
                              prescription: WatchPrescription(kind: "hold", label: "החזק", weight: 80, reps: "6,6,5"),
                              sets: sets([(80, 6), (80, 6), (80, 5)])),
                WatchExercise(id: "demo-rdl", name: "דדליפט רומני", targetSets: 3, repsMin: 6, repsMax: 8,
                              restSec: rest ?? 150, stepKg: 2.5, sets: sets([(70, 8), (70, 8), (70, 7)])),
            ])

        let pull = WatchWorkout(
            id: "demo-c", code: "C", name: "Pull — גב ויד קדמית", sessionDate: today, inProgress: false,
            exercises: [
                WatchExercise(id: "demo-pullup", name: "מתח", targetSets: 3, repsMin: 5, repsMax: 10,
                              restSec: rest ?? 120, stepKg: 2.5, sets: sets([(0, 8), (0, 7), (0, 6)])),
                WatchExercise(id: "demo-row", name: "חתירה במוט", targetSets: 3, repsMin: 6, repsMax: 8,
                              restSec: rest ?? 120, stepKg: 2.5, sets: sets([(50, 8), (50, 8), (50, 8)])),
            ])

        return WatchPack(generatedAt: now.timeIntervalSince1970 * 1000, suggestedWorkoutId: "demo-b",
                         workouts: [push, legs, pull])
    }

    private static func isoDay(_ date: Date) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date)
    }
}
