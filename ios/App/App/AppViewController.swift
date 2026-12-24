import UIKit
import Capacitor

/// The app's web view controller. Exists only to register plugins that live in
/// the app target itself rather than in an npm package.
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(RestTimerPlugin())
        bridge?.registerPluginInstance(SummaryStorePlugin())
        bridge?.registerPluginInstance(WatchBridgePlugin())
        bridge?.registerPluginInstance(NutritionEstimatorPlugin())
        bridge?.registerPluginInstance(SpotifyAuthPlugin())
    }
}
