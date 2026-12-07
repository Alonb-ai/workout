import Foundation
import Capacitor

/// JS side: `src/native/watchBridge.ts` / `src/native/watch.ts`.
/// The link itself lives in `WatchSync`, which runs from app launch; this
/// plugin only lets the web layer feed it packs and drain its inbox.
@objc(WatchBridgePlugin)
public class WatchBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WatchBridgePlugin"
    public let jsName = "WatchBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "updatePack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readInbox", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise)
    ]

    private var observer: NSObjectProtocol?

    override public func load() {
        observer = NotificationCenter.default.addObserver(
            forName: .watchInboxChanged, object: nil, queue: .main
        ) { [weak self] _ in
            self?.notifyListeners("inbox", data: [:])
        }
    }

    deinit {
        if let observer { NotificationCenter.default.removeObserver(observer) }
    }

    @objc func updatePack(_ call: CAPPluginCall) {
        guard let pack = call.getString("pack") else {
            call.reject("pack is required")
            return
        }
        call.resolve(["sent": WatchSync.shared.updatePack(pack)])
    }

    @objc func readInbox(_ call: CAPPluginCall) {
        call.resolve(["entries": WatchSync.shared.readInbox()])
    }

    @objc func ack(_ call: CAPPluginCall) {
        let ids = (call.getArray("ids") ?? []).compactMap { $0 as? String }
        WatchSync.shared.ack(ids)
        call.resolve()
    }

    @objc func status(_ call: CAPPluginCall) {
        call.resolve(WatchSync.shared.status())
    }
}
