import Foundation
import WatchConnectivity
import WatchCore

/// The watch's whole state: the last pack from the phone, plus every set
/// logged here that the phone has not caught up with yet.
///
/// Sending: each tap is saved to disk first (`PendingStore`), then sent twice —
/// as a message when the phone is in range (fast, and it wakes the phone app),
/// and as a queued `transferUserInfo` (guaranteed, delivered whenever the phone
/// app next runs). The phone stores each event id once, so the double send
/// costs nothing. A set leaves the pending list only when an ack names it.
@MainActor
final class WatchModel: NSObject, ObservableObject {
    @Published private(set) var pack: WatchPack?
    @Published private(set) var overlay: [WatchEvent] = []
    @Published private(set) var pendingCount = 0
    @Published private(set) var phoneReachable = false

    private let store: PendingStore
    private let packURL: URL = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("watch-pack.json")
    }()

    override init() {
        if Demo.isOn {
            // Sample plan, sets kept in memory only, phone link off: see DemoPack.swift.
            store = PendingStore(url: nil)
            super.init()
            pack = Demo.pack()
            refreshOverlay()
            return
        }
        store = PendingStore(url: PendingStore.defaultURL())
        super.init()
        if let json = try? String(contentsOf: packURL, encoding: .utf8), let saved = WatchPack.decode(json) {
            pack = saved
            store.prune(packGeneratedAt: saved.generatedAt)
        }
        refreshOverlay()
        if WCSession.isSupported() {
            WCSession.default.delegate = self
            WCSession.default.activate()
        }
    }

    // MARK: Reading

    /// Workouts as they should look right now: the phone's pack with this
    /// watch's not-yet-confirmed sets on top.
    var workouts: [WatchWorkout] {
        (pack?.workouts ?? []).map { Overlay.apply(overlay, to: $0) }
    }

    func workout(_ id: String) -> WatchWorkout? {
        workouts.first { $0.id == id }
    }

    var suggestedWorkoutId: String? { pack?.suggestedWorkoutId }

    // MARK: Logging

    /// Records "set `setIndex` is done / not done with these numbers".
    func log(workout: WatchWorkout, exercise: WatchExercise, setIndex: Int, weight: Double, reps: Int, done: Bool) {
        let event = WatchEvent(at: epochMs(), workoutId: workout.id, exerciseId: exercise.id,
                               exerciseName: exercise.name, setIndex: setIndex, done: done,
                               weight: weight, reps: reps)
        store.add(event)
        refreshOverlay()
        send([event])
    }

    private func refreshOverlay() {
        overlay = store.overlay
        pendingCount = store.state.pending.count
    }

    // MARK: Phone link

    private func send(_ events: [WatchEvent], queued: Bool = true) {
        guard !events.isEmpty, !Demo.isOn, WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated else { return }
        let payload: [String: Any] = ["events": events.map { $0.json() }]
        if session.isReachable {
            session.sendMessage(payload, replyHandler: nil, errorHandler: nil)
        }
        if queued {
            session.transferUserInfo(payload)
        }
    }

    /// After launch or reconnect: anything still pending goes out again. A
    /// queued transfer that is still outstanding is not queued twice.
    private func resendPending() {
        let pending = store.state.pending
        guard !pending.isEmpty, WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated else { return }
        var queuedIds = Set<String>()
        for transfer in session.outstandingUserInfoTransfers {
            for json in transfer.userInfo["events"] as? [String] ?? [] {
                if let data = json.data(using: .utf8),
                   let ev = try? JSONDecoder().decode(WatchEvent.self, from: data) {
                    queuedIds.insert(ev.id)
                }
            }
        }
        let notQueued = pending.filter { !queuedIds.contains($0.id) }
        if !notQueued.isEmpty {
            session.transferUserInfo(["events": notQueued.map { $0.json() }])
        }
        if session.isReachable {
            session.sendMessage(["events": pending.map { $0.json() }], replyHandler: nil, errorHandler: nil)
        }
    }

    /// Asks the phone for its latest pack (fresh install, or "try again").
    func requestPack() {
        guard !Demo.isOn, WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated, session.isReachable else { return }
        session.sendMessage(["request": "pack"], replyHandler: { reply in
            Task { @MainActor in self.handle(reply) }
        }, errorHandler: nil)
    }

    fileprivate func handle(_ payload: [String: Any]) {
        if let ids = payload["acks"] as? [String], !ids.isEmpty {
            store.ack(ids)
        }
        if let json = payload["pack"] as? String, let incoming = WatchPack.decode(json) {
            if incoming.generatedAt >= (pack?.generatedAt ?? 0) {
                pack = incoming
                try? json.write(to: packURL, atomically: true, encoding: .utf8)
                store.prune(packGeneratedAt: incoming.generatedAt)
            }
        }
        refreshOverlay()
    }

    fileprivate func linkChanged() {
        let session = WCSession.default
        phoneReachable = session.activationState == .activated && session.isReachable
        if phoneReachable {
            resendPending()
            if pack == nil { requestPack() }
        }
    }

    fileprivate func activated() {
        let session = WCSession.default
        handle(session.receivedApplicationContext)
        resendPending()
        linkChanged()
    }
}

extension WatchModel: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState,
                             error: Error?) {
        Task { @MainActor in self.activated() }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in self.linkChanged() }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        let payload = applicationContext
        Task { @MainActor in self.handle(payload) }
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        let payload = userInfo
        Task { @MainActor in self.handle(payload) }
    }

    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        let payload = message
        Task { @MainActor in self.handle(payload) }
    }
}
