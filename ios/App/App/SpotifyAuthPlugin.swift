import AuthenticationServices
import Capacitor
import UIKit

/// Shows Spotify's login page in the system sign-in sheet and hands the
/// callback URL back to JS (`src/native/spotifyAuth.ts`), which does the rest.
/// The sheet catches the callback scheme itself, so it isn't in Info.plist.
@objc(SpotifyAuthPlugin)
public class SpotifyAuthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SpotifyAuthPlugin"
    public let jsName = "SpotifyAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise)
    ]

    /// Both must outlive the call: the session keeps only a weak anchor.
    private var session: ASWebAuthenticationSession?
    private var anchor: SpotifyAuthAnchor?

    @objc func authorize(_ call: CAPPluginCall) {
        guard let url = call.getString("url").flatMap(URL.init(string:)),
              let scheme = call.getString("callbackScheme") else {
            call.reject("url and callbackScheme are required")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let self, let window = self.bridge?.viewController?.view.window else {
                call.reject("No window to present from")
                return
            }
            self.session?.cancel()
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { callback, error in
                if let callback {
                    call.resolve(["url": callback.absoluteString])
                } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                    call.reject("Cancelled", "CANCELLED")
                } else {
                    call.reject(error?.localizedDescription ?? "Sign-in failed")
                }
            }
            let anchor = SpotifyAuthAnchor(window: window)
            session.presentationContextProvider = anchor
            self.session = session
            self.anchor = anchor
            if !session.start() {
                call.reject("Could not start sign-in")
            }
        }
    }
}

private final class SpotifyAuthAnchor: NSObject, ASWebAuthenticationPresentationContextProviding {
    private let window: UIWindow

    init(window: UIWindow) {
        self.window = window
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        window
    }
}
