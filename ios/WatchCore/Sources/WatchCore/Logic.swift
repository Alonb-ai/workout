import Foundation

// MARK: - Overlay: what the watch shows before the phone has caught up

public enum Overlay {
    /// The pack is the phone's view; sets logged here since then are applied on
    /// top, in tap order, so the screen never jumps back while a set is in
    /// flight. Mirrors `applyWatchEvents` on the phone (minus the phone-side
    /// conflict rule: here every pending tap is by definition the newest).
    public static func apply(_ events: [WatchEvent], to workout: WatchWorkout) -> WatchWorkout {
        var w = workout
        let mine = events.filter { $0.workoutId == workout.id }
            .sorted { $0.at == $1.at ? $0.id < $1.id : $0.at < $1.at }
        for ev in mine {
            var exIndex = w.exercises.firstIndex { $0.id == ev.exerciseId }
            // Nothing to undo: an untick never brings an exercise back or adds rows.
            if !ev.done && (exIndex.map { ev.setIndex >= w.exercises[$0].sets.count } ?? true) {
                continue
            }
            if exIndex == nil {
                w.exercises.append(WatchExercise(
                    id: ev.exerciseId, name: ev.exerciseName, targetSets: 0,
                    repsMin: max(ev.reps, 1), repsMax: max(ev.reps, 1), restSec: 90, stepKg: 2.5,
                    sets: []))
                exIndex = w.exercises.count - 1
            }
            guard let i = exIndex else { continue }
            var ex = w.exercises[i]
            while ex.sets.count <= ev.setIndex {
                ex.sets.append(SetLogic.blankSet(after: ex.sets))
            }
            // An untick without a rep count keeps the row's numbers, as on the phone.
            if ev.done || ev.reps > 0 {
                ex.sets[ev.setIndex].weight = ev.weight
                ex.sets[ev.setIndex].reps = ev.reps
            }
            ex.sets[ev.setIndex].done = ev.done
            w.exercises[i] = ex
        }
        if !mine.isEmpty { w.inProgress = true }
        return w
    }
}

// MARK: - Sets

public struct SetValues: Equatable, Sendable {
    public var weight: Double
    /// nil until there is something to log: a first-ever lift with no
    /// prescription must not be one tap away from a 0 kg set.
    public var reps: Int?

    public init(weight: Double, reps: Int?) {
        self.weight = weight
        self.reps = reps
    }

    public var canComplete: Bool { (reps ?? 0) > 0 }
}

public enum SetLogic {
    /// A new planned row copies the last planned row's numbers as ghosts.
    public static func blankSet(after sets: [WatchSet]) -> WatchSet {
        let last = sets.last { !$0.isDrop }
        return WatchSet(index: sets.count,
                        ghostWeight: last?.weight ?? last?.ghostWeight,
                        ghostReps: last?.reps ?? last?.ghostReps)
    }

    /// The set to do next: the first one not done, or nil when all are.
    public static func currentSetIndex(_ ex: WatchExercise) -> Int? {
        ex.sets.firstIndex { !$0.done }
    }

    public static func doneWorkSets(_ ex: WatchExercise) -> Int {
        ex.sets.filter { $0.done && !$0.isDrop }.count
    }

    public static func isFinished(_ ex: WatchExercise) -> Bool {
        !ex.sets.isEmpty && ex.sets.allSatisfy(\.done)
    }

    /// What the editor starts from: typed numbers, else the prescription's
    /// ghost, else the previous set's numbers — the phone's ✓ precedence, plus
    /// one watch rule: a weight changed on the last set carries to this one.
    public static func prefill(_ ex: WatchExercise, setIndex: Int) -> SetValues {
        guard setIndex >= 0 else { return SetValues(weight: 0, reps: nil) }
        let s: WatchSet = setIndex < ex.sets.count ? ex.sets[setIndex] : blankSet(after: ex.sets)
        let previous = ex.sets.prefix(min(setIndex, ex.sets.count)).last { $0.done }
        // You changed the weight on the set before (logged it off its ghost): the
        // next untouched work set starts from the weight you just used, not the plan.
        let lastWork = ex.sets.prefix(min(setIndex, ex.sets.count)).last { $0.done && !$0.isDrop }
        let carried: Double? = {
            guard !s.isDrop, let p = lastWork, let pw = p.weight, let pg = p.ghostWeight, pw != pg else { return nil }
            return pw
        }()
        let planned: Double? = s.ghostWeight ?? previous?.weight ?? ex.prescription?.weight
        let fromPlan: Double = planned ?? 0
        let weight: Double = s.weight ?? carried ?? fromPlan
        let ghostReps = (s.ghostReps ?? 0) > 0 ? s.ghostReps : nil
        let reps = s.reps ?? ghostReps ?? previous?.reps
        return SetValues(weight: max(0, weight), reps: reps.flatMap { $0 > 0 ? $0 : nil })
    }

    /// Done / planned work sets across the workout, like the phone's dock.
    public static func progress(_ w: WatchWorkout) -> (done: Int, planned: Int) {
        let done = w.exercises.reduce(0) { $0 + doneWorkSets($1) }
        let planned = w.exercises.reduce(0) { $0 + max($1.targetSets, doneWorkSets($1)) }
        return (done, planned)
    }

    /// The exercise to go to after this one: the next unfinished one, wrapping
    /// around to any skipped earlier; nil when everything is done.
    public static func nextExerciseIndex(_ w: WatchWorkout, after index: Int) -> Int? {
        let n = w.exercises.count
        guard n > 0 else { return nil }
        for k in 1...n {
            let j = (index + k) % n
            if j != index, !isFinished(w.exercises[j]) { return j }
        }
        return nil
    }
}

// MARK: - Digital Crown stepping

public enum Stepper {
    public static let maxWeight: Double = 500
    public static let maxReps = 100

    /// Moves a weight by whole loading steps, keeping whatever odd value it
    /// started from (a prescribed 61.25 stays on its own grid, it does not snap
    /// to multiples of the step). Never below 0 kg (bodyweight).
    public static func weight(_ value: Double, ticks: Int, step: Double) -> Double {
        let s = step > 0 ? step : 2.5
        let next = value + Double(ticks) * s
        let clamped = min(max(next, 0), maxWeight)
        return (clamped * 100).rounded() / 100
    }

    /// Reps move by one; the first turn on an empty value starts at `start`.
    public static func reps(_ value: Int?, ticks: Int, start: Int) -> Int? {
        guard ticks != 0 else { return value }
        guard let v = value else { return min(max(start, 1), maxReps) }
        return min(max(v + ticks, 1), maxReps)
    }
}

// MARK: - Rest

public enum RestDecision: Equatable, Sendable {
    /// Start the rest timer.
    case rest(seconds: Int, label: String)
    /// A superset partner is due first: no rest yet.
    case next(exerciseName: String)
    /// A drop set hangs off this set: go straight on.
    case none
}

public enum Rest {
    /// Neighbouring exercises sharing a superset id, as one run (by adjacency,
    /// like `supersetRuns` on the phone).
    public static func supersetRun(_ w: WatchWorkout, containing index: Int) -> [Int] {
        guard w.exercises.indices.contains(index),
              let group = w.exercises[index].supersetGroup else { return [index] }
        var lo = index, hi = index
        while lo > 0, w.exercises[lo - 1].supersetGroup == group { lo -= 1 }
        while hi < w.exercises.count - 1, w.exercises[hi + 1].supersetGroup == group { hi += 1 }
        return Array(lo...hi)
    }

    /// Same rules as the phone's ExerciseCard: no rest between a set and its
    /// drop set, and in a superset only once every member has done the round.
    public static func after(_ w: WatchWorkout, exerciseIndex: Int, setIndex: Int) -> RestDecision {
        guard w.exercises.indices.contains(exerciseIndex) else { return .none }
        let ex = w.exercises[exerciseIndex]
        let following = setIndex + 1 < ex.sets.count ? ex.sets[setIndex + 1] : nil
        if let f = following, f.isDrop, !f.done { return .none }

        let run = supersetRun(w, containing: exerciseIndex)
        if run.count > 1, let pos = run.firstIndex(of: exerciseIndex) {
            let mine = SetLogic.doneWorkSets(ex)
            let rotation = (1..<run.count).map { run[(pos + $0) % run.count] }
            if let pending = rotation.first(where: { j in
                let p = w.exercises[j]
                let planned = p.sets.filter { !$0.isDrop }.count
                return SetLogic.doneWorkSets(p) < mine && SetLogic.doneWorkSets(p) < planned
            }) {
                return .next(exerciseName: w.exercises[pending].name)
            }
            let seconds = run.map { w.exercises[$0].restSec }.max() ?? ex.restSec
            return .rest(seconds: seconds, label: "סופרסט")
        }
        return .rest(seconds: ex.restSec, label: ex.name)
    }
}

// MARK: - Formatting

public enum Format {
    /// 60 → "60", 62.5 → "62.5", 61.25 → "61.25".
    public static func kg(_ value: Double) -> String {
        let rounded = (value * 100).rounded() / 100
        if rounded == rounded.rounded() { return String(Int(rounded)) }
        var s = String(format: "%.2f", rounded)
        while s.hasSuffix("0") { s.removeLast() }
        return s
    }

    /// 95 → "1:35".
    public static func clock(_ seconds: Int) -> String {
        let s = max(0, seconds)
        return String(format: "%d:%02d", s / 60, s % 60)
    }
}
