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
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "newerSpotifyLogin", returnType: CAPPluginReturnPromise)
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
        let view = IslandView(rawValue: call.getString("islandView") ?? "") ?? .workout
        var spotify: SpotifyRemote.Login?
        if let s = call.getObject("spotify"), let access = s["accessToken"] as? String,
           let refresh = s["refreshToken"] as? String, let clientId = s["clientId"] as? String,
           let expiresAt = (s["expiresAt"] as? NSNumber)?.doubleValue {
            spotify = .init(accessToken: access, refreshToken: refresh, expiresAt: expiresAt, clientId: clientId)
        }

        #if DEBUG
        // The web layer has no workout, so its sync would end the sample one.
        if ActivityDemo.requested {
            call.resolve(["accepted": true, "rev": rev])
            return
        }
        #endif

        Task { @MainActor in
            let result = await WorkoutActivityStore.shared.sync(
                rev: rev, plan: plan, rest: rest, sound: sound, view: view, spotify: spotify)
            var out: [String: Any] = ["accepted": result.accepted, "rev": result.rev]
            if let rest = result.rest {
                out["rest"] = ["startedAt": rest.startedAt, "endsAt": rest.endsAt, "label": rest.label]
            }
            call.resolve(out)
        }
    }

    @objc func newerSpotifyLogin(_ call: CAPPluginCall) {
        guard let refreshToken = call.getString("refreshToken") else {
            call.reject("refreshToken is required")
            return
        }
        Task {
            guard let login = await SpotifyRemote.shared.newerLogin(than: refreshToken) else {
                call.resolve(["login": NSNull()])
                return
            }
            call.resolve(["login": [
                "accessToken": login.accessToken, "refreshToken": login.refreshToken, "expiresAt": login.expiresAt
            ]])
        }
    }
}
