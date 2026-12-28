import Foundation

/// Everything the Live Activity draws. iOS caps the encoded state at 4 KB, so
/// it holds the next set only; the rest of the plan stays in the app.
struct WorkoutActivityState: Codable, Hashable {
    /// Which number the −/+ buttons change.
    enum Field: String, Codable {
        case reps, weight
    }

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
        var field: Field
        /// The same set last time.
        var lastWeight: Double?
        var lastReps: Int?
        /// The exercise after this one, once this is its last set.
        var then: String?
    }

    struct Music: Codable, Hashable {
        var title: String
        var artist: String
        var playing: Bool
        /// Nothing tells us when the song changes, so past this the title is old.
        var endsAt: Date?
        /// Hebrew, ready to show instead of a song.
        var problem: String?
    }

    var workoutId: String?
    var workoutName: String
    /// First ticked set: the workout clock.
    var startedAt: Date?
    var done: Int
    var planned: Int
    var exercisesLeft: Int
    /// The last ticked set broke a record.
    var record: Bool
    var restStartedAt: Date?
    /// iOS counts down to this on its own.
    var restEndsAt: Date?
    var restLabel: String
    /// nil with a workout = every set is done.
    var next: Next?
    /// The set waiting for a rating: the last of an exercise, ticked from here.
    var rateKey: String?
    var canUndo: Bool
    /// nil = Spotify isn't connected.
    var music: Music?
    /// The island shows the player instead of the set controls.
    var showsMusic: Bool
    /// The expanded island shows the set and the player together.
    var showsBoth = false
}

/// The bar for a record. Mirror of `Best` in `activityHistory.ts`.
struct ActivityBest: Codable, Equatable {
    var weight: Double
    var e1rm: Double
    var reps: Int

    static func epley(_ weight: Double, _ reps: Int) -> Double {
        weight <= 0 || reps <= 0 ? 0 : weight * (1 + Double(reps) / 30)
    }

    func isBeaten(weight w: Double, reps r: Int) -> Bool {
        if weight == 0 && w == 0 { return r > reps }
        return w > weight || Self.epley(w, r) > e1rm + 1e-9
    }

    func raised(weight w: Double, reps r: Int) -> ActivityBest {
        ActivityBest(weight: max(weight, w), e1rm: max(e1rm, Self.epley(w, r)), reps: max(reps, r))
    }
}

/// One set still to do. Mirror of `src/features/workout/activityPlan.ts`.
struct ActivityStep: Codable, Equatable {
    struct Last: Codable, Equatable {
        var weight: Double
        var reps: Int
    }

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
    var stepKg: Double = 2.5
    var last: Last?
    var best: ActivityBest?

    var key: String { "\(exerciseId)#\(setIndex)" }
}

struct ActivityPlan: Codable, Equatable {
    var workoutId: String
    var workoutName: String
    /// Epoch ms, like every time that crosses from JS.
    var startedAt: Double
    var done: Int
    var planned: Int
    var record: Bool
    /// The last ticked set has its RPE. Optional: absent in a plan saved before it existed.
    var rated: Bool?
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
    var rpe: Double?
}

/// The user's choice for the Dynamic Island (`settings.islandView`).
enum IslandView: String, Codable {
    case workout, spotify, both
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

    /// Numbers corrected on the activity before ticking.
    struct Correction: Codable, Equatable {
        var key: String
        /// The target it was corrected from; a new target drops the correction.
        var baseWeight: Double
        var baseReps: Int
        var weight: Double
        var reps: Int
    }

    /// The set ticked last from here, for undo and for its rating.
    struct LastTick: Codable, Equatable {
        var event: LoggedSetEvent
        var step: ActivityStep
        /// What came next. Once that changes the workout has moved on.
        var nextKey: String?
        var recordBefore: Bool
        var needsRating: Bool
    }

    var rev = 0
    var plan: ActivityPlan?
    var rest: ActivityRest?
    var sound = true
    /// Ticked here, maybe not yet in the web layer's draft.
    var pending: [PendingSet] = []
    var correction: Correction?
    var field = WorkoutActivityState.Field.reps
    var lastTick: LastTick?
    var music: WorkoutActivityState.Music?
    /// The user's setting, and what is showing now (they can flip it).
    var view = IslandView.workout
    var showsMusic = false
    /// What the activity was last seen on screen for. See `mayOpen`.
    var shownWorkout: String?
    var shownRestAt: Double = 0

    /// `inbox` = ids of ticked sets the web layer has not written yet.
    /// Its plan still lists those sets, so they are taken out here.
    mutating func accept(rev: Int, plan: ActivityPlan?, rest: ActivityRest?, sound: Bool, view: IslandView = .workout,
                         inbox: Set<String>) -> Bool {
        self.sound = sound
        if view != self.view {
            self.view = view
            showsMusic = view == .spotify
        }
        guard rev == self.rev else { return false }
        pending.removeAll { !inbox.contains($0.eventId) }
        var plan = plan
        for p in pending where p.workoutId == plan?.workoutId {
            guard let i = plan?.steps.firstIndex(where: { $0.key == p.key }) else { continue }
            plan?.steps.remove(at: i)
            if !p.isDrop { plan?.done += 1 }
            plan?.record = self.plan?.record ?? false
        }
        self.plan = plan
        self.rest = rest
        // The web layer may have read the draft just before the ticked set was
        // written to it. Such a plan still starts with that set: the tick is only
        // hidden (`shownTick`) until the next sync, or its rating would be lost.
        if let tick = lastTick, plan == nil || ![tick.nextKey, tick.step.key].contains(plan?.steps.first?.key) {
            lastTick = nil
        }
        if plan?.rated == true, pending.isEmpty, shownTick != nil { lastTick?.needsRating = false }
        if let c = correction, let next = plan?.steps.first,
           next.key == c.key, next.reps == c.baseReps, next.weight == c.baseWeight {
            return true
        }
        correction = nil
        return true
    }

    private func numbers(of step: ActivityStep) -> (weight: Double, reps: Int?) {
        if let c = correction, c.key == step.key { return (c.weight, c.reps) }
        return (step.weight, step.reps)
    }

    /// The last tick, while the workout stands where it left it.
    private var shownTick: LastTick? {
        lastTick.flatMap { $0.nextKey == plan?.steps.first?.key ? $0 : nil }
    }

    /// Ticks the next set and starts its rest. `key` is the set the button was
    /// drawn for: a second tap on a stale button must not tick the set after it.
    mutating func logSet(key: String, eventId: String, now: Double) -> LoggedSetEvent? {
        guard var plan, let step = plan.steps.first, step.key == key else { return nil }
        let (weight, target) = numbers(of: step)
        guard let reps = target else { return nil }
        let recordBefore = plan.record
        plan.steps.removeFirst()
        if !step.isDrop { plan.done += 1 }
        plan.record = step.best?.isBeaten(weight: weight, reps: reps) ?? false
        for i in plan.steps.indices where plan.steps[i].exerciseId == step.exerciseId {
            plan.steps[i].best = plan.steps[i].best?.raised(weight: weight, reps: reps)
        }
        self.plan = plan
        correction = nil
        field = .reps
        pending.append(PendingSet(eventId: eventId, workoutId: plan.workoutId, key: key, isDrop: step.isDrop))
        // Nothing to rest for after the last set of the workout.
        rest = step.restSec > 0 && !plan.steps.isEmpty
            ? ActivityRest(startedAt: now, endsAt: now + Double(step.restSec) * 1000, label: step.restLabel)
            : nil
        rev += 1
        let event = LoggedSetEvent(id: eventId, at: now, workoutId: plan.workoutId, exerciseId: step.exerciseId,
                                   exerciseName: step.exerciseName, setIndex: step.setIndex, weight: weight, reps: reps)
        lastTick = LastTick(event: event, step: step, nextKey: plan.steps.first?.key, recordBefore: recordBefore,
                            needsRating: !plan.steps.contains { $0.exerciseId == step.exerciseId })
        return event
    }

    /// Takes back the last tick made here: the set is next again, with the
    /// numbers it was logged with.
    mutating func undo(eventId: String, now: Double) -> LoggedSetEvent? {
        guard var plan, let tick = shownTick else { return nil }
        var step = tick.step
        step.weight = tick.event.weight
        step.reps = tick.event.reps
        for i in plan.steps.indices where plan.steps[i].exerciseId == step.exerciseId {
            plan.steps[i].best = step.best
        }
        plan.steps.insert(step, at: 0)
        if !step.isDrop { plan.done -= 1 }
        plan.record = tick.recordBefore
        self.plan = plan
        pending.removeAll { $0.eventId == tick.event.id }
        correction = nil
        rest = nil
        lastTick = nil
        rev += 1
        var event = tick.event
        event.id = eventId
        event.at = now
        event.done = false
        event.rpe = nil
        // 0 reps = leave the numbers in the row as they are.
        event.reps = 0
        return event
    }

    /// The same set again, now with its rating. 0 = skipped, so that the app
    /// doesn't ask again.
    mutating func rate(key: String, rpe: Double, eventId: String) -> LoggedSetEvent? {
        guard var tick = lastTick, tick.needsRating, tick.step.key == key else { return nil }
        tick.needsRating = false
        tick.event.rpe = rpe
        lastTick = tick
        var event = tick.event
        event.id = eventId
        return event
    }

    /// One step up or down on whichever number is selected.
    mutating func adjust(key: String, up: Bool) {
        guard let step = plan?.steps.first, step.key == key, let baseReps = step.reps else { return }
        let sign: Double = up ? 1 : -1
        var c = correction ?? Correction(key: key, baseWeight: step.weight, baseReps: baseReps,
                                         weight: step.weight, reps: baseReps)
        switch field {
        case .reps: c.reps = min(100, max(1, c.reps + Int(sign)))
        case .weight: c.weight = min(1000, max(0, ((c.weight + sign * step.stepKg) * 100).rounded() / 100))
        }
        correction = c
    }

    mutating func switchField() {
        field = field == .reps ? .weight : .reps
    }

    /// False when the rest is already over: there is nothing to change.
    mutating func addRest(_ seconds: Int, now: Double) -> Bool {
        guard var rest, rest.endsAt > now else { return false }
        rest.endsAt += Double(seconds) * 1000
        self.rest = rest.endsAt > now ? rest : nil
        rev += 1
        return true
    }

    /// What a button drawn for a rest means when it is pressed after the rest:
    /// by then it shows the next set's button (`RestSwitch` in the views),
    /// though iOS has not redrawn the activity. The first second still counts
    /// as the rest, so that a late "skip" doesn't log a set.
    func meaning(of action: WorkoutActivityAction, now: Double) -> WorkoutActivityAction {
        guard let rest, now > rest.endsAt + 1000, let step = plan?.steps.first, step.reps != nil else { return action }
        switch action {
        case .addRest(let seconds): return .adjust(key: step.key, up: seconds > 0)
        case .skipRest: return .logSet(key: step.key)
        default: return action
        }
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
        let steps = plan?.steps ?? []
        let next = steps.first.map { step -> WorkoutActivityState.Next in
            let (weight, reps) = numbers(of: step)
            let isLast = !steps.dropFirst().contains { $0.exerciseId == step.exerciseId }
            return .init(key: step.key, exerciseName: step.exerciseName, setNumber: step.setNumber,
                         setCount: step.setCount, isDrop: step.isDrop, weight: weight, reps: reps, field: field,
                         lastWeight: step.last?.weight, lastReps: step.last?.reps,
                         then: isLast ? steps.dropFirst().first?.exerciseName : nil)
        }
        return WorkoutActivityState(
            workoutId: plan?.workoutId,
            workoutName: plan?.workoutName ?? "",
            startedAt: plan.map { date($0.startedAt) },
            done: plan?.done ?? 0,
            planned: plan?.planned ?? 0,
            exercisesLeft: Set(steps.map(\.exerciseId)).count,
            record: plan?.record ?? false,
            restStartedAt: live.map { date(min($0.startedAt, $0.endsAt)) },
            restEndsAt: live.map { date($0.endsAt) },
            restLabel: live?.label ?? "",
            next: next,
            rateKey: shownTick.flatMap { $0.needsRating ? $0.step.key : nil },
            canUndo: shownTick != nil,
            music: music,
            showsMusic: showsMusic && music != nil,
            showsBoth: view == .both && music != nil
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
