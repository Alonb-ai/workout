import XCTest

/// Drives the watch app in the watchOS simulator on the built-in demo plan
/// (`-IronTrackDemo`, see IronTrackWatch/DemoPack.swift) and attaches a
/// screenshot of every screen it passes. CI exports them from the .xcresult.
///
/// Demo plan, workout A: bench 3×6–8 with set 1 already done (60×8, next ghost
/// 60×7), incline 3×8–10, lateral raise + cable pushdown as a superset,
/// bodyweight dips. Rest is cut to 3 s.
final class IronTrackWatchUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-IronTrackDemo", "-IronTrackDemoRest", "3"]
    }

    // MARK: - The main path: open a workout, adjust, tick, rest, untick

    func testLogSetRestAndUntick() {
        app.launch()

        let workoutA = app.buttons["workout-A"]
        XCTAssertTrue(workoutA.waitForExistence(timeout: 20), "workout list should show workout A")
        XCTAssertTrue(has("הבא בתור"), "the suggested workout is marked")
        XCTAssertTrue(has("בתהליך · 1/14"), "A shows its draft progress")
        shot("01-workout-list")

        workoutA.tap()
        let bench = app.buttons["exercise-demo-bench"]
        XCTAssertTrue(bench.waitForExistence(timeout: 5))
        XCTAssertTrue(has("/ 14 סטים"))
        shot("02-workout")

        bench.tap()
        let reps = app.descendants(matching: .any)["reps"]
        XCTAssertTrue(reps.waitForExistence(timeout: 5))
        XCTAssertTrue(has("סט 2/3"), "opens on the first set not done")
        XCTAssertTrue(reps.label.contains("7"), "reps prefilled from the ghost value, got \(reps.label)")
        XCTAssertTrue(app.descendants(matching: .any)["weight"].label.contains("60"))
        shot("03-exercise")

        app.buttons["הוסף חזרה"].tap()
        XCTAssertTrue(waitFor(reps, labelContains: "8"), "+ adds a rep, got \(reps.label)")
        let weight = app.descendants(matching: .any)["weight"]
        weight.tap()
        app.buttons["הוסף משקל"].tap()
        XCTAssertTrue(waitFor(weight, labelContains: "62.5"), "+ on weight adds one loading step, got \(weight.label)")
        XCTAssertTrue(reps.label.contains("8"), "changing weight keeps the reps")
        shot("04-adjusted")

        app.buttons["סיימתי סט"].tap()
        XCTAssertTrue(app.staticTexts["מנוחה"].waitForExistence(timeout: 5), "ticking a set starts the rest timer")
        shot("05-rest")
        XCTAssertTrue(app.staticTexts["המנוחה נגמרה"].waitForExistence(timeout: 10), "rest ends by itself")
        shot("06-rest-over")
        app.buttons["המשך"].tap()

        let doneDot = app.buttons["סט 2, בוצע"]
        XCTAssertTrue(doneDot.waitForExistence(timeout: 5), "set 2 shows as done")
        XCTAssertTrue(has("סט 3/3"), "moves on to set 3")
        shot("07-next-set")

        doneDot.tap()
        let untick = app.buttons["בטל סימון"]
        XCTAssertTrue(untick.waitForExistence(timeout: 5))
        untick.tap()
        XCTAssertTrue(app.buttons["סט 2"].waitForExistence(timeout: 5), "unticked set is open again")
        XCTAssertFalse(app.buttons["סט 2, בוצע"].exists)
        shot("08-unticked")
    }

    // MARK: - Supersets: no rest between members, rest after the round

    func testSupersetGoesToPartnerThenRests() {
        app.launch()
        app.buttons["workout-A"].tapWhenReady()
        scrollTo(app.buttons["exercise-demo-lateral"]).tap()

        app.buttons["סיימתי סט"].tapWhenReady()
        let partner = app.buttons["סופרסט · עכשיו פשיטת מרפקים בכבל"]
        XCTAssertTrue(partner.waitForExistence(timeout: 5), "first member points to its partner")
        XCTAssertFalse(app.staticTexts["מנוחה"].exists, "no rest in the middle of a superset round")
        shot("09-superset-next")

        partner.tap()
        XCTAssertTrue(has("פשיטת מרפקים בכבל"))
        app.buttons["סיימתי סט"].tapWhenReady()
        XCTAssertTrue(app.staticTexts["מנוחה"].waitForExistence(timeout: 5), "rest after the whole round")
        shot("10-superset-rest")
        app.buttons["דלג"].tap()
        XCTAssertFalse(app.staticTexts["מנוחה"].waitForExistence(timeout: 2))
    }

    // MARK: - Bodyweight and finishing an exercise

    func testBodyweightExerciseAndNextExercise() {
        app.launch()
        app.buttons["workout-A"].tapWhenReady()
        scrollTo(app.buttons["exercise-demo-dips"]).tap()

        let weight = app.descendants(matching: .any)["weight"]
        XCTAssertTrue(weight.waitForExistence(timeout: 5))
        XCTAssertTrue(weight.label.contains("גוף"), "0 kg reads as bodyweight, got \(weight.label)")
        shot("11-bodyweight")

        for _ in 0..<2 {
            app.buttons["סיימתי סט"].tapWhenReady()
            app.buttons["דלג"].tapWhenReady()
        }
        XCTAssertTrue(app.buttons["סט 1, בוצע"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["סט 2, בוצע"].exists)
        XCTAssertTrue(app.buttons["הוסף סט"].waitForExistence(timeout: 5), "a finished exercise offers another set")
        XCTAssertTrue(has("התרגיל הבא"), "and the next exercise")
        shot("12-exercise-finished")
    }

    // MARK: - Without the phone's plan

    func testEmptyStateWithoutPhone() {
        app.launchArguments = []
        app.launch()
        let hint = app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "פתחו את Iron Track באייפון")).firstMatch
        XCTAssertTrue(hint.waitForExistence(timeout: 20), "a fresh watch asks for the phone first")
        shot("00-empty-state")
    }

    // MARK: - Helpers

    /// Lists on watchOS are lazy: a row below the fold does not exist until scrolled to.
    @discardableResult
    private func scrollTo(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        for _ in 0..<10 {
            if element.exists && element.isHittable { return element }
            app.swipeUp()
        }
        XCTAssertTrue(element.exists, "\(element) not found after scrolling", file: file, line: line)
        return element
    }

    private func has(_ text: String) -> Bool {
        let p = NSPredicate(format: "label CONTAINS %@", text)
        return app.descendants(matching: .any).matching(p).firstMatch.waitForExistence(timeout: 5)
    }

    private func waitFor(_ element: XCUIElement, labelContains text: String) -> Bool {
        let exp = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", text), object: element)
        return XCTWaiter().wait(for: [exp], timeout: 5) == .completed
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}

private extension XCUIElement {
    func tapWhenReady(file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(waitForExistence(timeout: 10), "\(self) never appeared", file: file, line: line)
        tap()
    }
}
