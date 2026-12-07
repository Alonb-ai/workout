import SwiftUI
import WatchCore

struct WorkoutView: View {
    @EnvironmentObject private var model: WatchModel
    let workoutId: String
    @Binding var path: [Route]

    var body: some View {
        if let w = model.workout(workoutId) {
            let progress = SetLogic.progress(w)
            let current = w.exercises.firstIndex { !SetLogic.isFinished($0) }
            List {
                Section {
                    ProgressHeader(done: progress.done, planned: progress.planned, date: w.sessionDate)
                }
                ForEach(Array(w.exercises.enumerated()), id: \.element.id) { i, ex in
                    NavigationLink(value: Route.exercise(workoutId: w.id, exerciseId: ex.id)) {
                        ExerciseRow(exercise: ex, isCurrent: i == current)
                    }
                    .accessibilityIdentifier("exercise-\(ex.id)")
                }
                Section {
                    Text("סיום ושמירה — באייפון. כל סט שסימנת כאן נכנס לטיוטה שם.")
                        .font(.caption2)
                        .foregroundStyle(Theme.dim)
                        .listRowBackground(Color.clear)
                    if model.pendingCount > 0 {
                        PendingFooter(count: model.pendingCount)
                    }
                }
            }
            .navigationTitle(w.code)
        } else {
            // The phone dropped this workout from the plan since the watch opened it.
            Text("האימון הזה כבר לא בתכנית באייפון.")
                .font(.footnote)
                .multilineTextAlignment(.center)
                .navigationTitle("Iron Track")
        }
    }
}

private struct ProgressHeader: View {
    let done: Int
    let planned: Int
    let date: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text("\(done)")
                    .font(.system(.title2, design: .monospaced).weight(.bold))
                Text("/ \(planned) סטים")
                    .font(.footnote)
                    .foregroundStyle(Theme.dim)
            }
            ProgressView(value: planned > 0 ? min(Double(done) / Double(planned), 1) : 0)
                .tint(done >= planned && planned > 0 ? Theme.good : Theme.accent)
            if date != todayISO() {
                Text("טיוטה מ-\(hebrewDate(date))")
                    .font(.caption2)
                    .foregroundStyle(Theme.accentText)
            }
        }
        .listRowBackground(Color.clear)
    }
}

private struct ExerciseRow: View {
    let exercise: WatchExercise
    let isCurrent: Bool

    var body: some View {
        let done = SetLogic.doneWorkSets(exercise)
        let finished = SetLogic.isFinished(exercise)
        HStack(spacing: 6) {
            Circle()
                .fill(finished ? Theme.good : isCurrent ? Theme.accent : Color.clear)
                .overlay(Circle().stroke(Theme.dim.opacity(finished || isCurrent ? 0 : 0.6), lineWidth: 1))
                .frame(width: 8, height: 8)
            VStack(alignment: .leading, spacing: 1) {
                Text(exercise.name)
                    .font(.body)
                    .lineLimit(2)
                Text("\(done)/\(exercise.targetSets)")
                    .font(.system(.caption2, design: .monospaced))
                    .foregroundStyle(finished ? Theme.good : Theme.dim)
            }
        }
    }
}

func todayISO() -> String {
    let f = DateFormatter()
    f.calendar = Calendar(identifier: .gregorian)
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    return f.string(from: Date())
}

func hebrewDate(_ iso: String) -> String {
    let parse = DateFormatter()
    parse.calendar = Calendar(identifier: .gregorian)
    parse.locale = Locale(identifier: "en_US_POSIX")
    parse.dateFormat = "yyyy-MM-dd"
    guard let d = parse.date(from: iso) else { return iso }
    let out = DateFormatter()
    out.locale = Locale(identifier: "he")
    out.dateFormat = "d בMMM"
    return out.string(from: d)
}
