import XCTest
@testable import WatchCore

private func ex(_ id: String, sets: [WatchSet] = [WatchSet(index: 0, ghostWeight: 60, ghostReps: 10),
                                                  WatchSet(index: 1, ghostWeight: 60, ghostReps: 10),
                                                  WatchSet(index: 2, ghostWeight: 60, ghostReps: 9)],
                target: Int = 3, rest: Int = 120, group: String? = nil) -> WatchExercise {
    WatchExercise(id: id, name: "Ex \(id)", targetSets: target, repsMin: 8, repsMax: 10, restSec: rest,
                  stepKg: 2.5, prescription: WatchPrescription(kind: "add-rep", label: "עוד חזרה", weight: 60, reps: "10,10,9"),
                  supersetGroup: group, sets: sets)
}

private func workout(_ exercises: [WatchExercise]) -> WatchWorkout {
    WatchWorkout(id: "w1", code: "A", name: "Push", sessionDate: "2026-12-07", inProgress: false, exercises: exercises)
}

private func ev(_ at: Double, ex: String = "a", set: Int = 0, done: Bool = true, w: Double = 60, r: Int = 10,
                id: String? = nil) -> WatchEvent {
    WatchEvent(id: id ?? "e\(at)", at: at, workoutId: "w1", exerciseId: ex, exerciseName: "Ex \(ex)",
               setIndex: set, done: done, weight: w, reps: r)
}

final class ModelsTests: XCTestCase {
    func testDecodesThePhonePack() throws {
        // Exactly what JSON.stringify(buildWatchPack(...)) produces.
        let json = """
        {"v":1,"generatedAt":1765000000000,"suggestedWorkoutId":"w1","workouts":[{"id":"w1","code":"A","name":"Push",
        "sessionDate":"2026-12-07","inProgress":true,"exercises":[{"id":"a","name":"לחיצת חזה","targetSets":3,"repsMin":8,
        "repsMax":10,"restSec":120,"stepKg":2.5,"prescription":{"kind":"add-rep","label":"עוד חזרה","weight":62.5,
        "reps":"10,10,9"},"supersetGroup":null,"sets":[{"index":0,"weight":62.5,"reps":10,"ghostWeight":62.5,
        "ghostReps":10,"done":true,"isDrop":false},{"index":1,"weight":null,"reps":null,"ghostWeight":null,
        "ghostReps":null,"done":false,"isDrop":false}]}]}]}
        """
        let pack = try XCTUnwrap(WatchPack.decode(json))
        XCTAssertEqual(pack.workouts.first?.exercises.first?.name, "לחיצת חזה")
        XCTAssertEqual(pack.workouts.first?.exercises.first?.sets[0].weight, 62.5)
        XCTAssertNil(pack.workouts.first?.exercises.first?.sets[1].reps)
        XCTAssertNil(pack.workouts.first?.exercises.first?.supersetGroup)
    }

    func testRefusesAnotherProtocolVersion() {
        XCTAssertNil(WatchPack.decode(#"{"v":2,"generatedAt":1,"suggestedWorkoutId":null,"workouts":[]}"#))
        XCTAssertNil(WatchPack.decode("not json"))
    }

    func testEventJsonHasEveryFieldThePhoneChecks() throws {
        let e = WatchEvent(id: "x", at: 5, workoutId: "w", exerciseId: "e", exerciseName: "n", setIndex: 1,
                           done: true, weight: 62.5, reps: 8)
        let obj = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(e.json().utf8)) as? [String: Any])
        XCTAssertEqual(obj["v"] as? Int, 1)
        for key in ["id", "at", "workoutId", "exerciseId", "exerciseName", "setIndex", "done", "weight", "reps"] {
            XCTAssertNotNil(obj[key], key)
        }
    }
}

final class OverlayTests: XCTestCase {
    func testAppliesInTapOrder() {
        let w = Overlay.apply([ev(300, r: 8), ev(100), ev(200, done: false)], to: workout([ex("a")]))
        XCTAssertTrue(w.exercises[0].sets[0].done)
        XCTAssertEqual(w.exercises[0].sets[0].reps, 8)
        XCTAssertTrue(w.inProgress)
    }

    func testAddsSetsAndUnknownExercises() {
        let w = Overlay.apply([ev(1, set: 4), ev(2, ex: "zzz", set: 1)], to: workout([ex("a")]))
        XCTAssertEqual(w.exercises[0].sets.count, 5)
        XCTAssertEqual(w.exercises[0].sets[3].ghostReps, 9)
        XCTAssertEqual(w.exercises[1].id, "zzz")
        XCTAssertEqual(w.exercises[1].sets.count, 2)
    }

    func testUntickOfAMissingSetOrExerciseChangesNothing() {
        let w = Overlay.apply([ev(1, set: 7, done: false), ev(2, ex: "gone", done: false)], to: workout([ex("a")]))
        XCTAssertEqual(w.exercises.count, 1)
        XCTAssertEqual(w.exercises[0].sets.count, 3)
    }

    func testUntickWithoutRepsKeepsTheNumbers() {
        let w = Overlay.apply([ev(1, r: 9), ev(2, done: false, w: 0, r: 0)], to: workout([ex("a")]))
        XCTAssertFalse(w.exercises[0].sets[0].done)
        XCTAssertEqual(w.exercises[0].sets[0].reps, 9)
        XCTAssertEqual(w.exercises[0].sets[0].weight, 60)
    }

    func testIgnoresOtherWorkouts() {
        var e = ev(1)
        e.workoutId = "other"
        XCTAssertEqual(Overlay.apply([e], to: workout([ex("a")])), workout([ex("a")]))
    }
}

final class SetLogicTests: XCTestCase {
    func testPrefillPrefersTypedThenGhostThenPrevious() {
        var e = ex("a")
        XCTAssertEqual(SetLogic.prefill(e, setIndex: 0), SetValues(weight: 60, reps: 10))
        e.sets[1].weight = 65
        XCTAssertEqual(SetLogic.prefill(e, setIndex: 1), SetValues(weight: 65, reps: 10))
        // No ghosts: the previous done set's numbers.
        let bare = ex("b", sets: [WatchSet(index: 0, weight: 40, reps: 12, done: true), WatchSet(index: 1)])
        XCTAssertEqual(SetLogic.prefill(bare, setIndex: 1), SetValues(weight: 40, reps: 12))
    }

    func testAWeightChangeCarriesToTheNextUntouchedSet() {
        var e = ex("a")
        e.sets[0].weight = 62.5; e.sets[0].reps = 8; e.sets[0].done = true
        XCTAssertEqual(SetLogic.prefill(e, setIndex: 1), SetValues(weight: 62.5, reps: 10))
        // Logged at the planned weight: the plan's ghost stays.
        var f = ex("a")
        f.sets[0].weight = 60; f.sets[0].reps = 10; f.sets[0].done = true
        XCTAssertEqual(SetLogic.prefill(f, setIndex: 1).weight, 60)
        // Typed numbers still win, and a drop set keeps its own lighter ghost.
        e.sets[1].weight = 55
        XCTAssertEqual(SetLogic.prefill(e, setIndex: 1).weight, 55)
        let g = ex("a", sets: [WatchSet(index: 0, weight: 70, reps: 8, ghostWeight: 60, ghostReps: 8, done: true),
                               WatchSet(index: 1, ghostWeight: 45, ghostReps: 10, isDrop: true)])
        XCTAssertEqual(SetLogic.prefill(g, setIndex: 1).weight, 45)
    }

    func testFirstEverLiftIsNotOneTapFromAZeroKgSet() {
        var first = ex("a", sets: [WatchSet(index: 0), WatchSet(index: 1)])
        first.prescription = nil
        let v = SetLogic.prefill(first, setIndex: 0)
        XCTAssertEqual(v.weight, 0)
        XCTAssertNil(v.reps)
        XCTAssertFalse(v.canComplete)
    }

    func testCurrentSetAndProgress() {
        var e = ex("a")
        e.sets[0].done = true
        XCTAssertEqual(SetLogic.currentSetIndex(e), 1)
        let w = workout([e, ex("b", sets: [], target: 4)])
        XCTAssertEqual(SetLogic.progress(w).done, 1)
        XCTAssertEqual(SetLogic.progress(w).planned, 7)
    }

    func testDropSetsDoNotCountAsWorkSets() {
        let e = ex("a", sets: [WatchSet(index: 0, done: true), WatchSet(index: 1, done: true, isDrop: true)], target: 1)
        XCTAssertEqual(SetLogic.doneWorkSets(e), 1)
        XCTAssertEqual(SetLogic.progress(workout([e])).planned, 1)
    }

    func testNextExerciseWrapsToSkippedOnes() {
        var a = ex("a"), b = ex("b"), c = ex("c")
        for i in 0..<3 { b.sets[i].done = true }
        let w = workout([a, b, c])
        XCTAssertEqual(SetLogic.nextExerciseIndex(w, after: 0), 2)
        XCTAssertEqual(SetLogic.nextExerciseIndex(w, after: 2), 0)
        for i in 0..<3 { a.sets[i].done = true; c.sets[i].done = true }
        XCTAssertNil(SetLogic.nextExerciseIndex(workout([a, b, c]), after: 0))
    }
}

final class StepperTests: XCTestCase {
    func testWeightKeepsItsOwnGridAndNeverGoesNegative() {
        XCTAssertEqual(Stepper.weight(61.25, ticks: 1, step: 2.5), 63.75)
        XCTAssertEqual(Stepper.weight(2.5, ticks: -3, step: 2.5), 0)
        XCTAssertEqual(Stepper.weight(60, ticks: 2, step: 0), 65) // bad step falls back to 2.5
        XCTAssertEqual(Stepper.weight(499, ticks: 10, step: 5), Stepper.maxWeight)
    }

    func testRepsStartFromTheRangeAndStayPositive() {
        XCTAssertEqual(Stepper.reps(nil, ticks: 1, start: 8), 8)
        XCTAssertEqual(Stepper.reps(nil, ticks: 0, start: 8), nil)
        XCTAssertEqual(Stepper.reps(1, ticks: -5, start: 8), 1)
        XCTAssertEqual(Stepper.reps(10, ticks: 2, start: 8), 12)
    }
}

final class RestTests: XCTestCase {
    func testPlainExerciseRests() {
        XCTAssertEqual(Rest.after(workout([ex("a")]), exerciseIndex: 0, setIndex: 0), .rest(seconds: 120, label: "Ex a"))
    }

    func testNoRestBeforeAnOpenDropSet() {
        let e = ex("a", sets: [WatchSet(index: 0, done: true), WatchSet(index: 1, isDrop: true)])
        XCTAssertEqual(Rest.after(workout([e]), exerciseIndex: 0, setIndex: 0), RestDecision.none)
    }

    func testSupersetWaitsForThePartnerThenRestsTheLongest() {
        var a = ex("a", rest: 60, group: "s"), b = ex("b", rest: 90, group: "s")
        a.sets[0].done = true
        XCTAssertEqual(Rest.after(workout([a, b]), exerciseIndex: 0, setIndex: 0), .next(exerciseName: "Ex b"))
        b.sets[0].done = true
        XCTAssertEqual(Rest.after(workout([a, b]), exerciseIndex: 1, setIndex: 0), .rest(seconds: 90, label: "סופרסט"))
    }

    func testSupersetIsByAdjacency() {
        let w = workout([ex("a", group: "s"), ex("x"), ex("b", group: "s")])
        XCTAssertEqual(Rest.supersetRun(w, containing: 0), [0])
    }
}

final class FormatTests: XCTestCase {
    func testKg() {
        XCTAssertEqual(Format.kg(60), "60")
        XCTAssertEqual(Format.kg(62.5), "62.5")
        XCTAssertEqual(Format.kg(61.25), "61.25")
        XCTAssertEqual(Format.kg(0.1 + 0.2), "0.3")
    }

    func testClock() {
        XCTAssertEqual(Format.clock(95), "1:35")
        XCTAssertEqual(Format.clock(-3), "0:00")
    }
}

final class PendingStoreTests: XCTestCase {
    private var url: URL!

    override func setUp() {
        url = FileManager.default.temporaryDirectory.appendingPathComponent("pending-\(UUID().uuidString).json")
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: url)
    }

    func testSurvivesARelaunch() {
        PendingStore(url: url).add(ev(1))
        XCTAssertEqual(PendingStore(url: url).state.pending.map(\.id), ["e1.0"])
    }

    func testAckKeepsTheSetOnScreenUntilANewerPack() {
        let store = PendingStore(url: url)
        store.add(ev(1))
        store.add(ev(2))
        store.ack(["e1.0"], at: 1000)
        XCTAssertEqual(store.state.pending.map(\.id), ["e2.0"])
        XCTAssertEqual(store.overlay.map(\.id), ["e1.0", "e2.0"])

        store.prune(packGeneratedAt: 999) // built before the ack: keep
        XCTAssertEqual(store.overlay.count, 2)
        store.prune(packGeneratedAt: 1000)
        XCTAssertEqual(store.overlay.map(\.id), ["e2.0"])
        XCTAssertTrue(PendingStore(url: url).state.acked.isEmpty)
    }

    func testAckOfUnknownIdsIsHarmless() {
        let store = PendingStore(url: nil)
        store.add(ev(1))
        store.ack(["nope"])
        XCTAssertEqual(store.state.pending.count, 1)
    }
}
