import ActivityKit
import Foundation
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
    }

    // MARK: From the web layer

    /// Returns whether the web layer was up to date, with what it has to adopt if not.
    func sync(rev: Int, plan: ActivityPlan?, rest: ActivityRest?, sound: Bool) async
        -> (accepted: Bool, rev: Int, rest: ActivityRest?) {
        let inbox = Set(WatchSync.shared.readInbox().compactMap { $0["id"] })
        guard model.accept(rev: rev, plan: plan, rest: rest, sound: sound, inbox: inbox) else {
            return (false, model.rev, model.rest)
        }
        await show()
        return (true, model.rev, model.rest)
    }

    // MARK: From the buttons

    private func perform(_ action: WorkoutActivityAction) async {
        let before = model.rev
        switch action {
        case .logSet(let key):
            // Inbox first: once the activity moves on, the set must be on disk.
            var next = model
            if let event = next.logSet(key: key, eventId: UUID().uuidString, now: now) {
                guard WatchSync.shared.receiveLocal(event) else { return }
                model = next
            }
        case .adjustReps(let key, let delta):
            model.adjustReps(key: key, by: delta)
        case .addRest(let seconds):
            _ = model.addRest(seconds, now: now)
        case .skipRest:
            model.skipRest()
        }
        if model.rev != before {
            await scheduleRestEnd()
            NotificationCenter.default.post(name: .workoutActivityRestChanged, object: nil)
        }
        await show()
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
        // Past the end of the rest iOS redraws the activity by itself as "go".
        let content = ActivityContent(state: state, staleDate: state.restEndsAt)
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
