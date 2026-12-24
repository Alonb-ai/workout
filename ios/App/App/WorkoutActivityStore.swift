import ActivityKit
import Foundation
import UIKit
import UserNotifications

extension Notification.Name {
    /// A Live Activity button changed the rest.
    static let workoutActivityRestChanged = Notification.Name("IronTrackActivityRestChanged")
}

/// Owns the workout Live Activity in the app process. The web layer feeds it
/// through `RestTimerPlugin`; the activity's buttons come in through
/// `perform`, possibly with the web view suspended or not there at all. State
/// is on disk, so a button works after iOS has killed the app.
@MainActor
final class WorkoutActivityStore {
    static let shared = WorkoutActivityStore()

    private static let defaultsKey = "workoutActivity.model"
    /// `REST_NOTIFICATION_ID` in `src/native/restTimer.ts`.
    private static let notificationId = "3000"

    private var model: ActivityModel {
        didSet {
            guard model != oldValue else { return }
            do {
                UserDefaults.standard.set(try JSONEncoder().encode(model), forKey: Self.defaultsKey)
            } catch {
                NSLog("WorkoutActivity: could not save state: \(error)")
            }
        }
    }

    private init() {
        model = UserDefaults.standard.data(forKey: Self.defaultsKey)
            .flatMap { try? JSONDecoder().decode(ActivityModel.self, from: $0) } ?? ActivityModel()
    }

    private var now: Double { Date().timeIntervalSince1970 * 1000 }

    /// Must run at every launch: iOS may launch the app only to run a button.
    func installHandler() {
        WorkoutActivityAction.handler = { [weak self] action in await self?.perform(action) }
        // The island is about to appear: the last moment to see what is playing.
        NotificationCenter.default.addObserver(
            forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
        ) { [weak self] _ in
            Task { @MainActor in await self?.refreshMusicInBackground() }
        }
    }

    /// A song title is on the island, so it has to be kept true.
    private var hasPlayer: Bool { model.showsMusic || model.view == .both }

    private func refreshMusicInBackground() async {
        guard hasPlayer, model.music != nil, model.state(now: now) != nil else { return }
        let task = UIApplication.shared.beginBackgroundTask()
        model.music = await SpotifyRemote.shared.run(.refresh)
        await show()
        UIApplication.shared.endBackgroundTask(task)
    }

    // MARK: From the web layer

    /// Returns whether the web layer was up to date, with what it has to adopt if not.
    func sync(rev: Int, plan: ActivityPlan?, rest: ActivityRest?, sound: Bool, view: IslandView = .workout,
              spotify: SpotifyRemote.Login? = nil) async -> (accepted: Bool, rev: Int, rest: ActivityRest?) {
        // Before anything can refuse the sync: a removed login must go now.
        if await SpotifyRemote.shared.setLogin(spotify) {
            if model.music == nil { model.music = .init(title: "", artist: "", playing: false) }
        } else {
            model.music = nil
        }
        let inbox = Set(WatchSync.shared.readInbox().compactMap { $0["id"] })
        guard model.accept(rev: rev, plan: plan, rest: rest, sound: sound, view: view, inbox: inbox) else {
            return (false, model.rev, model.rest)
        }
        await show()
        return (true, model.rev, model.rest)
    }

    // MARK: From the buttons

    private func perform(_ action: WorkoutActivityAction) async {
        let before = model.rev
        var refreshMusic = false
        switch model.meaning(of: action, now: now) {
        case .logSet(let key):
            let now = self.now
            guard commit({ $0.logSet(key: key, eventId: UUID().uuidString, now: now) }) else { return }
            refreshMusic = hasPlayer
        case .undo:
            let now = self.now
            guard commit({ $0.undo(eventId: UUID().uuidString, now: now) }) else { return }
        case .rate(let key, let rpe):
            guard rpe > 0 else {
                _ = model.rate(key: key, rpe: nil, eventId: "")
                break
            }
            guard commit({ $0.rate(key: key, rpe: Double(rpe), eventId: UUID().uuidString) }) else { return }
        case .adjust(let key, let up):
            model.adjust(key: key, up: up)
        case .switchField:
            model.switchField()
        case .addRest(let seconds):
            _ = model.addRest(seconds, now: now)
        case .skipRest:
            model.skipRest()
        case .switchView:
            model.showsMusic.toggle()
            refreshMusic = model.showsMusic
        case .music(let command):
            model.music = await SpotifyRemote.shared.run(command)
        }
        if model.rev != before {
            await scheduleRestEnd()
            NotificationCenter.default.post(name: .workoutActivityRestChanged, object: nil)
        }
        await show()
        if refreshMusic, model.music != nil {
            model.music = await SpotifyRemote.shared.run(.refresh)
            await show()
        }
    }

    /// Inbox first: once the activity moves on, the set must be on disk.
    /// False when there was nothing to do or it could not be written.
    private func commit(_ change: (inout ActivityModel) -> LoggedSetEvent?) -> Bool {
        var next = model
        guard let event = change(&next), WatchSync.shared.receiveLocal(event) else { return false }
        model = next
        return true
    }

    /// Same notification the web layer schedules, for a rest it doesn't know yet.
    private func scheduleRestEnd() async {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [Self.notificationId])
        center.removeDeliveredNotifications(withIdentifiers: [Self.notificationId])
        guard let rest = model.rest, rest.endsAt > now else { return }
        let content = UNMutableNotificationContent()
        content.title = "המנוחה נגמרה"
        content.body = rest.label.isEmpty ? "הזמן לסט הבא" : "\(rest.label) · הזמן לסט הבא"
        content.userInfo = ["cap_extra": ["url": "/workout"]]
        if model.sound { content.sound = UNNotificationSound(named: UNNotificationSoundName("public/rest-end.wav")) }
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, (rest.endsAt - now) / 1000), repeats: false)
        do {
            try await center.add(UNNotificationRequest(identifier: Self.notificationId, content: content, trigger: trigger))
        } catch {
            NSLog("WorkoutActivity: rest-end notification not scheduled: \(error)")
        }
    }

    // MARK: Drawing

    private func show() async {
        guard #available(iOS 16.2, *) else { return }
        let running = Activity<WorkoutActivityAttributes>.activities.filter {
            $0.activityState == .active || $0.activityState == .stale
        }
        guard let state = model.state(now: now) else {
            for activity in running { await activity.end(nil, dismissalPolicy: .immediate) }
            return
        }
        // The one moment iOS redraws the activity by itself: "go" when the rest
        // is over, or, with no rest, a song title that is no longer true.
        let songEnd = state.showsMusic || state.showsBoth ? state.music?.endsAt : nil
        let content = ActivityContent(state: state, staleDate: state.restEndsAt ?? songEnd)
        if let current = running.first {
            await current.update(content)
            for extra in running.dropFirst() { await extra.end(nil, dismissalPolicy: .immediate) }
            model.markShown()
            return
        }
        // Swiped away by the user: leave it alone until a new rest or workout.
        guard model.mayOpen, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        do {
            _ = try Activity.request(attributes: WorkoutActivityAttributes(), content: content, pushType: nil)
            model.markShown()
        } catch {
            NSLog("WorkoutActivity: could not start: \(error)")
        }
    }
}
