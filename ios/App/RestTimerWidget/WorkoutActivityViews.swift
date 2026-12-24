import AppIntents
import SwiftUI

/// The pieces of the workout Live Activity. No ActivityKit in here, so
/// `ios/ActivityCheck` can draw them in a plain simulator app and photograph
/// every state.
enum ActivityColor {
    static let accent = Color(red: 1.0, green: 0.541, blue: 0.165)      // #ff8a2a
    static let accentText = Color(red: 1.0, green: 0.635, blue: 0.341)  // #ffa257
    static let good = Color(red: 0.247, green: 0.812, blue: 0.494)
    static let background = Color(red: 0.043, green: 0.051, blue: 0.063) // #0b0d10
    static let dim = Color.white.opacity(0.62)
}

/// What the activity is saying right now.
struct ActivityLook {
    enum Phase {
        /// Counting down to the next set.
        case rest(ClosedRange<Date>)
        /// Time to lift.
        case go
        /// Every set is ticked; the workout still has to be saved.
        case finished
    }

    let state: WorkoutActivityState
    let phase: Phase
    /// A rest has just run out, as opposed to being skipped or not needed.
    let restOver: Bool

    init(_ state: WorkoutActivityState, isStale: Bool, now: Date = Date()) {
        self.state = state
        if let end = state.restEndsAt, !isStale, end > now {
            phase = .rest(min(state.restStartedAt ?? now, end)...end)
            restOver = false
        } else {
            phase = state.workoutId != nil && state.next == nil ? .finished : .go
            restOver = state.restEndsAt != nil
        }
    }

    var next: WorkoutActivityState.Next? { state.next }

    var tint: Color {
        switch phase {
        case .rest: return ActivityColor.accent
        case .go: return restOver ? ActivityColor.good : ActivityColor.accent
        case .finished: return ActivityColor.good
        }
    }

    var headline: String {
        switch phase {
        case .rest: return "מנוחה"
        case .go: return restOver ? "המנוחה נגמרה" : "הסט הבא"
        case .finished: return "סיימת את כל הסטים"
        }
    }

    var title: String {
        if case .finished = phase { return "נשאר רק לשמור את האימון" }
        if let next { return next.exerciseName }
        return state.restLabel.isEmpty ? "הזמן לסט הבא" : state.restLabel
    }

    var subtitle: String? {
        if case .finished = phase { return "הקש לפתיחה ולשמירה" }
        guard let next else { return nil }
        return next.isDrop ? "דרופ אחרי סט \(next.setNumber)" : "סט \(next.setNumber) מתוך \(next.setCount)"
    }

    /// Opens the workout itself; without one, wherever the app was.
    var url: URL? { state.workoutId.flatMap { URL(string: "irontrack://workout/\($0)") } }
}

extension WorkoutActivityState.Next {
    var weightText: String { weight.formatted(.number.precision(.fractionLength(0...2)).grouping(.never).locale(Locale(identifier: "en_US"))) }

    /// "62.5×9", or just the reps for bodyweight. Drawn left to right.
    var shortTarget: String {
        guard let reps else { return weight > 0 ? "\(weightText)×?" : "" }
        return weight > 0 ? "\(weightText)×\(reps)" : "×\(reps)"
    }
}

/// Numbers and formulas read left to right inside the Hebrew layout.
private struct LTR: ViewModifier {
    func body(content: Content) -> some View { content.environment(\.layoutDirection, .leftToRight) }
}

private extension View {
    func ltr() -> some View { modifier(LTR()) }
}

/// Remaining rest, counted down by iOS itself.
struct Countdown: View {
    let range: ClosedRange<Date>
    var alignment: TextAlignment = .trailing

    var body: some View {
        Text(timerInterval: range, countsDown: true, showsHours: false)
            .monospacedDigit()
            .multilineTextAlignment(alignment)
            .ltr()
    }
}

/// The last ten seconds of a rest. Nothing of ours runs at that moment and iOS
/// ignores animations in a Live Activity, but it does move a timer-driven
/// `ProgressView` by itself, also one whose interval has yet to begin. So a
/// second, green one lies over the first and stays empty until its time comes.
private func finalStretch(_ range: ClosedRange<Date>) -> ClosedRange<Date> {
    max(range.lowerBound, range.upperBound.addingTimeInterval(-10))...range.upperBound
}

/// Compact leading + minimal: a ring that empties with the rest, else an icon.
struct ActivityGlyph: View {
    let look: ActivityLook

    var body: some View {
        switch look.phase {
        case .rest(let range):
            ProgressView(timerInterval: range, countsDown: true) {
                EmptyView()
            } currentValueLabel: {
                Image(systemName: "timer").font(.system(size: 9, weight: .bold)).foregroundColor(look.tint)
            }
            .progressViewStyle(.circular)
            .tint(look.tint)
            .overlay {
                ProgressView(timerInterval: finalStretch(range), countsDown: false) {
                    EmptyView()
                } currentValueLabel: {
                    EmptyView()
                }
                .progressViewStyle(.circular)
                .tint(ActivityColor.good)
            }
            .frame(width: 23, height: 23)
        case .go:
            Image(systemName: "dumbbell.fill").foregroundColor(look.tint)
        case .finished:
            Image(systemName: "checkmark.circle.fill").foregroundColor(look.tint)
        }
    }
}

struct CompactTrailing: View {
    let look: ActivityLook

    var body: some View {
        switch look.phase {
        case .rest(let range):
            // Timer text claims all the width it is offered; cap it so the
            // island stays snug around the camera.
            Countdown(range: range)
                .font(.system(size: 15, weight: .semibold, design: .rounded))
                .foregroundColor(ActivityColor.accentText)
                .frame(width: 44)
        case .go:
            Text(verbatim: look.next?.shortTarget ?? "")
                .font(.system(size: 15, weight: .semibold, design: .rounded))
                .monospacedDigit()
                .foregroundColor(look.tint)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(maxWidth: 64)
                .ltr()
        case .finished:
            Text("לשמור").font(.system(size: 14, weight: .semibold)).foregroundColor(look.tint)
        }
    }
}

/// Exercise and set on one side; the big number (rest or target) on the other.
private struct NextSetRow: View {
    let look: ActivityLook

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 1) {
                Text(look.title)
                    .font(.system(size: 17, weight: .bold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                if let subtitle = look.subtitle {
                    Text(subtitle).font(.system(size: 13, weight: .medium)).foregroundColor(ActivityColor.dim)
                }
            }
            Spacer(minLength: 4)
            if case .finished = look.phase {
                EmptyView()
            } else if let next = look.next {
                TargetText(next: next)
            }
        }
    }
}

/// "62.5 ק״ג × 9" set as figures.
private struct TargetText: View {
    let next: WorkoutActivityState.Next

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 3) {
            if next.weight > 0 {
                Text(verbatim: next.weightText).font(.system(size: 22, weight: .bold, design: .rounded))
                Text("ק״ג").font(.system(size: 12, weight: .semibold)).foregroundColor(ActivityColor.dim)
            }
            if let reps = next.reps {
                Text(verbatim: "×").font(.system(size: 16, weight: .semibold)).foregroundColor(ActivityColor.dim)
                Text(verbatim: "\(reps)").font(.system(size: 22, weight: .bold, design: .rounded))
            }
        }
        .monospacedDigit()
        .foregroundColor(.white)
        .fixedSize()
        .ltr()
    }
}

private struct RestBar: View {
    let range: ClosedRange<Date>

    var body: some View {
        ProgressView(timerInterval: range, countsDown: false) {
            EmptyView()
        } currentValueLabel: {
            EmptyView()
        }
        .tint(ActivityColor.accent)
        .overlay {
            ProgressView(timerInterval: finalStretch(range), countsDown: false) {
                EmptyView()
            } currentValueLabel: {
                EmptyView()
            }
            .tint(ActivityColor.good)
        }
    }
}

/// One rounded button face. Tall enough to hit between sets.
private struct Face: View {
    var text: String?
    var icon: String?
    var filled = false

    var body: some View {
        HStack(spacing: 5) {
            if let icon { Image(systemName: icon).font(.system(size: 14, weight: .bold)) }
            if let text { Text(text).font(.system(size: 15, weight: .bold)).lineLimit(1).minimumScaleFactor(0.8) }
        }
        .foregroundColor(filled ? .black : .white)
        .frame(maxWidth: .infinity)
        .frame(height: 36)
        .background(Capsule().fill(filled ? ActivityColor.accent : Color.white.opacity(0.14)))
        .contentShape(Capsule())
    }
}

/// While resting: change or skip the rest. Then: fix the reps and tick the set.
@available(iOS 17.0, *)
private struct Controls: View {
    let look: ActivityLook

    var body: some View {
        HStack(spacing: 8) {
            switch look.phase {
            case .rest:
                Button(intent: AddRestIntent(seconds: -15)) { Face(text: "15−") }
                    .accessibilityLabel("הפחת 15 שניות")
                Button(intent: AddRestIntent(seconds: 15)) { Face(text: "15+") }
                    .accessibilityLabel("הוסף 15 שניות")
                Button(intent: SkipRestIntent()) { Face(text: "דלג", icon: "forward.fill") }
                    .accessibilityLabel("דלג על המנוחה")
            case .go:
                if let next = look.next, let reps = next.reps {
                    Button(intent: AdjustRepsIntent(key: next.key, delta: -1)) { Face(icon: "minus") }
                        .frame(width: 48)
                        .accessibilityLabel("חזרה אחת פחות")
                    Button(intent: AdjustRepsIntent(key: next.key, delta: 1)) { Face(icon: "plus") }
                        .frame(width: 48)
                        .accessibilityLabel("חזרה אחת יותר")
                    Button(intent: LogSetIntent(key: next.key)) {
                        Face(text: "סיימתי \(reps) חזרות", icon: "checkmark", filled: true)
                    }
                    .accessibilityLabel("סמן סט: \(reps) חזרות")
                } else if look.next != nil {
                    Text("אין עדיין יעד לתרגיל. הקש לרישום באפליקציה")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundColor(ActivityColor.accentText)
                }
            case .finished:
                EmptyView()
            }
        }
        .buttonStyle(.plain)
    }
}

private struct ControlsIfAvailable: View {
    let look: ActivityLook

    var body: some View {
        if #available(iOS 17.0, *) { Controls(look: look) }
    }
}

/// "7/18 סטים · 21:04"
private struct ProgressLine: View {
    let state: WorkoutActivityState
    var clock = true

    var body: some View {
        HStack(spacing: 6) {
            if state.planned > 0 {
                HStack(spacing: 3) {
                    Text(verbatim: "\(state.done)/\(state.planned)").monospacedDigit().ltr()
                    Text("סטים")
                }
                .fixedSize()
            }
            if clock, let start = state.startedAt {
                // Counts up; past the 8 hours iOS gives an activity it stops mattering.
                Text(timerInterval: start...start.addingTimeInterval(8 * 3600), countsDown: false)
                    .monospacedDigit()
                    .multilineTextAlignment(.trailing)
                    .frame(width: 56, alignment: .trailing)
                    .ltr()
            }
        }
        .font(.system(size: 13, weight: .medium))
        .foregroundColor(ActivityColor.dim)
    }
}

// MARK: Dynamic Island, expanded

struct ExpandedLeading: View {
    let look: ActivityLook

    var body: some View {
        HStack(spacing: 6) {
            ActivityGlyph(look: look)
            Text(look.headline)
                .font(.system(size: 14, weight: .semibold))
                .foregroundColor(look.tint)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxHeight: .infinity)
        .padding(.horizontal, 4)
        .environment(\.layoutDirection, .rightToLeft)
    }
}

struct ExpandedTrailing: View {
    let look: ActivityLook

    var body: some View {
        Group {
            if case .rest(let range) = look.phase {
                Countdown(range: range)
                    .font(.system(size: 28, weight: .bold, design: .rounded))
                    .foregroundColor(.white)
                    .frame(width: 84)
            } else {
                ProgressLine(state: look.state, clock: false)
            }
        }
        .frame(maxHeight: .infinity)
        .padding(.horizontal, 4)
        .environment(\.layoutDirection, .rightToLeft)
    }
}

struct ExpandedBottom: View {
    let look: ActivityLook

    var body: some View {
        VStack(spacing: 8) {
            NextSetRow(look: look)
            ControlsIfAvailable(look: look)
        }
        .padding(.horizontal, 4)
        .environment(\.layoutDirection, .rightToLeft)
    }
}

// MARK: Lock screen

/// iOS cuts the banner off at 160 pt; every state has to fit.
struct ActivityLockScreen: View {
    let look: ActivityLook

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Text(look.headline)
                    .font(.system(size: 13, weight: .bold))
                    .foregroundColor(look.tint)
                if case .rest(let range) = look.phase {
                    Countdown(range: range, alignment: .leading)
                        .font(.system(size: 20, weight: .bold, design: .rounded))
                        .foregroundColor(.white)
                        .frame(width: 62, height: 18, alignment: .leading)
                }
                Spacer(minLength: 4)
                ProgressLine(state: look.state)
            }
            NextSetRow(look: look)
            if case .rest(let range) = look.phase { RestBar(range: range) }
            ControlsIfAvailable(look: look)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .environment(\.layoutDirection, .rightToLeft)
    }
}
