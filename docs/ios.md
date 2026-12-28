# iOS app (Capacitor) — build & TestFlight

The iOS app is the same web build wrapped in a native shell (Capacitor 8, Swift
Package Manager — no CocoaPods). Native-only code lives in `src/native/` and is
gated on `isNativeApp()`, so the web/PWA build is unchanged.

## What differs in the native app

| Area | Web / PWA | iOS app |
| --- | --- | --- |
| Supplement + body reminders | 30 s in-app tick (`supplements/scheduler.ts`), only while open | iOS local notifications queued by `native/reminders.ts`, fire while closed |
| Backup export | `<a download>` | Share sheet → "Save to Files" (`native/files.ts`) |
| Service worker | registered | not registered |
| Cloudflare push section | shown | hidden (web push does not exist in WKWebView) |
| Rest timer | in-app bar + beep, foreground only | also the workout on the lock screen / Dynamic Island (Live Activity: next set, countdown, ✓) and a notification with the beep when rest ends (`native/restTimer.ts`) |
| Unsaved workout | dashboard flags a draft untouched for 2 h | also a notification 2 h and 12 h after the last change (`native/workoutReminders.ts`) |

### The workout on the lock screen and in the Dynamic Island (Live Activity)

From the first ticked set until the workout is saved or discarded, a Live
Activity shows the next set (exercise, set number, weight × reps) and the rest
countdown, and marks a set that broke a record. Nothing else: the owner found
more than that crowded (2026-12-28). Buttons (iOS 17+):

- resting: −15, +15, skip, undo the set ticked last from here;
- after the last set of an exercise: only the RPE question, 5–10 or skip. Left
  unanswered, the app asks it when the workout is next on screen (`rpeAsk.ts`);
- ready to lift: −/+ on reps or weight (tap the target to switch; the orange number is the one that changes), and ✓, which
  logs the set and starts its rest without opening the app.

When every set is done it says to save. Tapping it opens that workout
(`irontrack://workout/<id>`). Needs iOS 16.2+; on older iOS only the
notification fires.

With Spotify connected, a button in the expanded island switches it to a player
(song, previous / play-pause / next), and Settings → מוזיקה picks which one it opens
with. The lock screen always shows the workout, and the rest countdown stays in
both. `SpotifyRemote.swift` calls the Web API itself, with a Keychain copy of the
login; when it refreshes the login, `features/spotify/auth.ts` takes that one over
before refreshing. iOS runs nothing of ours when a song changes, so the title is
read when the app goes to the background and after each button, and hidden once
that song must have ended.

- `src/features/workout/activityPlan.ts` lists every set still to do, in order,
  with the rest after each (rules shared with the exercise card: `setFlow.ts`).
- `native/restTimer.ts` sends that and the rest to `RestTimerPlugin.swift` →
  `WorkoutActivityStore.swift`, which keeps them on disk and draws the activity.
- Buttons are `LiveActivityIntent`s: iOS runs them in the app's process, with
  the web view suspended or missing. The rules are the pure `ActivityModel`
  (`ios/App/Shared/WorkoutActivityModel.swift`). A ticked set goes into the
  watch inbox (`WatchSync.receiveLocal`) and from there into the draft.
- `rev` counts native rest changes. A sync that hasn't seen the latest one is
  refused, and the web layer adopts the native rest before trying again.
- Drawn by the **RestTimerWidgetExtension** target (`ios/App/RestTimerWidget/`).
- `ios/ActivityCheck/run.sh` (Mac, also in CI) tests the rules and photographs
  every state in a simulator.

When rest ends with the app in the background, a local notification (id 3000)
rings with `public/rest-end.wav`. While the app is open it is suppressed
(`foreground: false`) because the in-app beep already plays. Supplement and
workout reminders use `public/chime.wav`. iOS plays local notifications
silently unless a sound is named.

Notification ids: 1000–1999 supplements/body, 2000–2099 unsaved workout,
3000 rest timer. Permission is asked on the first rest of a workout if it was
never asked before. Both features have toggles in Settings → אימון.

Reminder queue: rebuilt from scratch whenever supplements, logs from today on,
settings or today's body measurement change, and on every resume. One-shot
notifications (not repeating) so a dose already ticked off never pings; capped
at the 60 earliest because iOS keeps at most 64 pending. Planning logic is the
pure `planReminders()` in `features/supplements/reminderPlan.ts` (unit-tested).

**Storage is separate.** The app runs on `capacitor://localhost`, so its
IndexedDB is not the home-screen PWA's. Data moves only via export (old app) →
import (new app). Deleting the iOS app deletes its data — keep exporting backups.

### Shortcuts: workout summaries (e.g. mail them to an AI assistant)

The app adds two actions to the Shortcuts app: **סיכום האימון האחרון** and
**סיכום שבועי** (Sunday–Saturday). Each returns plain Hebrew text — every
exercise with its sets (net kg × reps), the previous attempt, and notes — and
runs without opening the app. The text is rendered by the web layer
(`src/native/shortcutSummaries.ts`, pure formatting in
`src/utils/summaryText.ts`) and kept in UserDefaults by
`ios/App/App/SummaryShortcuts.swift` whenever a session is saved and whenever
the app is opened.

Weekly email to an assistant (Shortcuts → Automation → **+** → Time of Day,
e.g. Saturday 21:00, **Run Immediately**):

1. Add action **סיכום שבועי** (search "Iron Track").
2. Add **Send Email**: To = the assistant's address, Subject = "סיכום אימונים
   שבועי", Body = the summary. Expand the action and turn **Show Compose
   Sheet** off so it sends silently. Needs an account set up in Apple Mail.

After every workout, the same shortcut with **סיכום האימון האחרון** can be run
by hand, from the share sheet, or by Siri ("סיכום האימון האחרון ב-Iron Track").

If the app hasn't been opened since the week started, the weekly action says
so and returns the last stored week instead of presenting it as this week.

### Apple Watch app

The iOS app carries a watchOS app (target **IronTrackWatch**, SwiftUI, watchOS
10+, `ios/App/IronTrackWatch/`). It installs on the paired watch together with
the iPhone app, from Xcode or TestFlight: no separate App Store record.

What it does: pick a workout (the one the dashboard would suggest is marked),
see each exercise with today's prescription, and log sets. The editor starts
from the same numbers the phone's one-tap ✓ would log; the Digital Crown (or
− / +) moves the selected number, weight by the exercise's loading step. ✓
logs the set and starts the rest timer: a haptic when it ends, or a
notification on the wrist if the watch went back to the clock. Supersets and
drop sets follow the phone's rules (`Rest.after`). Finish & Save stays on the
phone.

**How a set gets from the wrist to the history, without loss:**

1. The watch writes the set to its own disk first (`PendingStore`), then
   sends it twice: a message if the phone is in range, and a queued
   `transferUserInfo` that WatchConnectivity delivers whenever it can.
2. `ios/App/App/WatchSync.swift` (started in `AppDelegate`, before the web
   view) stores it in a file inbox, once per event id.
3. JS (`src/native/watch.ts`) reads the inbox and writes the set into the
   workout's draft (`src/features/watch/deliver.ts`): through the workout
   screen if it is showing that workout, otherwise straight into
   `workoutDrafts` (a draft is created if needed).
4. Only then does JS ack; the inbox drops the event and forwards the ack, and
   only then does the watch forget it. A set ticked on the phone after the
   watch event keeps the phone's numbers (`applyWatchEvents`).

The other way, JS rebuilds a "pack" (every workout of the active plan with its
prescription and the sets already in its draft) whenever the plan, drafts or
history change, and sends it as the application context. The phone caches it
and resends it when the watch app appears or asks.

Wire format: `src/features/watch/protocol.ts` ↔
`ios/WatchCore/Sources/WatchCore/Models.swift`. The watch's pure logic lives
in the `ios/WatchCore` Swift package (`swift test --package-path
ios/WatchCore` on a Mac). The **iOS + Apple Watch build** GitHub Actions
workflow runs those tests and builds the iPhone app with the watch app
embedded (unsigned, simulator) on every push that touches `ios/`, then runs
the watch UI tests (`ios/App/IronTrackWatchUITests`) in a watchOS simulator
and uploads a screenshot of every screen as the **watch-screenshots** artifact.

**Demo plan (no iPhone, no real watch).** Debug builds launched with
`-IronTrackDemo` open on a sample plan (`IronTrackWatch/DemoPack.swift`): sets
stay in memory, nothing goes to the phone, no notification prompt. The UI tests
use it; to try it by hand, Product → Scheme → Edit Scheme… → Run → Arguments →
add `-IronTrackDemo`. Release builds ignore it.

**Trying it in the simulator on the Mac (no watch needed):**

1. Xcode → Settings → Components: install the **watchOS** simulator runtime.
2. *Watch alone, demo plan:* scheme **IronTrackWatch**, destination any Apple
   Watch simulator, add `-IronTrackDemo` as above, ▶︎. No signing needed for the
   simulator.
3. *With the phone, your real plan:* scheme **App**, destination an iPhone
   simulator that has a paired watch (Window → Devices and Simulators shows
   pairs; Xcode creates one per iPhone model). ▶︎ installs both; open the watch
   app from the watch simulator's home screen. The iPhone simulator starts
   empty: Settings → restore a backup to see your own workouts there.
4. *UI tests:* scheme **IronTrackWatch**, ⌘U.

Haptics, the Digital Crown's feel and the wrist notification are only felt on
a real watch; everything else behaves the same in the simulator.

## First-time setup (Mac)

Requires Node ≥ 22 and Xcode 16+. The lockfile is npm 11's; if `npm ci` complains
about it, run `npx npm@11 ci` instead.

```sh
cd ~/workout
git pull
npm ci
npm run ios:sync      # vite build + copy into ios/ + resolve native plugins
npm run ios:open      # opens ios/App/App.xcodeproj in Xcode
```

In Xcode:

1. Select the **App** project → **App** target → **Signing & Capabilities**.
2. Tick **Automatically manage signing**, pick your **Team** (the paid
   developer account).
3. Do the same for the **RestTimerWidgetExtension** and **IronTrackWatch**
   targets (same Team). Their bundle ids must start with the app's:
   `com.alonb.irontrack.RestTimerWidget`, `com.alonb.irontrack.watchkitapp`.
   The watch app's `WKCompanionAppBundleIdentifier` (in its Info.plist and
   build settings) must equal the app's bundle id.
4. If the bundle id `com.alonb.irontrack` is taken, change it here (and in
   `capacitor.config.ts`) to something unique, and change the widget's to
   `<new id>.RestTimerWidget`.
5. Plug in the iPhone (or pick it over Wi-Fi), select it as the run
   destination, press ▶︎ to test on the device first. On first run, trust the
   developer profile on the phone: Settings → General → VPN & Device Management.
6. Watch (only with a real Apple Watch; without one, see "Trying it in the
   simulator" above): Xcode → Settings → Components → install **watchOS**
   (simulator and device support). On the watch: Settings → Privacy & Security → Developer
   Mode → on. Pick the **IronTrackWatch** scheme with the watch as
   destination and press ▶︎ once; afterwards it installs with the iPhone app.

## Upload to TestFlight

1. In <https://appstoreconnect.apple.com> → Apps → **+** → New App: platform
   iOS, name "Iron Track" (any unique name), primary language Hebrew, bundle id
   `com.alonb.irontrack`, SKU anything (e.g. `irontrack`).
2. In Xcode set the run destination to **Any iOS Device (arm64)**.
3. **Product → Archive**. When the Organizer opens: **Distribute App → App
   Store Connect → Upload**, accept the defaults.
4. Wait for the build to finish processing (email, ~5–30 min). In App Store
   Connect → the app → **TestFlight**, the build appears. Encryption compliance
   is pre-answered (`ITSAppUsesNonExemptEncryption = NO` in Info.plist).
5. Internal Testing → create a group, add yourself, install via the
   **TestFlight** app on the phone.

## Spotify

1. <https://developer.spotify.com/dashboard> → Create app (needs Spotify Premium). Redirect URI
   exactly `irontrack-spotify://callback`, API: Web API.
2. Put the app's **Client ID** in `src/features/spotify/config.ts` (it is public). Never the
   client secret: the app doesn't use one.
3. Anyone besides the app's owner: dashboard → the app → User Management → add their name
   and Spotify email (up to 5 people, each needs Premium to control playback).

## Every later update

```sh
git pull && npm ci && npm run ios:sync
```

Then bump the build number (every upload needs a higher one) with
`npm run ios:bump`. It raises it on the App, the widget and the watch target,
which must all match (so must `MARKETING_VERSION`, if it is ever changed). Then Archive → Distribute as above.

## Icons / splash

Sources: `resources/ios-icon-1024.png`, `resources/ios-splash-2732.png`, copied
into `ios/App/App/Assets.xcassets`. Replace both places if the icon changes.
