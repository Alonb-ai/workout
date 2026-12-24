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
    static let gold = Color(red: 1.0, green: 0.82, blue: 0.3)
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
    /// The song we know of has ended; what plays now is unknown.
    let songIsOver: Bool

    init(_ state: WorkoutActivityState, isStale: Bool, now: Date = Date()) {
        self.state = state
        songIsOver = state.music?.endsAt.map { $0 <= now } ?? false
        if state.workoutId != nil && state.next == nil {
            phase = .finished
            restOver = false
        } else if let end = state.restEndsAt, !isStale, end > now {
            phase = .rest(min(state.restStartedAt ?? now, end)...end)
            restOver = false
        } else {
            phase = .go
            restOver = state.restEndsAt != nil
        }
    }

    var next: WorkoutActivityState.Next? { state.next }

    /// This rest once it has run out, for `RestSwitch`.
    var afterRest: ActivityLook { ActivityLook(state, isStale: true) }

    var isResting: Bool {
        if case .rest = phase { return true }
        return false
    }

    /// A record is news until the next set.
    var celebrates: Bool { state.record && !restOver }

    var tint: Color {
        if celebrates { return ActivityColor.gold }
        switch phase {
        case .rest: return ActivityColor.accent
        case .go: return restOver ? ActivityColor.good : ActivityColor.accent
        case .finished: return ActivityColor.good
        }
    }

    var headline: String {
        if celebrates { return "שיא חדש!" }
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
        let set = next.isDrop ? "דרופ אחרי סט \(next.setNumber)" : "סט \(next.setNumber) מתוך \(next.setCount)"
        // While resting there is time to get the next station ready; at the
        // bar what counts is the number to beat.
        if let then = next.then, isResting || next.lastText == nil { return "\(set) · אחריו \(then)" }
        if let last = next.lastText { return "\(set) · קודם \(last)" }
        return set
    }

    /// Opens the workout itself; without one, wherever the app was.
    var url: URL? { state.workoutId.flatMap { URL(string: "irontrack://workout/\($0)") } }
}

extension WorkoutActivityState.Next {
    private static func text(_ kg: Double) -> String {
        kg.formatted(.number.precision(.fractionLength(0...2)).grouping(.never).locale(Locale(identifier: "en_US")))
    }

    var weightText: String { Self.text(weight) }

    /// "60×8", isolated so a Hebrew line doesn't turn it around.
    var lastText: String? {
        guard let lastReps, let lastWeight else { return nil }
        return lastWeight > 0 ? "\u{2066}\(Self.text(lastWeight))×\(lastReps)\u{2069}" : "\(lastReps) חזרות"
    }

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

/// Shows `content` for the rest, and for what comes after it from the second
/// the rest ends. iOS applies a stale date up to a minute or two late, and
/// nothing of ours runs before that, so both are drawn from the start: the
/// second lies on top, masked by a timer bar that is empty until the end and
/// full a moment later. `content` must not hold buttons: the hidden ones on
/// top would take the taps.
struct RestSwitch<Content: View>: View {
    let look: ActivityLook
    /// What is behind the content; it covers the first one.
    let background: Color
    var alignment = Alignment.center
    @ViewBuilder let content: (ActivityLook) -> Content

    var body: some View {
        if case .rest(let range) = look.phase {
            content(look).overlay {
                content(look.afterRest)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: alignment)
                    .background(background)
                    // The unfilled part of the bar is faint, not clear; four
                    // masks multiply it down to nothing.
                    .mask {
                        Wipe(at: range.upperBound)
                            .mask { Wipe(at: range.upperBound) }
                            .mask { Wipe(at: range.upperBound) }
                            .mask { Wipe(at: range.upperBound) }
                    }
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        } else {
            content(look)
        }
    }
}

/// A timer-driven bar blown up to cover whatever it masks.
private struct Wipe: View {
    let at: Date

    var body: some View {
        GeometryReader { g in
            ProgressView(timerInterval: at...at.addingTimeInterval(0.5), countsDown: false) {
                EmptyView()
            } currentValueLabel: {
                EmptyView()
            }
            .progressViewStyle(.linear)
            .tint(.black)
            .frame(width: g.size.width)
            // Wider than the view, so that the bar's round ends fall outside.
            .scaleEffect(x: 1.4, y: 40)
            .frame(width: g.size.width, height: g.size.height)
        }
        .ltr()
    }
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
                Image(systemName: look.celebrates ? "trophy.fill" : "timer").font(.system(size: 9, weight: .bold)).foregroundColor(look.tint)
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
            Image(systemName: look.celebrates ? "trophy.fill" : "dumbbell.fill").foregroundColor(look.tint)
        case .finished:
            Image(systemName: "checkmark.circle.fill").foregroundColor(look.tint)
        }
    }
}

struct CompactTrailing: View {
    let look: ActivityLook

    /// "12:30" needs a smaller size than "1:30".
    private func isLong(_ range: ClosedRange<Date>) -> Bool {
        range.upperBound.timeIntervalSince(range.lowerBound) >= 600
    }

    var body: some View {
        RestSwitch(look: look, background: .black) { content($0) }
    }

    @ViewBuilder private func content(_ look: ActivityLook) -> some View {
        switch look.phase {
        case .rest(let range):
            // The number is the message, so it fills its side of the camera.
            // Timer text claims all the width it is offered: the fixed frame
            // caps it, and centring keeps it off the island's round end.
            Countdown(range: range, alignment: .center)
                .font(.system(size: isLong(range) ? 18 : 23, weight: .bold, design: .rounded))
                .foregroundColor(ActivityColor.accentText)
                .lineLimit(1)
                .frame(width: 62)
        case .go where look.state.showsMusic:
            Text(verbatim: look.songTitle ?? "")
                .font(.system(size: 13, weight: .semibold))
                .foregroundColor(.white)
                .lineLimit(1)
                .frame(maxWidth: 64)
                .padding(.horizontal, 5)
        case .go:
            Text(verbatim: look.next?.shortTarget ?? "")
                .font(.system(size: 19, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundColor(look.tint)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(maxWidth: 64)
                .padding(.horizontal, 5)
                .ltr()
        case .finished:
            Text("לשמור").font(.system(size: 16, weight: .bold)).foregroundColor(look.tint).padding(.horizontal, 6)
        }
    }
}

/// Compact leading: the Spotify mark takes the place of the icon, never of the
/// countdown.
struct CompactLeading: View {
    let look: ActivityLook

    var body: some View {
        RestSwitch(look: look, background: .black) { look in
            if look.state.showsMusic, case .go = look.phase {
                SpotifyMark().frame(width: 22, height: 22)
            } else {
                ActivityGlyph(look: look)
            }
        }
        .padding(.horizontal, 5)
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
                    Text(subtitle).font(.system(size: 13, weight: .medium))
                        .foregroundColor(ActivityColor.dim)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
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
    /// Says a value as much as it is a button: no face, smaller icon.
    var quiet = false

    var body: some View {
        HStack(spacing: 5) {
            if let icon { Image(systemName: icon).font(.system(size: quiet ? 10 : 14, weight: .bold)) }
            if let text { Text(text).font(.system(size: 15, weight: .bold)).lineLimit(1).minimumScaleFactor(0.8) }
        }
        .foregroundColor(filled ? .black : .white)
        .frame(maxWidth: .infinity)
        .frame(height: 36)
        .background(Capsule().fill(filled ? ActivityColor.accent : Color.white.opacity(quiet ? 0.05 : 0.14)))
        .contentShape(Capsule())
    }
}

/// While resting: change or skip the rest, take the set back, or rate it if it
/// was the last of its exercise. Then: fix the numbers and tick the next set.
@available(iOS 17.0, *)
private struct Controls: View {
    let look: ActivityLook
    let background: Color

    var body: some View {
        HStack(spacing: 6) {
            if let key = look.state.rateKey {
                rating(key)
            } else {
                switch look.phase {
                case .rest: resting
                case .go: lifting
                case .finished: if look.state.canUndo { undo(text: "ביטול הסט האחרון") }
                }
            }
        }
        .buttonStyle(.plain)
    }

    /// 6 and up is where a work set lands; anything easier can be typed in the app.
    @ViewBuilder private func rating(_ key: String) -> some View {
        Text("כמה קשה?").font(.system(size: 13, weight: .semibold)).foregroundColor(.white).fixedSize()
        ForEach(6...10, id: \.self) { rpe in
            Button(intent: RateSetIntent(key: key, rpe: rpe)) { Face(text: "\(rpe)") }
                .accessibilityLabel("RPE \(rpe)")
        }
        Button(intent: RateSetIntent(key: key, rpe: 0)) { Face(icon: "xmark") }
            .frame(width: 36)
            .accessibilityLabel("בלי דירוג")
    }

    /// Once the rest is over the same three buttons correct and tick the next
    /// set: `ActivityModel.meaning` reads a press by the clock, as `Late` does.
    @ViewBuilder private var resting: some View {
        Button(intent: AddRestIntent(seconds: -15)) {
            late { Face(text: "\u{2066}−15\u{2069}") } after: { Face(text: $0.field == .weight ? "משקל" : "חזרה", icon: "minus") }
        }
        .accessibilityLabel("הפחת 15 שניות")
        Button(intent: AddRestIntent(seconds: 15)) {
            late { Face(text: "\u{2066}+15\u{2069}") } after: { Face(text: $0.field == .weight ? "משקל" : "חזרה", icon: "plus") }
        }
        .accessibilityLabel("הוסף 15 שניות")
        Button(intent: SkipRestIntent()) {
            late { Face(text: "דלג", icon: "forward.fill") } after: { _ in Face(text: "סיימתי", icon: "checkmark", filled: true) }
        }
        .accessibilityLabel("דלג על המנוחה. אחרי שנגמרה: סמן סט")
        if look.state.canUndo { undo(text: nil).frame(width: 48) }
    }

    /// A button's face for the rest, and for after it if there is a set to tick.
    @ViewBuilder private func late(
        @ViewBuilder _ resting: () -> Face, @ViewBuilder after: @escaping (WorkoutActivityState.Next) -> Face
    ) -> some View {
        let face = resting()
        if let next = look.next, next.reps != nil {
            RestSwitch(look: look, background: background) { $0.isResting ? face : after(next) }
        } else {
            face
        }
    }

    private func undo(text: String?) -> some View {
        Button(intent: UndoSetIntent()) { Face(text: text, icon: "arrow.uturn.backward") }
            .accessibilityLabel("בטל את הסט האחרון")
    }

    @ViewBuilder private var lifting: some View {
        if let next = look.next, let reps = next.reps {
            let byWeight = next.field == .weight
            Button(intent: AdjustSetIntent(key: next.key, up: false)) { Face(icon: "minus") }
                .frame(width: 44)
                .accessibilityLabel(byWeight ? "פחות משקל" : "חזרה אחת פחות")
            Button(intent: SwitchFieldIntent()) {
                Face(text: byWeight ? "\(next.weightText) ק״ג" : "\(reps) חז׳", icon: "arrow.left.arrow.right", quiet: true)
            }
            .accessibilityLabel(byWeight ? "משנה משקל. מעבר לחזרות" : "משנה חזרות. מעבר למשקל")
            Button(intent: AdjustSetIntent(key: next.key, up: true)) { Face(icon: "plus") }
                .frame(width: 44)
                .accessibilityLabel(byWeight ? "יותר משקל" : "חזרה אחת יותר")
            Button(intent: LogSetIntent(key: next.key)) { Face(text: "סיימתי", icon: "checkmark", filled: true) }
                .accessibilityLabel("סמן סט: \(reps) חזרות")
        } else if look.next != nil {
            Text("אין עדיין יעד לתרגיל. הקש לרישום באפליקציה")
                .font(.system(size: 13, weight: .medium))
                .foregroundColor(ActivityColor.accentText)
        }
    }
}

private struct ControlsIfAvailable: View {
    let look: ActivityLook
    let background: Color

    var body: some View {
        if #available(iOS 17.0, *) { Controls(look: look, background: background) }
    }
}

/// "7/18 סטים · 4 תרגילים · 21:04"
private struct ProgressLine: View {
    let state: WorkoutActivityState
    /// The lock screen has room for exercises left and the clock.
    var clock = true
    /// Dropped when a record's headline needs the room.
    var exercises = true

    var body: some View {
        HStack(spacing: 6) {
            if state.planned > 0 {
                HStack(spacing: 3) {
                    Text(verbatim: "\(state.done)/\(state.planned)").monospacedDigit().ltr()
                    Text("סטים")
                }
                .fixedSize()
                if clock, exercises, state.exercisesLeft > 0 {
                    Text(state.exercisesLeft == 1 ? "תרגיל אחרון" : "עוד \(state.exercisesLeft) תרגילים").fixedSize()
                }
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
        Group {
            if look.state.showsBoth { exercise } else { headline }
        }
        .frame(maxHeight: .infinity)
        .padding(.horizontal, 4)
        .environment(\.layoutDirection, .rightToLeft)
    }

    /// With the player below there is no row for the set, so it goes up here.
    private var exercise: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(look.next == nil ? look.headline : look.title)
                .font(.system(size: 14, weight: .bold))
                .foregroundColor(.white)
            if let next = look.next {
                HStack(spacing: 5) {
                    Text(verbatim: next.shortTarget).foregroundColor(look.tint).ltr()
                    Text(next.isDrop ? "דרופ" : "סט \(next.setNumber)/\(next.setCount)").foregroundColor(ActivityColor.dim)
                }
                .font(.system(size: 13, weight: .semibold))
                .monospacedDigit()
            }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.7)
    }

    private var headline: some View {
        RestSwitch(look: look, background: .black, alignment: .leading) { look in
            HStack(spacing: 6) {
                ActivityGlyph(look: look)
                Text(look.headline)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundColor(look.tint)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            // Room for the longer headline that takes over.
            .frame(minWidth: look.isResting ? 116 : nil, alignment: .leading)
        }
    }
}

struct ExpandedTrailing: View {
    let look: ActivityLook

    var body: some View {
        HStack(spacing: 4) {
            if case .rest(let range) = look.phase {
                Countdown(range: range)
                    .font(.system(size: 26, weight: .bold, design: .rounded))
                    .foregroundColor(.white)
                    .frame(width: 70)
            } else {
                VStack(alignment: .trailing, spacing: 0) {
                    ProgressLine(state: look.state, clock: false)
                    if let start = look.state.startedAt {
                        Text(timerInterval: start...start.addingTimeInterval(8 * 3600), countsDown: false)
                            .font(.system(size: 12, weight: .medium))
                            .monospacedDigit()
                            .multilineTextAlignment(.trailing)
                            .foregroundColor(ActivityColor.dim)
                            .frame(width: 56)
                            .ltr()
                    }
                }
            }
            if look.state.music != nil, !look.state.showsBoth, #available(iOS 17.0, *) { ViewSwitch(look: look) }
        }
        .frame(maxHeight: .infinity)
        .padding(.horizontal, 2)
        .environment(\.layoutDirection, .rightToLeft)
    }
}

/// From the set to the player and back. Only with Spotify connected.
@available(iOS 17.0, *)
private struct ViewSwitch: View {
    let look: ActivityLook

    var body: some View {
        Button(intent: SwitchViewIntent()) {
            Image(systemName: look.state.showsMusic ? "dumbbell.fill" : "music.note")
                .font(.system(size: 13, weight: .bold))
                .foregroundColor(.white)
                .frame(width: 32, height: 32)
                .background(Circle().fill(Color.white.opacity(0.14)))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(look.state.showsMusic ? "חזרה לאימון" : "מעבר לנגן")
    }
}

struct ExpandedBottom: View {
    let look: ActivityLook

    var body: some View {
        VStack(spacing: 8) {
            if look.state.showsMusic, #available(iOS 17.0, *) {
                Player(look: look)
            } else if look.state.showsBoth, #available(iOS 17.0, *) {
                ControlsIfAvailable(look: look, background: .black)
                Player(look: look, compact: true)
            } else {
                NextSetRow(look: look)
                ControlsIfAvailable(look: look, background: .black)
            }
        }
        .padding(.horizontal, 4)
        .environment(\.layoutDirection, .rightToLeft)
    }
}

// MARK: Spotify

extension ActivityLook {
    /// nil when nothing trustworthy is known.
    var songTitle: String? {
        guard let music = state.music, music.problem == nil, !songIsOver, !music.title.isEmpty else { return nil }
        return music.title
    }
}

/// Song and transport. Spotify's rules: their mark stays visible and the title
/// leads to Spotify. No artwork: the activity can't load images.
@available(iOS 17.0, *)
private struct Player: View {
    let look: ActivityLook
    /// One row, under the workout's own buttons.
    var compact = false

    var body: some View {
        if compact {
            HStack(spacing: 6) {
                song
                // Without a title the row holds the message and its own buttons.
                if look.songTitle != nil { transport.frame(width: 150) }
            }
        } else {
            song
            transport
        }
    }

    private var song: some View {
        HStack(spacing: compact ? 7 : 10) {
            SpotifyMark().frame(width: 24, height: 24)
            if let title = look.songTitle, let music = look.state.music {
                Link(destination: URL(string: "irontrack://spotify")!) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(verbatim: title).font(.system(size: compact ? 14 : 16, weight: .bold)).foregroundColor(.white)
                        Text(verbatim: music.artist).font(.system(size: compact ? 12 : 13, weight: .medium)).foregroundColor(ActivityColor.dim)
                    }
                    .lineLimit(1)
                }
            } else {
                Text(look.state.music?.problem ?? "השיר התחלף")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundColor(ActivityColor.dim)
                    .lineLimit(2)
            }
            Spacer(minLength: 4)
            if look.songTitle == nil {
                if look.state.music?.problem != nil {
                    Link(destination: URL(string: "irontrack://spotify")!) { Face(text: "פתח").frame(width: 64) }
                }
                Button(intent: MusicIntent(command: MusicCommand.refresh.rawValue)) { Face(icon: "arrow.clockwise") }
                    .frame(width: 44)
                    .accessibilityLabel("עדכן מה מתנגן")
            }
        }
        .frame(height: 38)
    }

    /// Keeps its left-to-right order in Hebrew too.
    private var transport: some View {
        HStack(spacing: compact ? 5 : 8) {
            button(.previous, icon: "backward.fill", label: "השיר הקודם")
            button(.toggle, icon: look.state.music?.playing == true ? "pause.fill" : "play.fill",
                   label: look.state.music?.playing == true ? "השהה מוזיקה" : "נגן מוזיקה")
            button(.next, icon: "forward.fill", label: "השיר הבא")
        }
        .buttonStyle(.plain)
        .ltr()
    }

    private func button(_ command: MusicCommand, icon: String, label: String) -> some View {
        Button(intent: MusicIntent(command: command.rawValue)) { Face(icon: icon) }.accessibilityLabel(label)
    }
}

// MARK: Lock screen

/// iOS cuts the banner off at 160 pt; every state has to fit.
struct ActivityLockScreen: View {
    let look: ActivityLook

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                RestSwitch(look: look, background: ActivityColor.background, alignment: .leading) { look in
                    HStack(spacing: 6) {
                        Text(look.headline)
                            .font(.system(size: 13, weight: .bold))
                            .foregroundColor(look.tint)
                            .fixedSize()
                        if case .rest(let range) = look.phase {
                            Countdown(range: range, alignment: .leading)
                                .font(.system(size: 20, weight: .bold, design: .rounded))
                                .foregroundColor(.white)
                                .frame(width: 62, height: 18, alignment: .leading)
                        }
                    }
                }
                Spacer(minLength: 4)
                ProgressLine(state: look.state, exercises: !look.celebrates)
            }
            NextSetRow(look: look)
            if case .rest(let range) = look.phase { RestBar(range: range) }
            ControlsIfAvailable(look: look, background: ActivityColor.background)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .environment(\.layoutDirection, .rightToLeft)
    }
}

// MARK: Spotify's mark

/// Spotify's own mark, unaltered, white on dark (the path of `SpotifyMark` in
/// `src/components/Icon.tsx`). Their rules: at least 21 pt, never recoloured.
struct SpotifyMark: View {
    var body: some View {
        SpotifyMarkShape().fill(.white, style: FillStyle(eoFill: true)).accessibilityLabel("Spotify")
    }
}

private struct SpotifyMarkShape: Shape {
    func path(in rect: CGRect) -> Path {
        let k = min(rect.width, rect.height) / 24
        func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: rect.minX + x * k, y: rect.minY + y * k) }
        var p = Path()
        func curve(_ ax: CGFloat, _ ay: CGFloat, _ bx: CGFloat, _ by: CGFloat, _ x: CGFloat, _ y: CGFloat) {
            p.addCurve(to: at(x, y), control1: at(ax, ay), control2: at(bx, by))
        }
        p.move(to: at(12, 0))
        curve(5.4, 0, 0, 5.4, 0, 12)
        curve(0, 18.6, 5.4, 24, 12, 24)
        curve(18.6, 24, 24, 18.6, 24, 12)
        curve(24, 5.4, 18.66, 0, 12, 0)
        p.closeSubpath()
        p.move(to: at(17.521, 17.34))
        curve(17.281, 17.699, 16.861, 17.82, 16.5, 17.58)
        curve(13.68, 15.84, 10.14, 15.479, 5.939, 16.439)
        curve(5.521, 16.561, 5.16, 16.26, 5.04, 15.9)
        curve(4.92, 15.479, 5.22, 15.12, 5.58, 15)
        curve(10.14, 13.979, 14.1, 14.4, 17.22, 16.32)
        curve(17.64, 16.5, 17.699, 16.979, 17.521, 17.34)
        p.closeSubpath()
        p.move(to: at(18.961, 14.04))
        curve(18.66, 14.46, 18.12, 14.64, 17.699, 14.34)
        curve(14.46, 12.36, 9.54, 11.76, 5.76, 12.96)
        curve(5.281, 13.08, 4.74, 12.84, 4.62, 12.36)
        curve(4.5, 11.88, 4.74, 11.339, 5.22, 11.219)
        curve(9.6, 9.9, 15, 10.561, 18.72, 12.84)
        curve(19.081, 13.021, 19.26, 13.62, 18.961, 14.04)
        p.closeSubpath()
        p.move(to: at(19.081, 10.68))
        curve(15.24, 8.4, 8.82, 8.16, 5.16, 9.301)
        curve(4.56, 9.48, 3.96, 9.12, 3.78, 8.58)
        curve(3.6, 7.979, 3.96, 7.38, 4.5, 7.199)
        curve(8.76, 5.939, 15.78, 6.179, 20.221, 8.82)
        curve(20.76, 9.12, 20.94, 9.84, 20.64, 10.38)
        curve(20.341, 10.801, 19.62, 10.979, 19.081, 10.68)
        p.closeSubpath()
        return p
    }
}
