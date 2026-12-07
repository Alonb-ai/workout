import SwiftUI
import WatchCore

struct RootView: View {
    @EnvironmentObject private var model: WatchModel
    @EnvironmentObject private var rest: RestTimer
    @State private var path: [Route] = []

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if model.pack == nil {
                    EmptyPackView()
                } else {
                    WorkoutListView()
                }
            }
            .hebrewContent()
            .navigationTitle("Iron Track")
            .navigationDestination(for: Route.self) { route in
                switch route {
                case .workout(let id):
                    WorkoutView(workoutId: id, path: $path).hebrewContent()
                case .exercise(let workoutId, let exerciseId):
                    ExerciseView(workoutId: workoutId, exerciseId: exerciseId, path: $path).hebrewContent()
                }
            }
        }
        .fullScreenCover(isPresented: Binding(get: { rest.isActive }, set: { if !$0 { rest.stop() } })) {
            RestView().hebrewContent()
        }
    }
}

private struct EmptyPackView: View {
    @EnvironmentObject private var model: WatchModel

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Image(systemName: "iphone.and.arrow.forward")
                    .font(.title2)
                    .foregroundStyle(Theme.accent)
                Text("פתחו את Iron Track באייפון פעם אחת כדי לטעון את התכנית לשעון.")
                    .font(.footnote)
                    .multilineTextAlignment(.center)
                Button("נסו שוב") { model.requestPack() }
                    .disabled(!model.phoneReachable)
                if !model.phoneReachable {
                    Text("האייפון לא בטווח")
                        .font(.caption2)
                        .foregroundStyle(Theme.dim)
                }
            }
            .padding(.horizontal, 4)
        }
    }
}

private struct WorkoutListView: View {
    @EnvironmentObject private var model: WatchModel

    var body: some View {
        List {
            ForEach(model.workouts) { w in
                NavigationLink(value: Route.workout(w.id)) {
                    WorkoutRow(workout: w, suggested: w.id == model.suggestedWorkoutId)
                }
                .accessibilityIdentifier("workout-\(w.code)")
            }
            if model.pendingCount > 0 {
                PendingFooter(count: model.pendingCount)
            }
        }
    }
}

private struct WorkoutRow: View {
    let workout: WatchWorkout
    let suggested: Bool

    var body: some View {
        let progress = SetLogic.progress(workout)
        HStack(spacing: 8) {
            Text(workout.code)
                .font(.system(.title3, design: .monospaced).weight(.bold))
                .foregroundStyle(Theme.accentText)
                .frame(minWidth: 28)
            VStack(alignment: .leading, spacing: 2) {
                Text(shortName(workout.name))
                    .font(.headline)
                    .lineLimit(2)
                Group {
                    if workout.inProgress {
                        Text("בתהליך · \(progress.done)/\(progress.planned)")
                            .foregroundStyle(Theme.accentText)
                    } else if suggested {
                        Text("הבא בתור").foregroundStyle(Theme.good)
                    } else {
                        Text("\(workout.exercises.count) תרגילים").foregroundStyle(Theme.dim)
                    }
                }
                .font(.caption2)
            }
        }
        .padding(.vertical, 2)
    }
}

struct PendingFooter: View {
    let count: Int

    var body: some View {
        Label {
            Text(count == 1 ? "סט אחד ממתין לאייפון" : "\(count) סטים ממתינים לאייפון")
        } icon: {
            Image(systemName: "arrow.triangle.2.circlepath")
        }
        .font(.caption2)
        .foregroundStyle(Theme.dim)
        .listRowBackground(Color.clear)
        .accessibilityHint("הסטים שמורים בשעון ויעברו לאייפון כשיהיה בטווח")
    }
}

/// "Push — חזה וכתפיים" → "Push", like the phone's header.
func shortName(_ name: String) -> String {
    name.components(separatedBy: "—").first?.trimmingCharacters(in: .whitespaces) ?? name
}
