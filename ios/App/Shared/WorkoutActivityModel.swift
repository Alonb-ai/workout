import Foundation

/// Everything the Live Activity draws. iOS caps the encoded state at 4 KB, so
/// it holds the next set only; the rest of the plan stays in the app.
struct WorkoutActivityState: Codable, Hashable {
    struct Next: Codable, Hashable {
        /// Identifies the set a button was drawn for (see `ActivityStep.key`).
        var key: String
        var exerciseName: String
        var setNumber: Int
        var setCount: Int
        var isDrop: Bool
        var weight: Double
        /// nil = no target yet: it has to be typed in the app.
        var reps: Int?
    }

    var workoutId: String?
    var workoutName: String
    /// First ticked set: the workout clock.
    var startedAt: Date?
    var done: Int
    var planned: Int
    var restStartedAt: Date?
    /// iOS counts down to this on its own.
    var restEndsAt: Date?
    var restLabel: String
    /// nil with a workout = every set is done.
    var next: Next?
}

/// One set still to do. Mirror of `src/features/workout/activityPlan.ts`.
struct ActivityStep: Codable, Equatable {
    var exerciseId: String
    var exerciseName: String
    var setIndex: Int
    var setNumber: Int
    var setCount: Int
    var isDrop: Bool
    var weight: Double
    var reps: Int?
    var restSec: Int
    var restLabel: String

    var key: String { "\(exerciseId)#\(setIndex)" }
}

struct ActivityPlan: Codable, Equatable {
    var workoutId: String
    var workoutName: String
    /// Epoch ms, like every time that crosses from JS.
    var startedAt: Double
    var done: Int
    var planned: Int
    var steps: [ActivityStep]
}

struct ActivityRest: Codable, Equatable {
    var startedAt: Double
    var endsAt: Double
    var label: String
}

/// A ticked set on its way to the draft. Mirror of `WatchEvent` in
/// `src/features/watch/protocol.ts`: it travels through the same inbox.
struct LoggedSetEvent: Codable, Equatable {
    var v = 1
    var id: String
    var at: Double
    var workoutId: String
    var exerciseId: String
    var exerciseName: String
    var setIndex: Int
    var done = true
    var weight: Double
    var reps: Int
}

/// The state behind the Live Activity and the rules of its buttons. Pure, so
/// `ios/ActivityCheck` can test it; `WorkoutActivityStore` persists and shows it.
///
/// The web layer owns the workout, but it is asleep when the buttons are used.
/// So the buttons act here, and `rev` counts the times they changed the rest:
/// a sync that hasn't seen the latest one is refused instead of undoing it.
struct ActivityModel: Codable, Equatable {
    struct PendingSet: Codable, Equatable {
        var eventId: String
        var workoutId: String
        var key: String
        var isDrop: Bool
    }

    struct RepsOverride: Codable, Equatable {
        var key: String
        /// The target it was adjusted from; a new target drops the adjustment.
        var base: Int
        var reps: Int
    }

    var rev = 0
    var plan: ActivityPlan?
    var rest: ActivityRest?
    var sound = true
    /// Ticked here, maybe not yet in the web layer's draft.
    var pending: [PendingSet] = []
    var repsOverride: RepsOverride?
    /// What the activity was last seen on screen for. See `mayOpen`.
    var shownWorkout: String?
    var shownRestAt: Double = 0

    /// `inbox` = ids of ticked sets the web layer has not written yet.
    /// Its plan still lists those sets, so they are taken out here.
    mutating func accept(rev: Int, plan: ActivityPlan?, rest: ActivityRest?, sound: Bool,
                         inbox: Set<String>) -> Bool {
        self.sound = sound
        guard rev == self.rev else { return false }
        pending.removeAll { !inbox.contains($0.eventId) }
        var plan = plan
        for p in pending where p.workoutId == plan?.workoutId {
            guard let i = plan?.steps.firstIndex(where: { $0.key == p.key }) else { continue }
            plan?.steps.remove(at: i)
            if !p.isDrop { plan?.done += 1 }
        }
        self.plan = plan
        self.rest = rest
        if let o = repsOverride, let next = plan?.steps.first(where: { $0.key == o.key }), next.reps == o.base {
            return true
        }
        repsOverride = nil
        return true
    }

    private func reps(of step: ActivityStep) -> Int? {
        if let o = repsOverride, o.key == step.key { return o.reps }
        return step.reps
    }

    /// Ticks the next set and starts its rest. `key` is the set the button was
    /// drawn for: a second tap on a stale button must not tick the set after it.
    mutating func logSet(key: String, eventId: String, now: Double) -> LoggedSetEvent? {
        guard var plan, let step = plan.steps.first, step.key == key, let reps = reps(of: step) else { return nil }
        plan.steps.removeFirst()
        if !step.isDrop { plan.done += 1 }
        self.plan = plan
        repsOverride = nil
        pending.append(PendingSet(eventId: eventId, workoutId: plan.workoutId, key: key, isDrop: step.isDrop))
        rest = step.restSec > 0
            ? ActivityRest(startedAt: now, endsAt: now + Double(step.restSec) * 1000, label: step.restLabel)
            : nil
        rev += 1
        return LoggedSetEvent(id: eventId, at: now, workoutId: plan.workoutId, exerciseId: step.exerciseId,
                              exerciseName: step.exerciseName, setIndex: step.setIndex, weight: step.weight, reps: reps)
    }

    mutating func adjustReps(key: String, by delta: Int) {
        guard let step = plan?.steps.first, step.key == key, let base = step.reps, let current = reps(of: step) else { return }
        repsOverride = RepsOverride(key: key, base: base, reps: min(100, max(1, current + delta)))
    }

    /// False when the rest is already over: there is nothing to change.
    mutating func addRest(_ seconds: Int, now: Double) -> Bool {
        guard var rest, rest.endsAt > now else { return false }
        rest.endsAt += Double(seconds) * 1000
        self.rest = rest.endsAt > now ? rest : nil
        rev += 1
        return true
    }

    mutating func skipRest() {
        rest = nil
        rev += 1
    }

    /// nil = nothing to show, the activity should end.
    func state(now: Double) -> WorkoutActivityState? {
        let live = rest.flatMap { $0.endsAt > now ? $0 : nil }
        guard plan != nil || live != nil else { return nil }
        func date(_ ms: Double) -> Date { Date(timeIntervalSince1970: ms / 1000) }
        return WorkoutActivityState(
            workoutId: plan?.workoutId,
            workoutName: plan?.workoutName ?? "",
            startedAt: plan.map { date($0.startedAt) },
            done: plan?.done ?? 0,
            planned: plan?.planned ?? 0,
            restStartedAt: live.map { date(min($0.startedAt, $0.endsAt)) },
            restEndsAt: live.map { date($0.endsAt) },
            restLabel: live?.label ?? "",
            next: plan?.steps.first.map {
                .init(key: $0.key, exerciseName: $0.exerciseName, setNumber: $0.setNumber, setCount: $0.setCount,
                      isDrop: $0.isDrop, weight: $0.weight, reps: reps(of: $0))
            }
        )
    }

    private var workoutKey: String { "\(plan?.workoutId ?? "")|\(plan?.startedAt ?? 0)" }

    /// Whether to open an activity when none is on screen. One the user swiped
    /// away stays away until a new workout or a new rest.
    var mayOpen: Bool {
        shownWorkout != workoutKey || (rest?.startedAt ?? 0) > shownRestAt + 1000
    }

    mutating func markShown() {
        shownWorkout = workoutKey
        shownRestAt = max(shownRestAt, rest?.startedAt ?? 0)
    }
}
