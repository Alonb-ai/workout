import Foundation
#if canImport(WatchConnectivity)
import WatchConnectivity
#endif

extension Notification.Name {
    /// New events landed in the watch inbox.
    static let watchInboxChanged = Notification.Name("IronTrackWatchInboxChanged")
}

/// Phone side of the Apple Watch link. Started from `AppDelegate` at launch —
/// before the web view exists — so a set the watch delivers while the app is
/// only woken in the background is still caught and written to disk.
///
/// Inbox: every event from the watch, keyed by id (so a set sent twice, by
/// message and by queued transfer, is stored once), persisted to a file the
/// moment it arrives. Entries leave the inbox only when JS has written them to
/// IndexedDB and calls `ack`; the ack is then forwarded to the watch, which
/// only then forgets the set. Nothing is dropped on the way.
///
/// Pack: the latest workout pack from JS, cached on disk and resent whenever
/// the watch app appears or asks for it, so a watch that was off or freshly
/// installed catches up without the phone app being opened again.
final class WatchSync: NSObject {
    static let shared = WatchSync()

    private struct InboxEntry: Codable {
        let id: String
        let json: String
        let receivedAt: Double
    }

    private struct InboxFile: Codable {
        var entries: [InboxEntry]
        /// Ids acked recently. The watch's queued transfer can deliver a set
        /// again after it was acked; it is then re-acked, not re-applied.
        var acked: [String]
    }
    private static let ackedMemory = 500

    private let queue = DispatchQueue(label: "irontrack.watchsync")
    private var inbox: [InboxEntry] = []
    private var recentlyAcked: [String] = []
    private var lastPack: String?
    private var lastPackSentAt: Double = 0
    private var activated = false

    private static func fileURL(_ name: String) -> URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent(name)
    }
    private let inboxURL = WatchSync.fileURL("watch-inbox.json")
    private let packURL = WatchSync.fileURL("watch-pack.json")

    private override init() {
        super.init()
        if let data = try? Data(contentsOf: inboxURL),
           let saved = try? JSONDecoder().decode(InboxFile.self, from: data) {
            inbox = saved.entries
            recentlyAcked = saved.acked
        }
        lastPack = try? String(contentsOf: packURL, encoding: .utf8)
    }

    func activate() {
        #if canImport(WatchConnectivity)
        guard WCSession.isSupported() else { return }
        queue.sync {
            guard !activated else { return }
            activated = true
        }
        WCSession.default.delegate = self
        WCSession.default.activate()
        #endif
    }

    var isSupported: Bool {
        #if canImport(WatchConnectivity)
        return WCSession.isSupported()
        #else
        return false
        #endif
    }

    // MARK: Inbox (JS reads, then acks)

    func readInbox() -> [[String: String]] {
        queue.sync { inbox.map { ["id": $0.id, "json": $0.json] } }
    }

    var pendingCount: Int { queue.sync { inbox.count } }

    func ack(_ ids: [String]) {
        guard !ids.isEmpty else { return }
        let set = Set(ids)
        queue.sync {
            inbox.removeAll { set.contains($0.id) }
            recentlyAcked.append(contentsOf: ids.filter { !recentlyAcked.contains($0) })
            if recentlyAcked.count > WatchSync.ackedMemory {
                recentlyAcked.removeFirst(recentlyAcked.count - WatchSync.ackedMemory)
            }
            saveInbox()
        }
        forwardAcks(ids)
    }

    private func forwardAcks(_ ids: [String]) {
        #if canImport(WatchConnectivity)
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
        // Queued transfer: survives the watch being out of range, delivered in order.
        session.transferUserInfo(["acks": ids])
        if session.isReachable {
            session.sendMessage(["acks": ids], replyHandler: nil, errorHandler: nil)
        }
        #endif
    }

    /// Stores events from a watch payload. Returns the ids now held (new or
    /// already there), so the watch can be told they arrived.
    @discardableResult
    private func receive(_ payload: [String: Any]) -> [String] {
        guard let raw = payload["events"] as? [String], !raw.isEmpty else { return [] }
        var held: [String] = []
        var reAck: [String] = []
        var added = false
        queue.sync {
            for json in raw {
                guard let data = json.data(using: .utf8),
                      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let id = obj["id"] as? String, !id.isEmpty else {
                    NSLog("WatchSync: ignoring an event without an id: \(json.prefix(200))")
                    continue
                }
                held.append(id)
                if recentlyAcked.contains(id) {
                    reAck.append(id)
                } else if !inbox.contains(where: { $0.id == id }) {
                    inbox.append(InboxEntry(id: id, json: json, receivedAt: Date().timeIntervalSince1970 * 1000))
                    added = true
                }
            }
            if added { saveInbox() }
        }
        if !reAck.isEmpty { forwardAcks(reAck) }
        if added {
            DispatchQueue.main.async {
                NotificationCenter.default.post(name: .watchInboxChanged, object: nil)
            }
        }
        return held
    }

    /// A set ticked on the phone's own Live Activity: same inbox, same path into
    /// the draft. False only if it could not be encoded.
    func receiveLocal(_ event: LoggedSetEvent) -> Bool {
        guard let data = try? JSONEncoder().encode(event), let json = String(data: data, encoding: .utf8) else {
            NSLog("WatchSync: could not encode a Live Activity set")
            return false
        }
        return !receive(["events": [json]]).isEmpty
    }

    private func saveInbox() {
        do {
            let data = try JSONEncoder().encode(InboxFile(entries: inbox, acked: recentlyAcked))
            try data.write(to: inboxURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        } catch {
            NSLog("WatchSync: could not save the inbox: \(error)")
        }
    }

    // MARK: Pack (JS → watch)

    /// Returns true when the pack was handed to WatchConnectivity.
    func updatePack(_ json: String) -> Bool {
        queue.sync {
            lastPack = json
            try? json.write(to: packURL, atomically: true, encoding: .utf8)
        }
        return sendPack()
    }

    @discardableResult
    private func sendPack() -> Bool {
        #if canImport(WatchConnectivity)
        guard WCSession.isSupported() else { return false }
        let session = WCSession.default
        guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled,
              let pack = queue.sync(execute: { lastPack }) else { return false }
        do {
            try session.updateApplicationContext(["pack": pack])
        } catch {
            NSLog("WatchSync: updateApplicationContext failed: \(error)")
            return false
        }
        if session.isReachable {
            session.sendMessage(["pack": pack], replyHandler: nil, errorHandler: nil)
        }
        queue.sync { lastPackSentAt = Date().timeIntervalSince1970 * 1000 }
        return true
        #else
        return false
        #endif
    }

    func status() -> [String: Any] {
        var out: [String: Any] = [
            "supported": isSupported,
            "paired": false,
            "installed": false,
            "reachable": false,
            "lastPackSentAt": queue.sync { lastPackSentAt },
            "pending": pendingCount
        ]
        #if canImport(WatchConnectivity)
        if WCSession.isSupported(), WCSession.default.activationState == .activated {
            let s = WCSession.default
            out["paired"] = s.isPaired
            out["installed"] = s.isWatchAppInstalled
            out["reachable"] = s.isReachable
        }
        #endif
        return out
    }
}

#if canImport(WatchConnectivity)
extension WatchSync: WCSessionDelegate {
    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState,
                 error: Error?) {
        if let error { NSLog("WatchSync: activation failed: \(error)") }
        if activationState == .activated { sendPack() }
    }

    func sessionDidBecomeInactive(_ session: WCSession) {}

    func sessionDidDeactivate(_ session: WCSession) {
        // Switching to another watch: reactivate for the new one.
        WCSession.default.activate()
    }

    func sessionWatchStateDidChange(_ session: WCSession) {
        // The watch app was just installed (or the watch re-paired).
        if session.isWatchAppInstalled { sendPack() }
    }

    func sessionReachabilityDidChange(_ session: WCSession) {
        if session.isReachable { sendPack() }
    }

    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        receive(userInfo)
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        handleMessage(message, reply: nil)
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any],
                 replyHandler: @escaping ([String: Any]) -> Void) {
        handleMessage(message, reply: replyHandler)
    }

    private func handleMessage(_ message: [String: Any], reply: (([String: Any]) -> Void)?) {
        var response: [String: Any] = [:]
        let held = receive(message)
        if !held.isEmpty { response["received"] = held }
        // The watch asks for the pack when it has none (fresh install) or wakes up.
        if message["request"] as? String == "pack", let pack = queue.sync(execute: { lastPack }) {
            response["pack"] = pack
        }
        reply?(response)
    }
}
#endif
