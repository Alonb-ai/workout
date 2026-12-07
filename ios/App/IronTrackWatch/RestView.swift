import SwiftUI
import WatchCore

struct RestView: View {
    @EnvironmentObject private var rest: RestTimer

    var body: some View {
        VStack(spacing: 6) {
            if let end = rest.endsAt, let start = rest.startedAt {
                Text(rest.finished ? "המנוחה נגמרה" : "מנוחה")
                    .font(.caption)
                    .foregroundStyle(rest.finished ? Theme.good : Theme.dim)
                ZStack {
                    TimelineView(.periodic(from: .now, by: 1)) { ctx in
                        let total = max(end.timeIntervalSince(start), 1)
                        let left = max(end.timeIntervalSince(ctx.date), 0)
                        Circle()
                            .trim(from: 0, to: left / total)
                            .stroke(Theme.accent, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                            .rotationEffect(.degrees(-90))
                            .animation(.linear(duration: 1), value: left)
                    }
                    Circle().stroke(Theme.field, lineWidth: 6)
                    if rest.finished {
                        Image(systemName: "checkmark")
                            .font(.title)
                            .foregroundStyle(Theme.good)
                    } else {
                        Text(timerInterval: Date()...max(end, Date()), countsDown: true)
                            .font(.system(size: 30, weight: .bold, design: .monospaced))
                            .multilineTextAlignment(.center)
                    }
                }
                .frame(width: 110, height: 110)
                if !rest.label.isEmpty {
                    Text(rest.label)
                        .font(.caption2)
                        .lineLimit(1)
                        .foregroundStyle(Theme.dim)
                }
                HStack(spacing: 6) {
                    Button("+15") { rest.add(15) }
                        .accessibilityLabel("הוסף 15 שניות")
                    Button(rest.finished ? "המשך" : "דלג") { rest.stop() }
                        .tint(rest.finished ? Theme.good : nil)
                }
                .controlSize(.small)
            }
        }
    }
}
