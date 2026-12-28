import SwiftUI
import UIKit

// A throwaway simulator app, built by ./run.sh together with the Live
// Activity's own sources: tests the rules behind the buttons, then draws every
// state of the lock-screen banner and the expanded island for a screenshot.

// MARK: Rules

var failures = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) {
    if !ok { failures += 1 }
    print("\(ok ? "ok  " : "FAIL") \(what)\(ok ? "" : " (line \(line))")")
}

func step(_ i: Int, reps: Int? = 9, rest: Int = 90, drop: Bool = false, of id: String = "bench",
          best: ActivityBest? = nil) -> ActivityStep {
    ActivityStep(exerciseId: id, exerciseName: id, setIndex: i, setNumber: i + 1, setCount: 4,
                 isDrop: drop, weight: 62.5, reps: reps, restSec: rest, restLabel: "לחיצת חזה במוט", best: best)
}
func plan(_ steps: [ActivityStep], done: Int = 1) -> ActivityPlan {
    ActivityPlan(workoutId: "w", workoutName: "אימון A", startedAt: 1000, done: done, planned: 4, record: false, steps: steps)
}

func runChecks() {
    let t = 1_000_000.0
    var m = ActivityModel()
    check(m.state(now: t) == nil, "nothing to show before a workout")
    check(m.accept(rev: 0, plan: plan([step(1), step(2)]), rest: nil, sound: true, inbox: []), "an up-to-date sync is taken")
    check(!m.accept(rev: -1, plan: nil, rest: nil, sound: true, inbox: []) && m.plan != nil, "a cold-start sync is refused")

    m.adjust(key: "bench#1", up: false)
    check(m.state(now: t)?.next?.reps == 8, "reps can be corrected before ticking")
    _ = m.accept(rev: 0, plan: plan([step(1), step(2)]), rest: nil, sound: true, inbox: [])
    check(m.state(now: t)?.next?.reps == 8, "a correction survives a sync of the same target")

    let event = m.logSet(key: "bench#1", eventId: "e1", now: t)
    check(event?.reps == 8 && event?.setIndex == 1 && event?.weight == 62.5, "the event carries what was on screen")
    check(m.rest == ActivityRest(startedAt: t, endsAt: t + 90_000, label: "לחיצת חזה במוט") && m.rev == 1, "ticking starts the rest")
    check(m.state(now: t)?.next?.key == "bench#2" && m.state(now: t)?.done == 2, "and moves to the next set")
    check(m.logSet(key: "bench#1", eventId: "e2", now: t) == nil, "a second tap on the old button does nothing")

    check(!m.accept(rev: 0, plan: plan([step(1), step(2)]), rest: nil, sound: true, inbox: ["e1"]), "a sync from before the tap is refused")
    check(m.accept(rev: 1, plan: plan([step(1), step(2)]), rest: m.rest, sound: true, inbox: ["e1"]), "then taken")
    check(m.plan?.steps.first?.key == "bench#2" && m.plan?.done == 2, "a set still in the inbox is not offered again")
    _ = m.accept(rev: 1, plan: plan([step(2)], done: 2), rest: m.rest, sound: true, inbox: [])
    check(m.plan?.done == 2 && m.pending.isEmpty, "a written set is counted once")

    check(m.addRest(15, now: t) && m.rest?.endsAt == t + 105_000, "+15")
    check(!m.addRest(15, now: t + 200_000), "a finished rest cannot be extended")
    check(m.addRest(-15, now: t + 100_000) && m.rest == nil, "-15 past the end finishes the rest")

    _ = m.accept(rev: m.rev, plan: plan([step(2, reps: nil)]), rest: nil, sound: true, inbox: [])
    check(m.logSet(key: "bench#2", eventId: "e3", now: t) == nil, "a set without a target cannot be ticked")
    _ = m.accept(rev: m.rev, plan: plan([step(2, rest: 0), step(3, drop: true)]), rest: nil, sound: true, inbox: [])
    _ = m.logSet(key: "bench#2", eventId: "e4", now: t)
    check(m.rest == nil && m.state(now: t)?.next?.isDrop == true, "no rest before a drop set")
    _ = m.logSet(key: "bench#3", eventId: "e5", now: t)
    check(m.plan?.done == 2 && m.plan?.steps.isEmpty == true, "a drop set is not counted as a set")
    check(m.rest == nil, "no rest after the last set of the workout")

    // A rest button pressed after the rest, before iOS has redrawn it.
    m = ActivityModel()
    let resting = ActivityRest(startedAt: t - 90_000, endsAt: t, label: "")
    _ = m.accept(rev: 0, plan: plan([step(1)]), rest: resting, sound: true, inbox: [])
    check("\(m.meaning(of: .skipRest, now: t - 1))" == "skipRest", "skip is skip while resting")
    check("\(m.meaning(of: .skipRest, now: t + 900))" == "skipRest", "and in the first second after")
    if case .logSet(let key) = m.meaning(of: .skipRest, now: t + 1100) { check(key == "bench#1", "then it ticks the next set") }
    else { check(false, "then it ticks the next set") }
    if case .adjust(_, let up) = m.meaning(of: .addRest(seconds: -15), now: t + 1100) { check(!up, "-15 becomes one rep less") }
    else { check(false, "-15 becomes one rep less") }
    _ = m.accept(rev: 0, plan: plan([step(1, reps: nil)]), rest: resting, sound: true, inbox: [])
    check("\(m.meaning(of: .skipRest, now: t + 1100))" == "skipRest", "a set without a target is never ticked")

    // Weight, undo, rating, records.
    m = ActivityModel()
    let best = ActivityBest(weight: 62.5, e1rm: 81.25, reps: 10)
    let two = plan([step(1, best: best), step(2, best: best), step(0, of: "row")])
    _ = m.accept(rev: 0, plan: two, rest: nil, sound: true, inbox: [])
    check(m.state(now: t)?.next?.then == nil && m.state(now: t)?.exercisesLeft == 2, "the next exercise waits for the last set")
    m.switchField()
    m.adjust(key: "bench#1", up: true)
    let heavy = m.logSet(key: "bench#1", eventId: "w1", now: t)
    check(heavy?.weight == 65 && heavy?.reps == 9, "the weight can be raised by a step")
    check(m.state(now: t)?.record == true && m.field == .reps, "a heavier set is a record")
    check(m.state(now: t)?.rateKey == nil, "no rating in the middle of an exercise")
    check(m.state(now: t)?.next?.then == "row", "on the last set the next exercise is named")

    let undone = m.undo(eventId: "u1", now: t + 5)
    check(undone?.done == false && undone?.setIndex == 1 && undone?.reps == 0, "undo unticks the same set")
    check(m.plan?.steps.map(\.key) == ["bench#1", "bench#2", "row#0"] && m.plan?.done == 1 && m.rest == nil, "and it is next again")
    check(m.state(now: t)?.record == false && m.plan?.steps[1].best == best, "without the record")
    check(m.undo(eventId: "u2", now: t) == nil, "undo works once")
    check(m.state(now: t)?.next?.weight == 65, "and keeps the numbers it was logged with")

    _ = m.logSet(key: "bench#1", eventId: "w2", now: t)
    _ = m.logSet(key: "bench#2", eventId: "w3", now: t)
    check(m.state(now: t)?.record == false, "less than today's best is no record")
    check(m.state(now: t)?.rateKey == "bench#2", "the last set of an exercise asks for a rating")
    _ = m.accept(rev: m.rev, plan: plan([step(0, of: "row")], done: 3), rest: m.rest, sound: true, inbox: [])
    check(m.state(now: t)?.rateKey == "bench#2" && m.state(now: t)?.canUndo == true, "still, once the draft has caught up")
    let undoable = m
    _ = m.accept(rev: m.rev, plan: plan([step(2), step(0, of: "row")], done: 2), rest: m.rest, sound: true, inbox: [])
    check(m.state(now: t)?.rateKey == nil && m.undo(eventId: "u3", now: t) == nil, "a sync read before the set was written hides the rating")
    _ = m.accept(rev: m.rev, plan: plan([step(0, of: "row")], done: 3), rest: m.rest, sound: true, inbox: [])
    check(m.state(now: t)?.rateKey == "bench#2", "and the next one brings it back")
    var inApp = plan([step(0, of: "row")], done: 3)
    inApp.rated = true
    _ = m.accept(rev: m.rev, plan: inApp, rest: m.rest, sound: true, inbox: [])
    check(m.state(now: t)?.rateKey == nil && m.state(now: t)?.canUndo == true, "rated in the app: not asked here")
    m = undoable
    check(m.rate(key: "bench#2", rpe: 0, eventId: "r0")?.rpe == 0 && m.state(now: t)?.rateKey == nil, "a skip is told to the app")
    m = undoable
    let rated = m.rate(key: "bench#2", rpe: 8, eventId: "r1")
    check(rated?.rpe == 8 && rated?.at == t && rated?.done == true && rated?.id == "r1", "a rating resends the set")
    check(m.state(now: t)?.rateKey == nil, "and is asked once")
    _ = m.accept(rev: m.rev, plan: plan([step(1, of: "row")], done: 4), rest: nil, sound: true, inbox: [])
    check(m.state(now: t)?.canUndo == false, "a set ticked in the app ends the undo")

    check(m.state(now: t)?.showsMusic == false, "the workout shows by default")
    _ = m.accept(rev: m.rev, plan: m.plan, rest: nil, sound: true, view: .spotify, inbox: [])
    check(m.state(now: t)?.showsMusic == false, "no player without an account")
    m.music = .init(title: String(repeating: "ש", count: 80), artist: String(repeating: "ש", count: 80), playing: true, endsAt: Date())
    check(m.state(now: t)?.showsMusic == true, "the player shows when chosen")

    _ = m.accept(rev: m.rev, plan: m.plan, rest: nil, sound: true, view: .both, inbox: [])
    check(m.state(now: t)?.showsBoth == true && m.state(now: t)?.showsMusic == false, "combined keeps the workout on the closed island")
    m.music = nil
    check(m.state(now: t)?.showsBoth == false, "and is just the workout without an account")
    m.music = .init(title: String(repeating: "ש", count: 80), artist: String(repeating: "ש", count: 80), playing: true, endsAt: Date())

    m.markShown()
    check(!m.mayOpen, "a dismissed activity stays away")
    m.rest = ActivityRest(startedAt: t + 500_000, endsAt: t + 600_000, label: "")
    check(m.mayOpen, "until the next rest")

    let size = (try? JSONEncoder().encode(m.state(now: t)))?.count ?? 0
    check(size > 0 && size < 4096, "state fits the 4 KB limit (\(size) B)")
    if let data = try? JSONEncoder().encode(event), let json = String(data: data, encoding: .utf8) { print("event \(json)") }
}

// MARK: Pictures

func sample(rest: ClosedRange<Double>? = nil, over: Bool = false, name: String = "לחיצת חזה במוט", weight: Double = 62.5,
            reps: Int? = 9, finished: Bool = false, edit: (inout WorkoutActivityState) -> Void = { _ in }) -> ActivityLook {
    let now = Date()
    var state = WorkoutActivityState(
        workoutId: "w", workoutName: "אימון A", startedAt: now.addingTimeInterval(-1264), done: finished ? 18 : 7, planned: 18,
        exercisesLeft: finished ? 0 : 4, record: false,
        restStartedAt: rest.map { now.addingTimeInterval($0.lowerBound) }, restEndsAt: rest.map { now.addingTimeInterval($0.upperBound) },
        restLabel: "", next: finished ? nil : .init(key: "k", exerciseName: name, setNumber: 3, setCount: 4, isDrop: false,
                                                     weight: weight, reps: reps, field: .reps, lastWeight: reps == nil ? nil : weight, lastReps: 8),
        rateKey: nil, canUndo: rest != nil, music: nil, showsMusic: false)
    edit(&state)
    return ActivityLook(state, isStale: over)
}

func song(_ s: inout WorkoutActivityState) {
    s.music = .init(title: "Lose Yourself", artist: "Eminem", playing: true, endsAt: Date().addingTimeInterval(90))
    s.showsMusic = true
}

struct Banner: View {
    let look: ActivityLook
    @State private var height: CGFloat = 0

    var body: some View {
        ActivityLockScreen(look: look)
            .background(ActivityColor.background)
            .background(GeometryReader { g in
                Color.clear.onAppear {
                    check(g.size.height <= 160, "banner fits 160 pt (\(Int(g.size.height)))")
                }
            })
            .clipShape(RoundedRectangle(cornerRadius: 24))
    }
}

/// Roughly how iOS lays the expanded regions out around the camera.
struct Island: View {
    let look: ActivityLook

    var body: some View {
        VStack(spacing: 6) {
            HStack {
                ExpandedLeading(look: look)
                Spacer(minLength: 110)
                ExpandedTrailing(look: look)
            }
            .frame(height: 36)
            ExpandedBottom(look: look)
        }
        .padding(14)
        .background(GeometryReader { g in
            Color.clear.onAppear {
                check(g.size.height <= 160, "expanded island fits 160 pt (\(Int(g.size.height)))")
            }
        })
        .background(Color.black)
        .clipShape(RoundedRectangle(cornerRadius: 42))
    }
}

struct Compact: View {
    let look: ActivityLook

    var body: some View {
        HStack(spacing: 0) {
            CompactLeading(look: look)
            Color.clear.frame(width: 120)
            CompactTrailing(look: look)
        }
        .frame(height: 37)
        .background(Capsule().fill(.black))
    }
}

struct Gallery: View {
    let page: String

    var body: some View {
        let rest = sample(rest: -30...60) { $0.next?.setNumber = 4; $0.next?.then = "חתירה במכונה" }
        let last = sample(rest: -84...6)
        let rate = sample(rest: -10...80, name: "חתירה במכונה") { $0.rateKey = "k"; $0.record = true }
        let go = sample(rest: -90 ... -1, over: true)
        let kilos = sample(name: "פשיטת מרפקים בכבל עליון עם חבל בעמידה") { $0.next?.field = .weight }
        let blank = sample(name: "חתירה במכונה", weight: 0, reps: nil)
        let end = sample(finished: true) { $0.canUndo = true }
        let music = sample(rest: -30...60, edit: song)
        let musicGo = sample(edit: song)
        let noDevice = sample { $0.music = .init(title: "", artist: "", playing: false, endsAt: nil, problem: "אין נגן פעיל. פתחו את Spotify"); $0.showsMusic = true }
        ZStack {
            Color(white: 0.45).ignoresSafeArea()
            VStack(spacing: 8) {
                switch page {
                case "banner":
                    Banner(look: rest); Banner(look: rate); Banner(look: go); Banner(look: kilos); Banner(look: end)
                case "island":
                    Compact(look: rest); Compact(look: go); Island(look: rest); Island(look: rate); Island(look: go); Island(look: kilos); Island(look: end)
                case "late":
                    // A rest that ends while this is on screen, never redrawn.
                    let late = sample(rest: -88...2) { $0.canUndo = true }
                    let lateKilos = sample(rest: -88...2) { $0.next?.field = .weight }
                    Compact(look: late); Island(look: late); Banner(look: late); Banner(look: lateKilos)
                case "both":
                    Island(look: sample(rest: -30...60) { song(&$0); $0.showsMusic = false; $0.showsBoth = true; $0.canUndo = true })
                    Island(look: sample(rest: -90 ... -1, over: true) { song(&$0); $0.showsMusic = false; $0.showsBoth = true })
                    Island(look: sample(name: "פשיטת מרפקים בכבל עליון עם חבל בעמידה") {
                        $0.music = .init(title: "", artist: "", playing: false, endsAt: nil, problem: "אין נגן פעיל. פתחו את Spotify"); $0.showsBoth = true
                    })
                    Island(look: sample(rest: -10...80) { song(&$0); $0.showsMusic = false; $0.showsBoth = true; $0.rateKey = "k"; $0.record = true })
                default:
                    Compact(look: musicGo); Compact(look: music)
                    Island(look: music); Island(look: musicGo); Island(look: noDevice)
                    Banner(look: last); Banner(look: blank)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
        }
        .onAppear {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
                print(failures == 0 ? "ACTIVITY-CHECK PASSED" : "ACTIVITY-CHECK FAILED \(failures)")
                fflush(stdout)
            }
        }
    }
}

final class Delegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        runChecks()
        let page = CommandLine.arguments.last ?? "banner"
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = UIHostingController(rootView: Gallery(page: page))
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(Delegate.self))
