import Foundation
import Capacitor

/// JS side: `src/native/liveActivity.ts` / `src/native/restTimer.ts`.
/// The state and the Live Activity live in `WorkoutActivityStore`; this plugin
/// only feeds it and says when a button on the activity changed the rest.
@objc(RestTimerPlugin)
public class RestTimerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RestTimerPlugin"
    public let jsName = "RestTimer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise)
    ]

    private var observer: NSObjectProtocol?

    override public func load() {
        observer = NotificationCenter.default.addObserver(
            forName: .workoutActivityRestChanged, object: nil, queue: .main
        ) { [weak self] _ in
            self?.notifyListeners("restChanged", data: [:])
        }
    }

    deinit {
        if let observer { NotificationCenter.default.removeObserver(observer) }
    }

    @objc func sync(_ call: CAPPluginCall) {
        guard let rev = call.getInt("rev") else {
            call.reject("rev is required")
            return
        }
        var plan: ActivityPlan?
        if let json = call.getString("plan") {
            do {
                plan = try JSONDecoder().decode(ActivityPlan.self, from: Data(json.utf8))
            } catch {
                call.reject("bad plan: \(error)")
                return
            }
        }
        var rest: ActivityRest?
        if let r = call.getObject("rest"), let startedAt = (r["startedAt"] as? NSNumber)?.doubleValue,
           let endsAt = (r["endsAt"] as? NSNumber)?.doubleValue {
            rest = ActivityRest(startedAt: startedAt, endsAt: endsAt, label: r["label"] as? String ?? "")
        }
        let sound = call.getBool("sound") ?? true

        Task { @MainActor in
            let result = await WorkoutActivityStore.shared.sync(rev: rev, plan: plan, rest: rest, sound: sound)
            var out: [String: Any] = ["accepted": result.accepted, "rev": result.rev]
            if let rest = result.rest {
                out["rest"] = ["startedAt": rest.startedAt, "endsAt": rest.endsAt, "label": rest.label]
            }
            call.resolve(out)
        }
    }
}
