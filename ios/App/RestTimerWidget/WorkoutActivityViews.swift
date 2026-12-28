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

    var title: String {
        if case .finished = phase { return "נשאר לשמור את האימון" }
        if let next { return next.exerciseName }
        return state.restLabel.isEmpty ? "הזמן לסט הבא" : state.restLabel
    }

    /// "סט 3/4", or the news of a record.
    var setText: String? {
        if celebrates { return "שיא חדש" }
        guard let next else { return nil }
        return next.isDrop ? "דרופ" : "סט \(next.setNumber)/\(next.setCount)"
    }

    /// Opens the workout itself; without one, wherever the app was.
    var url: URL? { state.workoutId.flatMap { URL(string: "irontrack://workout/\($0)") } }
}

extension WorkoutActivityState.Next {
    private static func text(_ kg: Double) -> String {
        kg.formatted(.number.precision(.fractionLength(0...2)).grouping(.never).locale(Locale(identifier: "en_US")))
    }

    var weightText: String { Self.text(weight) }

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

/// What the last tick asks about, in place of everything else.
private struct RatingQuestion: View {
    let key: String

    var body: some View {
        HStack {
            Text("כמה קשה היה הסט?").font(.system(size: 17, weight: .bold)).foregroundColor(.white)
            Spacer(minLength: 4)
            if #available(iOS 17.0, *) {
                Button(intent: RateSetIntent(key: key, rpe: 0)) { Face(text: "דלג", quiet: true) }
                    .frame(width: 60)
                    .buttonStyle(.plain)
                    .accessibilityLabel("בלי דירוג")
            }
        }
        .frame(height: 32)
    }
}

/// "62.5×9". At the bar a tap moves −/+ from the reps to the weight and back;
/// the orange number is the one they change.
private struct TargetText: View {
    let look: ActivityLook
    let background: Color
    var size: CGFloat = 26

    var body: some View {
        if let next = look.next, next.reps == nil, next.weight == 0 {
            EmptyView()
        } else if let next = look.next, #available(iOS 17.0, *) {
            Button(intent: SwitchFieldIntent()) {
                RestSwitch(look: look, background: background) { figures(next, live: !$0.isResting) }
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(next.shortTarget). מעבר בין משקל לחזרות")
        } else if let next = look.next {
            figures(next, live: false)
        }
    }

    private func figures(_ next: WorkoutActivityState.Next, live: Bool) -> some View {
        func color(_ field: WorkoutActivityState.Field) -> Color {
            live && next.reps != nil && next.field == field ? ActivityColor.accentText : .white
        }
        return HStack(spacing: 1) {
            if next.weight > 0 || next.field == .weight {
                Text(verbatim: next.weightText).foregroundColor(color(.weight))
            }
            if let reps = next.reps {
                Text(verbatim: "×").foregroundColor(ActivityColor.dim)
                Text(verbatim: "\(reps)").foregroundColor(color(.reps))
            }
        }
        .font(.system(size: size, weight: .bold, design: .rounded))
        .monospacedDigit()
        .fixedSize()
        .ltr()
    }
}

/// The set number, or a record.
private struct SetLabel: View {
    let look: ActivityLook

    var body: some View {
        if let text = look.setText {
            HStack(spacing: 4) {
                if look.celebrates { Image(systemName: "trophy.fill") }
                Text(text)
            }
            .font(.system(size: 15, weight: .semibold))
            .foregroundColor(look.celebrates ? ActivityColor.gold : ActivityColor.dim)
            .lineLimit(1)
        }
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
    /// Lesser actions: no face, dimmed.
    var quiet = false

    var body: some View {
        HStack(spacing: 5) {
            if let icon { Image(systemName: icon).font(.system(size: 15, weight: .bold)) }
            if let text { Text(text).font(.system(size: 15, weight: .bold)).lineLimit(1).minimumScaleFactor(0.8) }
        }
        .foregroundColor(filled ? .black : quiet ? ActivityColor.dim : .white)
        .frame(maxWidth: .infinity)
        .frame(height: 36)
        .background(Capsule().fill(filled ? ActivityColor.accent : Color.white.opacity(quiet ? 0 : 0.14)))
        .contentShape(Capsule())
    }
}

/// While resting: change or skip the rest, or take the set back. Then: fix the
/// numbers and tick the next set. A set that asks for a rating comes first.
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

    /// 5 = "easy", the lowest the coach tells apart; the app has the full scale.
    @ViewBuilder private func rating(_ key: String) -> some View {
        ForEach(5...10, id: \.self) { rpe in
            Button(intent: RateSetIntent(key: key, rpe: rpe)) { Face(text: "\(rpe)") }
                .accessibilityLabel("RPE \(rpe)")
        }
    }

    /// Once the rest is over the same three buttons correct and tick the next
    /// set: `ActivityModel.meaning` reads a press by the clock, as `Late` does.
    @ViewBuilder private var resting: some View {
        Button(intent: AddRestIntent(seconds: -15)) {
            late { Face(text: "\u{2066}−15\u{2069}") } after: { Face(icon: "minus") }
        }
        .frame(width: 64)
        .accessibilityLabel("הפחת 15 שניות")
        Button(intent: AddRestIntent(seconds: 15)) {
            late { Face(text: "\u{2066}+15\u{2069}") } after: { Face(icon: "plus") }
        }
        .frame(width: 64)
        .accessibilityLabel("הוסף 15 שניות")
        Button(intent: SkipRestIntent()) {
            late { Face(text: "דלג") } after: { Face(text: "סיימתי", icon: "checkmark", filled: true) }
        }
        .accessibilityLabel("דלג על המנוחה. אחרי שנגמרה: סמן סט")
        if look.state.canUndo { undo(text: nil).frame(width: 44) }
    }

    /// A button's face for the rest, and for after it if there is a set to tick.
    @ViewBuilder private func late(
        @ViewBuilder _ resting: () -> Face, @ViewBuilder after: @escaping () -> Face
    ) -> some View {
        let face = resting()
        if look.next?.reps != nil {
            RestSwitch(look: look, background: background) { $0.isResting ? face : after() }
        } else {
            face
        }
    }

    private func undo(text: String?) -> some View {
        Button(intent: UndoSetIntent()) { Face(text: text, icon: "arrow.uturn.backward", quiet: text == nil) }
            .accessibilityLabel("בטל את הסט האחרון")
    }

    @ViewBuilder private var lifting: some View {
        if let next = look.next, let reps = next.reps {
            let byWeight = next.field == .weight
            Button(intent: AdjustSetIntent(key: next.key, up: false)) { Face(icon: "minus") }
                .frame(width: 64)
                .accessibilityLabel(byWeight ? "פחות משקל" : "חזרה אחת פחות")
            Button(intent: AdjustSetIntent(key: next.key, up: true)) { Face(icon: "plus") }
                .frame(width: 64)
                .accessibilityLabel(byWeight ? "יותר משקל" : "חזרה אחת יותר")
            Button(intent: LogSetIntent(key: next.key)) { Face(text: "סיימתי", icon: "checkmark", filled: true) }
                .accessibilityLabel("סמן סט: \(reps) חזרות")
        } else if look.next != nil {
            Text("אין עדיין יעד. הקש לרישום באפליקציה")
                .font(.system(size: 15, weight: .medium))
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

// MARK: Dynamic Island, expanded

struct ExpandedLeading: View {
    let look: ActivityLook

    var body: some View {
        Group {
            if look.state.rateKey != nil {
                Color.clear.frame(width: 1)
            } else if case .finished = look.phase {
                ActivityGlyph(look: look).font(.system(size: 26))
            } else if look.state.showsBoth, look.next != nil {
                exercise
            } else {
                SetLabel(look: look)
            }
        }
        .frame(maxHeight: .infinity)
        .padding(.horizontal, 4)
        .environment(\.layoutDirection, .rightToLeft)
    }

    /// With the player below there is no row for the set, so it goes up here.
    private var exercise: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(look.title).font(.system(size: 15, weight: .bold)).foregroundColor(.white).lineLimit(1)
            HStack(spacing: 6) {
                TargetText(look: look, background: .black, size: 15)
                SetLabel(look: look)
            }
        }
    }
}

struct ExpandedTrailing: View {
    let look: ActivityLook

    var body: some View {
        HStack(spacing: 4) {
            if case .finished = look.phase {
                EmptyView()
            } else {
                RestClock(look: look, background: .black)
            }
            if look.state.music != nil, !look.state.showsBoth, #available(iOS 17.0, *) { ViewSwitch(look: look) }
        }
        .frame(maxHeight: .infinity)
        .padding(.horizontal, 2)
        .environment(\.layoutDirection, .rightToLeft)
    }
}

/// The countdown, gone the moment it is over.
private struct RestClock: View {
    let look: ActivityLook
    let background: Color

    var body: some View {
        RestSwitch(look: look, background: background, alignment: .trailing) { look in
            if case .rest(let range) = look.phase {
                Countdown(range: range)
                    .font(.system(size: 26, weight: .bold, design: .rounded))
                    .foregroundColor(ActivityColor.accentText)
                    .frame(width: 70)
            } else if case .finished = look.phase {
                ActivityGlyph(look: look).font(.system(size: 20))
            } else {
                Color.clear.frame(width: 1, height: 1)
            }
        }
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
            if let key = look.state.rateKey {
                RatingQuestion(key: key)
                ControlsIfAvailable(look: look, background: .black)
            } else if look.state.showsMusic, #available(iOS 17.0, *) {
                Player(look: look)
            } else if look.state.showsBoth, #available(iOS 17.0, *) {
                ControlsIfAvailable(look: look, background: .black)
                Player(look: look, compact: true)
            } else {
                HStack(spacing: 12) {
                    Text(look.title)
                        .font(.system(size: 17, weight: .bold))
                        .foregroundColor(.white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Spacer(minLength: 4)
                    TargetText(look: look, background: .black)
                }
                .frame(height: 32)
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
            if look.songTitle != nil { transport }
        }
    }

    private var song: some View {
        HStack(spacing: compact ? 7 : 10) {
            SpotifyMark().frame(width: 24, height: 24)
            if let title = look.songTitle, let music = look.state.music {
                Link(destination: URL(string: "irontrack://spotify")!) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(verbatim: title).font(.system(size: compact ? 15 : 17, weight: .bold)).foregroundColor(.white)
                        Text(verbatim: music.artist).font(.system(size: compact ? 12 : 15, weight: .medium)).foregroundColor(ActivityColor.dim)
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
        Button(intent: MusicIntent(command: command.rawValue)) { Face(icon: icon, quiet: compact) }.accessibilityLabel(label)
    }
}

// MARK: Lock screen

/// iOS cuts the banner off at 160 pt; every state has to fit.
struct ActivityLockScreen: View {
    let look: ActivityLook

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let key = look.state.rateKey {
                RatingQuestion(key: key)
            } else {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(look.title)
                            .font(.system(size: 17, weight: .bold))
                            .foregroundColor(.white)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        HStack(spacing: 8) {
                            TargetText(look: look, background: ActivityColor.background, size: 17)
                            SetLabel(look: look)
                        }
                    }
                    Spacer(minLength: 4)
                    RestClock(look: look, background: ActivityColor.background)
                }
            }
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
