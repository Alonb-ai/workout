import Foundation
import Security

/// The Spotify player for the Dynamic Island's buttons, which work while the
/// web view (`src/features/spotify/`) is asleep. Same Web API, own copy of the
/// login. Rules shared with the web layer:
///
/// - A refresh token may work only once. When this side refreshes, the web
///   layer takes the new login over (`newerLogin`) before it refreshes itself.
/// - Disconnecting or wiping data arrives as `setLogin(nil)` and deletes ours.
/// - The request quota is shared by all users of the app: nothing here polls,
///   and a 429 silences it until Retry-After.
actor SpotifyRemote {
    static let shared = SpotifyRemote()

    struct Login: Codable, Equatable {
        var accessToken: String
        var refreshToken: String
        /// Epoch ms.
        var expiresAt: Double
        var clientId: String
        /// The refresh token this login was made from, until the web layer has it.
        var refreshedFrom: String?
    }

    typealias Music = WorkoutActivityState.Music

    private enum Failure: Error {
        case say(String)
    }

    private static let keychain: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.alonb.irontrack.spotify",
        kSecAttrAccount as String: "login"
    ]

    private var login: Login?
    private var silentUntil = Date.distantPast

    private init() {
        var query = Self.keychain
        query[kSecReturnData as String] = true
        var out: CFTypeRef?
        if SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data {
            login = try? JSONDecoder().decode(Login.self, from: data)
        }
    }

    private func save(_ new: Login?) {
        guard new != login else { return }
        login = new
        SecItemDelete(Self.keychain as CFDictionary)
        guard let new, let data = try? JSONEncoder().encode(new) else { return }
        var item = Self.keychain
        item[kSecValueData as String] = data
        // Readable on the lock screen, never leaves this device.
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(item as CFDictionary, nil)
        if status != errSecSuccess { NSLog("SpotifyRemote: login not saved (\(status))") }
    }

    // MARK: The login, shared with the web layer

    /// Returns whether an account is connected.
    @discardableResult
    func setLogin(_ new: Login?) -> Bool {
        // Ours came out of the one the web layer still holds: keep it until it is taken over.
        if let new, let mine = login, mine.refreshedFrom == new.refreshToken, mine.expiresAt > new.expiresAt { return true }
        save(new)
        return new != nil
    }

    func newerLogin(than refreshToken: String) -> Login? {
        guard let login, login.refreshedFrom == refreshToken else { return nil }
        return login
    }

    private func token(rejected: String? = nil) async throws -> String {
        guard let old = login else { throw Failure.say("Spotify מנותק") }
        if old.accessToken != rejected, old.expiresAt - 60_000 > Date().timeIntervalSince1970 * 1000 { return old.accessToken }
        var form = URLComponents()
        form.queryItems = [
            URLQueryItem(name: "grant_type", value: "refresh_token"),
            URLQueryItem(name: "refresh_token", value: old.refreshToken),
            URLQueryItem(name: "client_id", value: old.clientId)
        ]
        var request = URLRequest(url: URL(string: "https://accounts.spotify.com/api/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        // "+" is legal in a query but means a space in a form.
        request.httpBody = form.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B").data(using: .utf8)
        let (status, json) = try await send(request)
        // Disconnected or replaced while we were waiting.
        guard login?.refreshToken == old.refreshToken else { return try await token() }
        if status == 400, json?["error"] as? String == "invalid_grant" {
            save(nil)
            throw Failure.say("החיבור ל-Spotify פג. התחברו מחדש בהגדרות")
        }
        guard status == 200, let access = json?["access_token"] as? String, let seconds = json?["expires_in"] as? Double else {
            throw Failure.say("Spotify לא זמין כרגע")
        }
        var new = old
        new.accessToken = access
        new.expiresAt = (Date().timeIntervalSince1970 + seconds) * 1000
        if let refresh = json?["refresh_token"] as? String { new.refreshToken = refresh }
        // Refreshed twice before the web layer woke up: it still holds the first one.
        new.refreshedFrom = old.refreshedFrom ?? old.refreshToken
        save(new)
        return access
    }

    // MARK: The player

    /// Runs the command and returns what is playing after it. `was` = the song shown until now.
    func run(_ command: MusicCommand, was: Music? = nil) async -> Music {
        do {
            switch command {
            case .refresh:
                return try await player()
            case .toggle:
                var now = try await player()
                try await call("PUT", now.playing ? "/pause" : "/play")
                now.playing.toggle()
                // Paused, the song no longer ends when it was going to.
                if !now.playing { now.endsAt = nil } else { now = (try? await settled()) ?? now }
                return now
            case .next, .previous:
                try await call("POST", command == .next ? "/next" : "/previous")
                return try await settled(after: was)
            }
        } catch Failure.say(let problem) {
            return Music(title: "", artist: "", playing: false, endsAt: nil, problem: problem)
        } catch {
            return Music(title: "", artist: "", playing: false, endsAt: nil, problem: "אין חיבור ל-Spotify")
        }
    }

    /// Spotify answers a command before the player reports its effect. While the
    /// song is still the old one, looks twice more; "previous" may restart it.
    private func settled(after was: Music? = nil) async throws -> Music {
        try await Task.sleep(nanoseconds: 700_000_000)
        var now = try await player()
        for seconds: UInt64 in [1, 2] where now.title == was?.title && now.artist == was?.artist {
            try await Task.sleep(nanoseconds: seconds * 1_000_000_000)
            now = (try? await player()) ?? now
        }
        return now
    }

    private func player() async throws -> Music {
        let json = try await call("GET", "?additional_types=track,episode")
        guard let item = json?["item"] as? [String: Any], let title = item["name"] as? String else {
            throw Failure.say("לא מתנגן כלום. פתחו את Spotify")
        }
        let artists = (item["artists"] as? [[String: Any]] ?? []).compactMap { $0["name"] as? String }
        let show = (item["show"] as? [String: Any])?["name"] as? String
        let playing = json?["is_playing"] as? Bool ?? false
        var endsAt: Date?
        if playing, let length = item["duration_ms"] as? Double, let at = json?["progress_ms"] as? Double {
            endsAt = Date().addingTimeInterval(max(0, length - at) / 1000)
        }
        // The activity's state is limited to 4 KB; a title has no limit.
        return Music(title: String(title.prefix(80)), artist: String((show ?? artists.joined(separator: ", ")).prefix(80)),
                     playing: playing, endsAt: endsAt, problem: nil)
    }

    @discardableResult
    private func call(_ method: String, _ path: String) async throws -> [String: Any]? {
        guard Date() >= silentUntil else { throw Failure.say("יותר מדי בקשות ל-Spotify. נסו מאוחר יותר") }
        func attempt(_ token: String) async throws -> (Int, [String: Any]?) {
            var request = URLRequest(url: URL(string: "https://api.spotify.com/v1/me/player\(path)")!)
            request.httpMethod = method
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            if method != "GET" { request.setValue("0", forHTTPHeaderField: "Content-Length") }
            return try await send(request)
        }
        let first = try await token()
        var (status, json) = try await attempt(first)
        if status == 401 { (status, json) = try await attempt(try await token(rejected: first)) }
        switch status {
        case 200..<300: return json
        case 404: throw Failure.say("אין נגן פעיל. פתחו את Spotify")
        case 429: throw Failure.say("יותר מדי בקשות ל-Spotify. נסו מאוחר יותר")
        case 403:
            let reason = (json?["error"] as? [String: Any])?["reason"] as? String
            throw Failure.say(reason == "PREMIUM_REQUIRED" ? "השליטה דורשת Spotify Premium" : "Spotify לא מאפשר את זה כרגע")
        default: throw Failure.say("Spotify לא זמין כרגע")
        }
    }

    private func send(_ request: URLRequest) async throws -> (Int, [String: Any]?) {
        var request = request
        // iOS gives a button press about 30 seconds in the background.
        request.timeoutInterval = 8
        let (data, response) = try await URLSession.shared.data(for: request)
        let http = response as? HTTPURLResponse
        if http?.statusCode == 429 {
            let wait = http?.value(forHTTPHeaderField: "Retry-After").flatMap(Double.init) ?? 30
            silentUntil = Date().addingTimeInterval(wait)
        }
        return (http?.statusCode ?? 0, try? JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
