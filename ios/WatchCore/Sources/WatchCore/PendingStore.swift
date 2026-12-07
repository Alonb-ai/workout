import Foundation

/// Every set logged on the watch, kept on disk until the phone confirms it is
/// written into the workout draft. This is what makes a set on the wrist safe
/// with the phone dead, in a locker, or with its app suspended: nothing is
/// forgotten until an ack names it.
///
/// Acked events are kept a little longer, until a pack built after the ack
/// arrives — otherwise the set would vanish from the screen for the second
/// between "safe on the phone" and "the phone's new pack shows it".
public struct PendingState: Codable, Equatable, Sendable {
    public var pending: [WatchEvent] = []
    /// Event id → epoch ms the ack arrived.
    public var acked: [String: Double] = [:]
    /// Acked events still shown on top of the pack (see above).
    public var ackedEvents: [WatchEvent] = []

    public init() {}
}

public final class PendingStore {
    public private(set) var state: PendingState
    private let url: URL?

    /// `url` nil keeps everything in memory (tests, previews).
    public init(url: URL?) {
        self.url = url
        if let url, let data = try? Data(contentsOf: url),
           let saved = try? JSONDecoder().decode(PendingState.self, from: data) {
            state = saved
        } else {
            state = PendingState()
        }
    }

    public static func defaultURL() -> URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("watch-pending.json")
    }

    /// Records a tap. Written to disk before it is sent anywhere.
    public func add(_ event: WatchEvent) {
        state.pending.append(event)
        save()
    }

    /// The phone has the events in IndexedDB.
    public func ack(_ ids: [String], at now: Double = epochMs()) {
        let set = Set(ids)
        guard !set.isEmpty else { return }
        let moved = state.pending.filter { set.contains($0.id) }
        state.pending.removeAll { set.contains($0.id) }
        for e in moved {
            state.acked[e.id] = now
            state.ackedEvents.append(e)
        }
        save()
    }

    /// A pack built at `generatedAt` already shows every event acked before it.
    public func prune(packGeneratedAt generatedAt: Double) {
        let before = state.ackedEvents.count
        // Copy first: reading `state` inside its own mutation is an exclusivity violation.
        let ackedAt = state.acked
        state.ackedEvents.removeAll { (ackedAt[$0.id] ?? 0) <= generatedAt }
        let keep = Set(state.ackedEvents.map(\.id))
        state.acked = state.acked.filter { keep.contains($0.key) }
        if state.ackedEvents.count != before { save() }
    }

    /// What to draw on top of the pack.
    public var overlay: [WatchEvent] { state.ackedEvents + state.pending }

    private func save() {
        guard let url else { return }
        do {
            let data = try JSONEncoder().encode(state)
            try data.write(to: url, options: [.atomic])
        } catch {
            // Nothing better to do on a watch than keep going with the
            // in-memory copy; it is still resent until acked.
            NSLog("WatchCore: could not save pending sets: \(error)")
        }
    }
}
