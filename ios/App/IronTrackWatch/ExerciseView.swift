import SwiftUI
import WatchKit
import WatchCore

/// One exercise: the prescribed numbers, the set you are on, and a ✓.
///
/// The editor starts from what the phone would log on a one-tap ✓ (typed
/// numbers, else the prescription, else the previous set), so a normal set is
/// one tap here too. The Digital Crown moves the selected number — weight by
/// the exercise's loading step, reps by one; − / + do the same by touch.
struct ExerciseView: View {
    @EnvironmentObject private var model: WatchModel
    @EnvironmentObject private var rest: RestTimer
    let workoutId: String
    let exerciseId: String
    @Binding var path: [Route]

    private enum Field { case weight, reps }

    /// The set being edited; nil follows the first set not yet done.
    @State private var selected: Int?
    @State private var values = SetValues(weight: 0, reps: nil)
    /// Which set `values` were loaded for, so a pack update does not wipe an edit.
    @State private var loadedKey: String?
    @State private var field: Field = .reps
    @State private var crown: Double = 0
    @State private var crownApplied: Double = 0
    @State private var supersetNext: String?
    @FocusState private var editorFocused: Bool

    var body: some View {
        if let w = model.workout(workoutId), let exIndex = w.exercises.firstIndex(where: { $0.id == exerciseId }) {
            content(w, exIndex)
        } else {
            Text("התרגיל הוסר מהאימון באייפון.")
                .font(.footnote)
                .multilineTextAlignment(.center)
        }
    }

    private func setIndex(_ ex: WatchExercise) -> Int {
        if let s = selected { return min(s, ex.sets.count) }
        return SetLogic.currentSetIndex(ex) ?? max(ex.sets.count - 1, 0)
    }

    @ViewBuilder
    private func content(_ w: WatchWorkout, _ exIndex: Int) -> some View {
        let ex = w.exercises[exIndex]
        let index = setIndex(ex)
        let isNew = index >= ex.sets.count
        let current: WatchSet? = isNew ? nil : ex.sets[index]
        let finished = SetLogic.isFinished(ex)

        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                Header(exercise: ex)

                SetDots(exercise: ex, selected: index) { tapped in
                    selected = tapped
                }

                editor(ex: ex, index: index, set: current)

                actionButton(w: w, exIndex: exIndex, ex: ex, index: index, set: current)

                if let partner = supersetNext {
                    Button {
                        if let p = w.exercises.first(where: { $0.name == partner }) {
                            replaceTop(with: .exercise(workoutId: w.id, exerciseId: p.id))
                        }
                    } label: {
                        Label("סופרסט · עכשיו \(partner)", systemImage: "arrow.uturn.backward")
                            .font(.footnote)
                    }
                    .tint(Theme.accent)
                }

                if finished && supersetNext == nil {
                    nextExerciseButton(w, exIndex)
                }

                if finished || isNew == false && index == ex.sets.count - 1 && current?.done == true {
                    Button {
                        selected = ex.sets.count
                    } label: {
                        Label("הוסף סט", systemImage: "plus")
                            .font(.footnote)
                    }
                }
            }
            // Right-aligned Hebrew ran under the scroll indicator by the crown.
            .padding(.leading, 6)
        }
        .navigationTitle(w.code)
        .onAppear {
            load(ex, index: index, force: false)
            editorFocused = true
        }
        .onChange(of: "\(ex.id)#\(index)") { _, _ in
            load(ex, index: index, force: false)
        }
    }

    // MARK: Editor

    @ViewBuilder
    private func editor(ex: WatchExercise, index: Int, set: WatchSet?) -> some View {
        VStack(spacing: 4) {
            HStack(spacing: 6) {
                ValueBox(title: values.weight == 0 ? "ק״ג · גוף" : "ק״ג",
                         value: Format.kg(values.weight),
                         selected: field == .weight && editorFocused,
                         done: set?.done == true) {
                    field = .weight
                    editorFocused = true
                }
                .accessibilityIdentifier("weight")
                ValueBox(title: "חזרות",
                         value: values.reps.map(String.init) ?? "—",
                         selected: field == .reps && editorFocused,
                         done: set?.done == true) {
                    field = .reps
                    editorFocused = true
                }
                .accessibilityIdentifier("reps")
            }
            .focusable(true)
            .focused($editorFocused)
            .digitalCrownRotation($crown, from: -100_000, through: 100_000, by: 1,
                                  sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
            .onChange(of: crown) { _, newValue in
                let ticks = Int(newValue - crownApplied)
                guard ticks != 0 else { return }
                crownApplied += Double(ticks)
                nudge(ex: ex, index: index, ticks: ticks)
            }

            HStack(spacing: 6) {
                Button { nudge(ex: ex, index: index, ticks: -1) } label: {
                    Image(systemName: "minus").frame(maxWidth: .infinity)
                }
                .accessibilityLabel(field == .weight ? "הורד משקל" : "הורד חזרה")
                Button { nudge(ex: ex, index: index, ticks: 1) } label: {
                    Image(systemName: "plus").frame(maxWidth: .infinity)
                }
                .accessibilityLabel(field == .weight ? "הוסף משקל" : "הוסף חזרה")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
        }
    }

    private func nudge(ex: WatchExercise, index: Int, ticks: Int) {
        switch field {
        case .weight:
            values.weight = Stepper.weight(values.weight, ticks: ticks, step: ex.stepKg)
        case .reps:
            let start = (index < ex.sets.count ? ex.sets[index].ghostReps : nil) ?? ex.repsMin
            values.reps = Stepper.reps(values.reps, ticks: ticks, start: start)
        }
    }

    private func load(_ ex: WatchExercise, index: Int, force: Bool) {
        let key = "\(ex.id)#\(index)"
        guard force || loadedKey != key else { return }
        loadedKey = key
        values = SetLogic.prefill(ex, setIndex: index)
        field = values.reps == nil ? .reps : field
    }

    // MARK: Actions

    @ViewBuilder
    private func actionButton(w: WatchWorkout, exIndex: Int, ex: WatchExercise, index: Int, set: WatchSet?) -> some View {
        if let s = set, s.done {
            let changed = s.weight != values.weight || s.reps != values.reps
            if changed {
                Button { complete(w: w, exIndex: exIndex, ex: ex, index: index, restAfter: false) } label: {
                    Label("עדכן סט", systemImage: "checkmark").frame(maxWidth: .infinity)
                }
                .tint(Theme.good)
                .disabled(!values.canComplete)
            } else {
                Button(role: .destructive) { untick(w: w, ex: ex, index: index) } label: {
                    Label("בטל סימון", systemImage: "arrow.uturn.backward").frame(maxWidth: .infinity)
                }
            }
        } else {
            Button { complete(w: w, exIndex: exIndex, ex: ex, index: index, restAfter: true) } label: {
                Label("סיימתי סט", systemImage: "checkmark")
                    .font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 36)
            }
            .tint(Theme.good)
            .disabled(!values.canComplete)
            .accessibilityHint(values.canComplete ? "" : "בחרו מספר חזרות עם הכתר")
        }
    }

    private func complete(w: WatchWorkout, exIndex: Int, ex: WatchExercise, index: Int, restAfter: Bool) {
        guard let reps = values.reps, reps > 0 else { return }
        model.log(workout: w, exercise: ex, setIndex: index, weight: values.weight, reps: reps, done: true)
        selected = nil
        loadedKey = nil
        supersetNext = nil

        guard let updated = model.workout(w.id),
              let i = updated.exercises.firstIndex(where: { $0.id == ex.id }) else { return }
        let nowFinished = SetLogic.isFinished(updated.exercises[i])
        WKInterfaceDevice.current().play(nowFinished ? .success : .click)
        guard restAfter else { return }
        switch Rest.after(updated, exerciseIndex: i, setIndex: index) {
        case .rest(let seconds, let label):
            rest.start(seconds: seconds, label: label)
        case .next(let name):
            supersetNext = name
            WKInterfaceDevice.current().play(.directionUp)
        case .none:
            break
        }
    }

    private func untick(w: WatchWorkout, ex: WatchExercise, index: Int) {
        model.log(workout: w, exercise: ex, setIndex: index, weight: values.weight, reps: values.reps ?? 0, done: false)
        selected = index
        WKInterfaceDevice.current().play(.retry)
    }

    @ViewBuilder
    private func nextExerciseButton(_ w: WatchWorkout, _ exIndex: Int) -> some View {
        if let j = SetLogic.nextExerciseIndex(w, after: exIndex) {
            Button {
                replaceTop(with: .exercise(workoutId: w.id, exerciseId: w.exercises[j].id))
            } label: {
                VStack(alignment: .leading, spacing: 1) {
                    Text("התרגיל הבא").font(.caption2).foregroundStyle(Theme.dim)
                    Text(w.exercises[j].name).font(.footnote.weight(.semibold)).lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .tint(Theme.accent)
        } else {
            Text("כל הסטים סומנו. לשמירה: ״סיים ושמור״ באייפון.")
                .font(.caption2)
                .foregroundStyle(Theme.good)
        }
    }

    private func replaceTop(with route: Route) {
        if path.isEmpty { path = [route] } else { path[path.count - 1] = route }
    }
}

// MARK: - Pieces

private struct Header: View {
    let exercise: WatchExercise

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(exercise.name)
                .font(.headline)
                .lineLimit(2)
            if let p = exercise.prescription {
                HStack(spacing: 4) {
                    Text(p.label)
                        .foregroundStyle(Theme.accentText)
                    Text("\(Format.kg(p.weight))×\(p.reps)")
                        .font(.system(.caption2, design: .monospaced))
                        .environment(\.layoutDirection, .leftToRight)
                }
                .font(.caption2)
            } else {
                Text("\(exercise.repsMin)–\(exercise.repsMax) חזרות")
                    .font(.caption2)
                    .foregroundStyle(Theme.dim)
            }
        }
    }
}

private struct SetDots: View {
    let exercise: WatchExercise
    let selected: Int
    let onTap: (Int) -> Void

    var body: some View {
        let count = max(exercise.sets.count, selected + 1)
        HStack(spacing: 4) {
            Text("סט \(selected + 1)/\(max(exercise.targetSets, exercise.sets.filter { !$0.isDrop }.count))")
                .font(.caption2.weight(.semibold))
            Spacer(minLength: 2)
            ForEach(0..<count, id: \.self) { i in
                let s: WatchSet? = i < exercise.sets.count ? exercise.sets[i] : nil
                Button { onTap(i) } label: {
                    Circle()
                        .fill(s?.done == true ? Theme.good : Color.clear)
                        .overlay(Circle().stroke(i == selected ? Theme.accent : Theme.dim.opacity(0.6),
                                                 lineWidth: i == selected ? 2 : 1))
                        .frame(width: s?.isDrop == true ? 7 : 10, height: s?.isDrop == true ? 7 : 10)
                        .frame(width: 16, height: 22)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(s?.done == true ? "סט \(i + 1), בוצע" : "סט \(i + 1)")
                .accessibilityIdentifier("set-\(i + 1)")
            }
        }
    }
}

private struct ValueBox: View {
    let title: String
    let value: String
    let selected: Bool
    let done: Bool
    let onTap: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            Text(value)
                .font(.system(size: 28, weight: .bold, design: .monospaced))
                .minimumScaleFactor(0.6)
                .lineLimit(1)
                .foregroundStyle(done ? Theme.good : .primary)
            Text(title)
                .font(.caption2)
                .foregroundStyle(Theme.dim)
        }
        .frame(maxWidth: .infinity, minHeight: 56)
        .background(RoundedRectangle(cornerRadius: 10).fill(Theme.field))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(selected ? Theme.accent : .clear, lineWidth: 2))
        .contentShape(Rectangle())
        .onTapGesture(perform: onTap)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}
