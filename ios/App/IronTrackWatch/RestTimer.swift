import Foundation
import UserNotifications
import WatchKit

/// Rest countdown on the wrist. While the app is on screen the end is a strong
/// haptic; if the watch has gone back to the clock, a local notification taps
/// the wrist instead (watchOS keeps those even with the app suspended).
@MainActor
final class RestTimer: NSObject, ObservableObject, UNUserNotificationCenterDelegate {
    @Published private(set) var endsAt: Date?
    @Published private(set) var startedAt: Date?
    @Published private(set) var label = ""
    @Published private(set) var finished = false

    private var timer: Timer?
    private var askedPermission = false
    private static let notificationId = "irontrack.rest"

    override init() {
        super.init()
        UNUserNotificationCenter.current().delegate = self
    }

    var isActive: Bool { endsAt != nil }

    func start(seconds: Int, label: String) {
        guard seconds > 0 else { return }
        let now = Date()
        startedAt = now
        endsAt = now.addingTimeInterval(TimeInterval(seconds))
        self.label = label
        finished = false
        schedule()
    }

    func add(_ seconds: Int) {
        guard let end = endsAt else { return }
        let base = finished ? Date() : end
        endsAt = max(Date().addingTimeInterval(1), base.addingTimeInterval(TimeInterval(seconds)))
        finished = false
        schedule()
    }

    func stop() {
        timer?.invalidate()
        timer = nil
        endsAt = nil
        startedAt = nil
        finished = false
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [Self.notificationId])
    }

    private func schedule() {
        timer?.invalidate()
        guard let end = endsAt else { return }
        let interval = max(0.1, end.timeIntervalSinceNow)
        timer = Timer.scheduledTimer(withTimeInterval: interval, repeats: false) { [weak self] _ in
            Task { @MainActor in self?.ring() }
        }
        scheduleNotification(in: interval)
    }

    private func ring() {
        finished = true
        WKInterfaceDevice.current().play(.notification)
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [Self.notificationId])
    }

    private func scheduleNotification(in interval: TimeInterval) {
        // The demo (simulator, UI tests) must not raise the permission alert over the screen.
        guard !Demo.isOn else { return }
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [Self.notificationId])
        let add = {
            let content = UNMutableNotificationContent()
            content.title = "המנוחה נגמרה"
            content.body = self.label.isEmpty ? "הזמן לסט הבא" : "\(self.label) · הזמן לסט הבא"
            content.sound = .default
            content.interruptionLevel = .timeSensitive
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, interval), repeats: false)
            center.add(UNNotificationRequest(identifier: Self.notificationId, content: content, trigger: trigger))
        }
        if askedPermission {
            add()
            return
        }
        askedPermission = true
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            if granted { Task { @MainActor in add() } }
        }
    }

    // On screen the haptic from `ring()` is the alert; a banner on top would double it.
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([])
    }
}
