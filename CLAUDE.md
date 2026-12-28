# CLAUDE.md — Iron Track

Working memory for future Claude Code sessions in this repo. Keep it concise and update it as the architecture changes.

## Project overview

Iron Track is a **Hebrew (RTL) Progressive Web App** for personal strength training and supplement tracking. It is **offline-first**: all data lives in the user's browser via IndexedDB (Dexie). Built with React 18 + TypeScript strict + Vite + Tailwind + vite-plugin-pwa. Designed mobile-first, installable, and usable in seconds during an active workout.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on `http://localhost:5173` (HMR). |
| `npm run build` | Type-check + production build to `dist/`, includes service worker + manifest. |
| `npm run preview` | Serve the production build locally. |
| `npm run type-check` | TypeScript-only check (no emit). |
| `npm run lint` | ESLint (TS/TSX) — kept light. |
| `npm test` | Vitest: pure logic + Dexie persistence (IndexedDB via `fake-indexeddb`). |
| `npm run test:e2e` | Playwright on WebKit at an iPhone viewport — reload-survival and one-tap logging. |
| `npm run verify` | build + smoke + vitest in one shot. The pre-delivery gate. |
| `npx tsx scripts/smoke.ts` | Run math/logic smoke tests for scoring, plate calc, stall detection. |

## Folder layout

```
src/
├── App.tsx                  # Router + bootstrap (seed DB on first run)
├── main.tsx                 # ReactDOM + service worker registration
├── index.css                # Tailwind layers + theme tokens + utility helpers
├── components/              # UI primitives (Modal, ToastHost, NumberInput, AppShell, Icon, …)
├── features/
│   ├── dashboard/           # Home screen: streak, next workout, today's supplements, stall flags
│   ├── workout/             # Active session logger (the core), exercise history
│   ├── plan/                # Plan / Workout / Muscle group / Exercise CRUD + DnD
│   ├── supplements/         # Daily timeline, CRUD, adherence, in-app scheduler
│   ├── progress/            # Charts (volume/score), session journal, session detail
│   └── settings/            # Units, plate inventory, rest timer, backup/import/wipe
├── hooks/                   # useSettings (Dexie-backed), useTick, useNotifications
├── db/
│   ├── db.ts                # Dexie schema (versioned). Edit-then-bump.
│   ├── seed.ts              # First-run sample plan (replaced by onboarding)
│   └── queries.ts           # Read-only helpers (exercise history, recent sessions, etc.)
├── store/                   # Zustand: toast, timer, transient workout-session UI
├── utils/                   # Pure functions: scoring, progression, plate math, stall detection, dates, cn
├── types/                   # Domain types (Plan/Workout/Exercise/Session/SetLog/Supplement/…)
└── assets/                  # (currently icons live in /public/icons)
```

### Dexie versions

v1 initial · v2 push fields · v3 `workoutDrafts` · v4 `bodyMeasurements` + profile ·
**v5 backfills `barWeight` on barbell lifts** (`inferBarWeight` in `db/db.ts` — it
returns `null` for "leave alone" and only names it is sure about get a bar, since
a wrong bar weight makes the plate calculator state the wrong load) ·
**v6 re-attaches orphaned logs** (`repairExerciseLinks` in `db/repair.ts`; also run after
every import, so a pre-v6 backup restored on iOS is repaired too) ·
**v7 meal tracking** (`mealSlots`, `mealLogs`; defaults come from `ensureMealSlots()` at boot
and after import, never from the upgrade block).

### Dexie entities

| Table          | Primary key | Foreign keys / Notes                                                |
| -------------- | ----------- | ------------------------------------------------------------------- |
| `plans`        | `id`        | `isActive` (single active expected), `order`                        |
| `workouts`     | `id`        | `planId`, `code` (e.g. `UA`), `order`                               |
| `muscleGroups` | `id`        | `workoutId`, `order`                                                |
| `exercises`    | `id`        | `muscleGroupId`, `barWeight`, `isMachine`, `seedWeight`, `archivedAt`, `historyIds`, `mergedInto`, `muscles` |
| `sessions`     | `id`        | `workoutId`, `planId`, `date`, `status`, `score`, `totalVolume`     |
| `exerciseLogs` | `id`        | `sessionId`, `exerciseId`, **snapshots** of name/target/barWeight   |
| `setLogs`      | `id`        | `exerciseLogId`, `sessionId`, `exerciseId`, `setNumber`, `completed` |
| `supplements`  | `id`        | `daysOfWeek`, `times`, `active`, `order`                            |
| `supplementLogs` | `id`      | `[supplementId+date]`, `scheduledTime`, `status`                    |
| `settings`     | `id="singleton"` | App-wide preferences, plate inventory, dismissed stall flags    |
| `mealSlots`    | `id`        | `order`, `time?`, `archivedAt` (removed with history). User-defined; defaults seeded once (`settings.mealSlotsSeeded`). |
| `mealLogs`     | `id`        | `[slotId+date]` (one per slot+day), `slotName` **snapshot**, `status?`, `description`, `notes`, `photos`, `nutrition` |
| `workoutDrafts`| `workoutId`     | Autosaved in-progress session (drafts/notes/sessionDate). One per workout. Wiped on Finish & Save or explicit discard. |

**Snapshot fields on logs are intentional.** They preserve session history even if the user later renames or deletes the source exercise.

## Hard conventions (MUST follow)

1. **UI is Hebrew + RTL.** All visible text is Hebrew. `<html dir="rtl" lang="he">`. All code, comments, commit messages, and filenames are English.
2. **All weights are NET.** Plates / machine stack only — bar weight is *excluded* from every stored or scored value. `Exercise.barWeight` exists **only** for the plate calculator. Never add it to a logged or displayed weight.
3. **TypeScript strict mode.** No `any`. No `// @ts-ignore`. Prefer narrow types; snapshot fields are typed explicitly.
4. **No native dialogs.** No `prompt` / `confirm` / `alert`. Use the in-app `Modal` + `confirmDialog()` (`src/components/Confirm.tsx`).
5. **No `localStorage` for app data.** Everything user-relevant is in Dexie. `sessionStorage` is OK for transient UI state (the supplement scheduler uses it to dedupe notifications per session).
6. **Mobile-first.** Touch targets ≥ 44×44 px. Number inputs use `inputmode="decimal"` (see `NumberInput`). Safe-area insets honored via `env(safe-area-inset-*)`.
7. **Never lose data — this is the top priority, above every other concern.** The owner's
   worst experience with this app was losing sessions he forgot to save. The contract:
   - The active workout autosaves to `workoutDrafts` (debounced 500 ms) and is restored on
     mount. The final `Session` is written only on Finish & Save, which then deletes the draft.
   - The draft is **also flushed immediately** on `visibilitychange`→hidden, on `pagehide`,
     and on unmount. iOS can discard a backgrounded PWA tab, so a pending debounce is not a
     safe place for the last set. `persistDraft` takes `(id, snapshot)` explicitly — never
     read them from a closure, or a tab switch writes one workout's sets under another's key.
   - **Inputs commit on every keystroke**, not on blur (`NumberInput`). iOS's decimal keypad
     has no Return key and backgrounding fires no blur, so blur-only commits meant the flush
     wrote a draft missing the number the user had just typed.
   - **A draft containing ANY logged work (completed sets, typed weight/reps, or notes) is
     never auto-deleted, at any age.** `purgeEmptyWorkoutDrafts` (via `draftHasWork`) only
     removes drafts with nothing entered. Drafts dated before today with completed sets are
     surfaced on the dashboard as "אימון שלא נשמר" with a one-tap `commitDraft`; other drafts
     show as "המשך טיוטה".
   - Export/import/wipe iterate `db.tables` rather than a hand-written list — every
     hand-listed version silently forgot a table added by a later `.version()`.
     `importAll` validates the payload **before** clearing anything.
8. **Dexie schema is versioned.** When changing the shape: add a new `.version(N)` block in `src/db/db.ts` and write the migration. Never mutate an existing version.

## Scoring / progression rules (single source of truth)

- **Volume** = Σ(weight × reps) across *completed* sets.
- **Estimated 1RM** = Epley: `weight × (1 + reps/30)`. Take the best across completed sets.
- **PR** = `topWeight`, `est1RM`, or `volume` strictly greater than any prior session for that exercise.
- **Comparison tag** (per exercise per session): `pr` / `up` (>1%) / `same` / `down` (>1%) / `new` (no prior).
- **Workout score (0–100)** = `0.5 * volumeComponent + 0.25 * prComponent + 0.25 * completionComponent`:
  - `volumeComponent`: ratio of current volume to avg of the last 3 sessions of the same workout; clamped 0.5–1.5, mapped 0–100 (ratio 1.0 → 70).
  - `prComponent`: 0 PRs → 0, 1 → 60, 2 → 85, ≥3 → 100.
  - `completionComponent`: `completedSets / plannedSets * 100`.
- **Stall** detection: an exercise is stalled when neither `topWeight` nor `volume` improved across its last 3 completed sessions. Suggestion: ~10% deload OR substitution; **advisory only**, never mutates data.

All this logic lives in `src/utils/scoring.ts` and `src/utils/stall.ts`. Run `npx tsx scripts/smoke.ts` after changing it.

### Progress metrics (`src/utils/progressMetrics.ts`)

The 0–100 score swings when one exercise is skipped, so the Progress screen leads
with a **strength index** instead. The owner's definition of progress is weight ×
reps per exercise; every figure compares an exercise only with **itself**.

- **Measure per outing** = mean Epley across the completed sets at the top weight
  (bodyweight: mean reps). 10/10/9 beats 10/10/8; a weight jump that costs ~2 reps
  reads as level, which is what double progression should look like.
- **Index over a window** = geometric mean across every exercise trained in the
  window of (latest outing so far ÷ baseline), baseline = last outing before the
  window, else first inside it. Skipped lifts hold their value, new lifts start at 1,
  so the line can't jump from composition. Ratios clamp to 0.5–2.
- **Per-session change** (`sessionChanges`) = geometric mean of each exercise vs its
  own previous outing; shown in the journal as "כוח ±x%". Don't chain these into an
  index: per-session geometric means don't telescope and drift upward.
- Deleted exercises keep their trend row (snapshot name) but get no history link.
- **AI analysis** is a share-sheet hand-off (`buildAnalysisPrompt` + `utils/shareText.ts`):
  no API key, no server, nothing leaves the device until the user picks a target.
  Owner chose this over an in-app API key (2026-11-22). Only training numbers go in.

### Weekly summary (`src/utils/weeklySummary.ts`, route `/progress/week`)

Sunday → Saturday week vs the week before: sessions, completed sets, volume,
**sets per muscle** (snapshot `muscleGroupName`), PRs, stuck lifts, strength change.
Built on `buildExerciseHistories`, so it agrees with the strength index.
- **PR** needs history (a first outing is never one): heavier top weight →
  `weight`; else mean-Epley measure > best prior by 0.5 % → `strength`
  (bodyweight: `reps`).
- **Stuck** = ≥ 3 outings in a row with no gain in top weight, volume or reps at
  the top weight (same rule as `detectStall`), only for lifts trained that week.
  Sorted by reps still missing before a weight increase.

### Body tracking

`BodyMeasurement` carries optional tape circumferences (`waistCm`, `chestCm`,
`armCm`, `thighCm`, `hipsCm`) and `photos: ProgressPhoto[]` (≤ 1 per pose, JPEG data
URLs downscaled to 1280 px by `utils/image.ts`). All non-indexed — **no Dexie
bump** — and photos live inline so the JSON backup carries them. Circumference
ranges are checked in the save handler (`CIRCUMFERENCE_RANGE`), never clamped.
The iOS wrapper needs `NSCameraUsageDescription` in Info.plist or "Take Photo"
from the file picker crashes the app.

## Progressive overload (the app's job, not the user's)

`src/utils/progression.ts` decides **what to lift today** for each exercise. It is the
difference between a logbook and a coach, so treat it as load-bearing.

- **Per-set double progression.** Each set has its own target: hold the weight and ask
  for one more rep on every set below the top of the range (`10,10,8` → `10,10,9`). A set
  at or above the top keeps its count — a target never asks for fewer reps than last time,
  and 3–4 reps never jump to the top of the range. `Prescription.setReps` carries the list
  (optional only for drafts saved before it existed — read via `targetRepsForSet`).
- **Working weight** = heaviest weight with a set inside the rep range (a single grinder
  above it, e.g. `22×3` then `18×6,6,5`, is an attempt, not the working weight). Lighter
  warm-ups are ignored; missing sets are padded with the weakest set at that weight.
- **Increase** when every target set hit the top. New reps = Epley at the new weight
  **minus one** (replay of the owner's history showed raw Epley overshoots by ~1),
  clamped to `[repsMin, repsMax-1]`.
- **Stuck** = last 3 sessions at the same weight, each with ≥ half the target sets there,
  and none beat the first on total reps. Then: weakest set within 1 of the top → `break`
  (heavier, fewer reps — the owner's own rule); else some set in range → step back ONE
  increment; else ~10% deload. One rep from the top is never deloaded. The dashboard and
  exercise page take their deload figure from the same `prescriptionForExercise`, so the
  coach and the warnings never disagree.
- **Increment** = `Exercise.incrementKg` if set → else 2.5 kg for machines → else the
  smallest **owned plate pair** (`smallestPairIncrement`, i.e. 2 × the smallest plate).
  `incrementKg` is an optional, non-indexed field: no Dexie migration needed to add it.
- **RPE of the last set** (owner, 2026-12-24) can only make the coach more willing to add
  load; unrated or ≥ 8 changes nothing. ≤ 7 with every set in range and ≤ 2 reps missing in
  total → `increase` early. ≤ 5 with every set at the top → two increments, unless Epley says
  the second one leaves the range (light lifts). Stuck but ≤ 7 → `add-rep`, no deload. Only a
  rating on the last completed set, at the working weight, counts. Ramps (30→35→40) qualify.
  The 5 / 7 thresholds are guesses: tune them once he has a few weeks of ratings.
- **0 kg means bodyweight**, and reps are the only progress signal there. Never let the
  engine turn a 0 kg top set into "load 2.5 kg".
- **A first-ever session with no `seedWeight` has no prescription at all** — no ghost
  reps, and the ✓ button stays disabled, so one tap can't log a 0 kg set.

The prescription reaches the UI as `DraftExercise.prescription` and is written into every set
row as ghost text. The strip on the `ExerciseCard` shows last time's sets, and a coloured
word only when today differs from the usual one more rep (increase, hold, deload).
**Tapping ✓ on an untouched row adopts the ghost values as real numbers** — that one-tap
path is the primary way sets get logged, so don't break it. Anything typed always wins.

Covered by `src/utils/progression.test.ts` and the E2E specs; run both after touching it.

## Flexible plan — exercises are archived, never deleted with history

`src/db/exerciseLibrary.ts` owns the exercise lifecycle; read it before touching plan edits.

- **Removing an exercise from the plan archives it** (`archivedAt`, `archivedFrom`). The row
  — and so its id, which every log points at — stays. Deleting a workout / muscle group /
  plan calls `retireExercises`: rows with history (logs, an open draft, or linked history)
  are archived, empty ones deleted. Archived rows still carry their old `muscleGroupId`;
  code must tolerate that group being gone. **Every query that builds a lineup filters
  `isLive`** (`buildDraftFromWorkout`, `reconcileDraftWithPlan`, plan editor, stall flags).
- **Plan rows are buttons** (2026-12-27): tapping an exercise opens its edit sheet, and move /
  remove / delete / duplicate live at the bottom of the edit sheets, not as icons on rows.
- The plan screen's **"ספריית תרגילים"** lists archived rows (tap a row for its actions): put back into a group
  (`placeExercise`), link history into another exercise, or delete (only with no history).
- **Linked history** (`historyIds`): an exercise reads other rows' logs as its own.
  `getExerciseHistory` and progression use `historyIdsOf(ex)`. Linking is non-destructive
  (no log is rewritten; `mergedInto` hides the source) and `unlinkHistory` reverses it.
  Duplicating a plan links each copy to its original, so progression continues.
- **Swap** (logger ⋯ → "החלף תרגיל"): session-only replaces the draft entry and records the
  old id in `WorkoutDraft.removedExerciseIds` (so restore doesn't re-append it); "גם בתכנית"
  is `swapInPlan` — new exercise takes the old one's group + order, old one is archived.
  A swapped-away card that already holds completed sets is kept, never replaced.
- **Reorder** (logger ⋯ → "סדר תרגילים") is session-only:
  `moveDraft` in `features/workout/reorder.ts` renumbers `order`; `WorkoutDraft.reordered`
  keeps a reorder-only draft alive across reload. Reconcile inserts plan exercises added
  mid-session after their plan predecessor, never re-sorting the user's order.
- **Add exercise** in a session is session-only by default; a newly invented one is
  created archived (in the library) unless "להוסיף גם לתכנית" is ticked.
- **Suggestions** (`src/utils/exerciseCatalog.ts`): muscles are guessed from the name +
  group label (Hebrew & English regex rules; `\b` is ASCII-only, so Hebrew is bounded
  with `(^|\s)…($|\s)`), overridable per exercise (`muscles`, chips in the plan edit
  modal). `rankSimilar` scores same primary muscle highest. `EXERCISE_CATALOG` holds ~107
  Hebrew exercises offered when the user has no good match.

## First run: onboarding for a new trainee

A fresh database is still seeded with a generic sample plan (`db/seed.ts`, no
starting weights) and `settings.showWelcome = true`. `OnboardingGate`
(`features/onboarding/Onboarding.tsx`) then covers the app full-screen: pick one of
the `PRESETS` (`features/onboarding/templates.ts`, every name from
`EXERCISE_CATALOG`) or start blank → edit in the builder → `installPlan` replaces
the sample (refuses once any session/log/draft exists) → 6-slide tour →
`finishOnboarding` sets `showWelcome: false, onboarded: true`.
- Existing installs never have `showWelcome`, so they never see it. Importing a
  backup clears it. `/settings` stays reachable during onboarding (restore).
- `/tour` replays the tour (Settings → עזרה).
- E2E skips onboarding through the `irontrack.e2e.skipOnboarding` localStorage flag
  set by `storageState` in `playwright.config.ts` (a test hook, not app data);
  `e2e/onboarding.spec.ts` clears it.
- Catalog entries carry `nameEn` (shown + searchable) and `barWeight` for barbells.
  Muscle groups of a built plan come from each exercise's primary muscle
  (`groupByMuscle`).

## What's new (`src/features/whatsNew/`)

After an update, one centred window on the home screen, once per device, iOS app only.
To announce something: replace the items in `WhatsNewModal.tsx` (pictures in
`src/assets/whats-new/`) and change `WHATS_NEW_ID`. New users never see it: seeding and
`finishOnboarding` store the current id. Never mention Spotify there (hidden for most
users). `/whats-new` (Settings → עזרה) shows it again.

## Nutrition: meals (`src/features/nutrition/`)

Route `/nutrition`; it shares the bottom tab "תזונה" with `/supplements` (`DailyTabs`
switch at the top of both; the tab lights for either path).
- **Slots are the user's own** (name, optional time, order). Removing a slot with logs
  archives it (`removeMealSlot`); a day still shows a meal logged under a removed or
  deleted slot, by its `slotName` snapshot (`mealRowsForDay`).
- **Every write is one rw transaction that re-reads the row** (`updateMealLog`), and the
  meal sheet writes on every keystroke — there is no save button to forget. A row with
  no status and no content is deleted, not kept as an empty shell.
- The **first** content typed into an unmarked meal marks it eaten; clearing the mark keeps
  the content and later typing doesn't re-mark it. Totals (`dayTotals`) sum only meals
  marked eaten, same rule the list colours by, and say when eaten meals have no numbers.
- Typed numbers are range-checked and refused with a message (`NUTRITION_RANGE`,
  `TARGET_RANGE`); no `min`/`max` on the inputs. A typed number makes the record `manual`.
- Photos: ≤ 4 per meal, shrunk to 640 px q0.7 (~30–50 KB) inline, so they ride in the backup.
- Targets (`settings.nutritionTargets`): "הצע" = 1.8 g/kg protein + Mifflin-St Jeor × 1.55,
  from `bodyProfile` + latest weigh-in; names what's missing instead of guessing.
- **AI estimate** (`estimate.ts`, button "חשב ערכים" in the meal sheet): owner chose Apple
  Foundation Models first (iOS 27, on-device, no key; `ios/App/App/NutritionEstimatorPlugin.swift`,
  weak-linked, bridged by `native/nutritionEstimator.ts`), then his own Claude API key
  (`claudeEstimator.ts`, SDK loaded lazily, default `claude-opus-5-5`, Haiku 5.5 optional,
  structured output + server-side fallbacks) (2026-12-07). Estimators are injected into
  `estimateMeal`, which tries them in order and refuses an answer with any missing/absurd number.
- **Estimates are always marked.** `NutritionValues.estimatedFields` lists the fields still
  holding an AI number; typing a field removes only that one (`withNutritionField`). The
  sheet shows "≈ הערכה" per field + a note (source, confidence, items); rows, totals and the
  dashboard prefix "≈" (render via `<bdi dir="ltr">` + `approxText`, or RTL flips it). An
  estimate never replaces a typed number unless the user picks "החלף הכל".
- **No key ships in the app.** Without the user's own key, estimates go through
  `ai-worker/` (Cloudflare Worker `iron-track-ai`, deployed by `.github/workflows/ai-worker.yml`):
  it holds the owner's key as the `ANTHROPIC_API_KEY` secret, fixes prompt + schema, and a
  Durable Object rate-limits per device id (`settings.aiDeviceId`, stripped from backups),
  per IP and in total per day (`wrangler.toml` vars). App side: `proxyEstimator.ts`, URL from
  `VITE_AI_PROXY_URL` or its default. `vite.config.ts` fails any build containing `sk-ant-…`.
  Order: Apple → own key (if typed) → proxy (owner, 2026-12-07).
- **`settings.claudeApiKey` never leaves the device**: `exportAll` strips it, `importAll`
  keeps the device's key and ignores one in a file. Settings → "הערכה תזונתית (AI)".

## Spotify (`src/features/spotify/`)

A music bar on top of `WorkoutDock` (current track, previous / play-pause / next), shown
whenever `settings.spotifyAuth` exists. Connecting is iOS-app only (`native/spotifyAuth.ts` →
`SpotifyAuthPlugin.swift`, system sign-in sheet), offered in Settings once
`SPOTIFY_CLIENT_ID` (`config.ts`) is set.
- **Hidden from everyone but the owner for now** (owner, 2026-12-24): the Settings section
  shows only with `settings.spotifyEnabled` (or a connected account), turned on per device by seven quick taps on the
  Settings title (`useSpotifyUnlock`) and never carried by a backup. Everything else
  (bar, Dynamic Island choice) needs a connected account, so it stays hidden too.
- **Web API with PKCE, no client secret and no server.** The client id is public; never add
  a secret. Redirect: `irontrack-spotify://callback`, registered in the owner's dashboard.
- `spotifyAuth` is device-only: `DEVICE_ONLY` in `backup.ts` keeps it out of exports and
  keeps the device's own on import. Add any future secret to that list.
- **Personal tier** (checked 2026-12-24): owner + 5 allowlisted Premium users, a shared
  unpublished request quota, logins end after 6 months. Hence slow polling (`nextPollMs`),
  only while the logger is on screen, and silence until `Retry-After` on a 429.
- Spotify's rules: artwork uncropped with nothing over it, the mark visible, artwork and
  title link to Spotify, no voice / gesture / heart-rate control of playback, no BPM analysis.
- The Dynamic Island's player has its own Keychain copy of the login. A refresh token
  may work only once, so `refresh()` first takes over a login native refreshed
  (`newerSpotifyLogin`); clearing `spotifyAuth` deletes native's on the next sync.
- After a skip the API may report the old track for a few seconds, so the bar re-reads until the
  track changes (`SKIP_RECHECK_MS`); its `<img>` is keyed by URL or WebKit keeps the old artwork.
- iOS suspends Spotify when it has been paused a while; the API then answers 404 (no
  active device) and the bar says to open Spotify.

## Notes, warm-up, drop sets, supersets

- **Two notes per exercise.** `Exercise.notes` is the *pinned* note (seat height, grip),
  shown on the card every session and written straight to the exercise row on each
  keystroke from `ExerciseNotesModal` — it never depends on the session being saved.
  `DraftExercise.sessionNote` is today's note; it is stored as `ExerciseLog.notes` and
  comes back next time as `DraftExercise.lastNote` (newest note in the last 3 sessions).
  Old logs hold a *copy* of the pinned note or a marker like `[נוסף באימון בודד]`;
  `isUserNote` filters those out. A fresh draft always has `sessionNote: ''` —
  `undefined` means an old-format draft whose typed note still sits in `notes`
  (`reconcileDraftWithPlan` and `saveSession` carry it over, never drop it).
- **Warm-up** (`utils/warmup.ts`, `WarmupModal`) is a guide only: never logged. Percentages
  are of the total load (net + bar), floored to the loading step, converted back to net.
- **Drop sets** are `DraftSet.isDrop` / `SetLog.isDrop` rows right after their parent set.
  They count toward volume but **not** toward planned/completed sets (`statsForExercise`,
  `doneWorkSets`), and `pastSetsFromLogs` drops them so progression never reads them.
  Ticking a set whose drop is still open does not start the rest timer.
- **Split sets (one arm / one leg)** are `sides: {right, left}` on `DraftSet` / `SetLog`
  (`utils/sides.ts`): one row, one weight, two rep boxes, still ONE set. `reps` is always
  the weaker side, so volume, 1RM, progression and the watch keep reading a single number;
  write `sides` only through `withSides` / `withReps`. ⋯ → "ימין ושמאל" splits
  every open set, "צדדים" in "עריכת סטים" just that one. The next session opens split because
  `buildDraftForExercise` looks at last time's sets; nothing is stored on the exercise.
- **Supersets**: neighbouring exercises sharing `Exercise.supersetGroup` (non-indexed,
  persisted when linked from the logger ⋯ menu). Membership is by adjacency
  (`supersetRuns`). Rest starts only when every member has done the round, using the
  longest member rest; until then a toast names the next exercise.
- **RPE is asked, not waited for** (`RpeModal`): ticking the set that finishes an exercise
  opens a small centred 1–10 popup (`Modal placement="center"`, owner's choice over a sheet); one tap stores it as that set's `rpe`, and skipping is always allowed
  (owner, 2026-12-23). Never per set, never when the set already has an RPE. Sets ticked on
  the Dynamic Island / lock screen / watch: the island asks by itself, and if it wasn't
  answered or skipped there the app asks when the workout is on screen (`rpeAsk.ts`,
  `RemoteRpeAsk`; an event with `rpe: 0` = skipped). E2E: `logSet` / `finishAndSave` skip it via `skipRpe`.

## Design system

**Every UI change goes through the `clean-ui` skill** (`.claude/skills/clean-ui`, Alon's 20
rules, 2026-12-27): read it before touching a screen or its text, and measure before and
after with its `measure.cjs`. The style sweep removed the old side rules, glow, accent
shadows, chart gradients and labels above headings; don't bring them back.

Tokens live in `tailwind.config.js`, primitives in `src/index.css` under `@layer
components`. Reference implementations: the `SetRow` layout in
`features/workout/ExerciseCard.tsx` and the hero card + `Stat` tile in
`features/dashboard/DashboardPage.tsx`. Match those rather than inventing a
second language.

**Elevation carries the meaning.** A surface is either lit from above or carved in:

| Class | Use |
| --- | --- |
| `.card` / `.card-flat` | Raised. Hairline top highlight + drop shadow. Content sits on it. |
| `.field` | Recessed: `bg-ink-950` — **darker than the card containing it** — plus an inset shadow. Every input, select, chip track and progress groove. |
| `.card-hero` | The one primary action on a screen, if it has one. Accent gradient bleeding from a corner. At most one per screen. |

An input that is *lighter* than its container reads as a button. That inversion
is most of what makes the app feel finished.

**Type.** Three sizes per screen: 12 (`text-xs`/`2xs`), 14 (`text-sm`, the body default) and
20 px (`text-xl`). Text inputs are 16 px or more, or iOS zooms on focus. `.eyebrow` names a value
("נפח" by 4,200), never a heading. `.num-display`
for a number that IS the message (a prescribed weight, a score, a count) — mono,
tabular, tight. `.num` for numbers inside running text. Never render a raw ISO
date as a value; use the `formatHebDate*` helpers.

**Colour.** Orange *text* on dark uses `text-accent-text` (#ffa257) — the pure
accent vibrates at small sizes. Status colours go on as a very low-alpha tint
(`bg-good/[0.06]`) with the icon or word in full colour, and no side rule; never fill
a block with a status colour, it out-shouts the content it belongs to.
Destructive controls are `text-fg-ghost hover:text-bad` — red when you reach for
it, not while you read.

**Wording.** Texts address the user in the singular (בחר, הוסף, שלך), never the plural, and a
save button says what it saves ("שמור מדידה").

**Questions inside a sheet** use `InlineConfirm` in place; `confirmDialog` is for screens, or after
closing the sheet. Every on/off is `ToggleRow`. Loading shows an empty space, not "טוען…".
Chart axes use `niceAxis`; muscle names in charts go through `canonicalMuscleName`.

**Fonts are bundled** (`@fontsource-variable/*`, imported in `main.tsx`), not
fetched from a CDN. An offline-first PWA that loses its typography the moment
the gym wifi drops is not offline-first. Never reintroduce a `<link>` to
fonts.googleapis.com.

**Motion** is short (`duration: 0.18`) and cheap. Never put framer-motion's
`layout` prop on a component that re-renders while the user types — it made
framer measure and tween all six exercise cards on every keystroke.

**Gym-first layout (2026-11-23 redesign).** Whatever is touched every set sits in
the thumb zone. `WorkoutDock` pins progress + "סיים אימון" above the tab bar and
publishes `--dock-h`, which `.pb-tabbar*` and the rest timer bar add to their
offsets. A set row is #, weight, reps and a 48px ✓, nothing else. The exercise's only
button is ⋯: history, notes, warm-up, drop set, right/left split, order, swap, and
"עריכת סטים", which opens split / plate calc / RPE / delete on every row until "סיום
עריכה" (2026-12-27, 98 → 54 controls). "פלטות" stays on the card for barbell lifts. An RPE
shows as text under its set. A card whose every set
is ticked folds to a summary line and scrolls the next card up, and is still folded
when the logger is reopened; tapping a finished exercise's name toggles it, and
unticking or tapping the line opens it. ✓ fires `hapticTap` (`native/haptics.ts`,
@capacitor/haptics in the app, `navigator.vibrate` on the web). Sheets (`Modal`)
spring in and dismiss by dragging the header down. The logger header is one row
(name and "החלף אימון" → a sheet with the date and workout buttons named by code; E2E
uses `pickWorkout`, `setWorkoutDate`, `fromExerciseMenu`). A date other than today shows
under the name. Finishing is one sheet that lists only the exercises with missing sets. Progress has three tabs kept in `?tab=` (סקירה / תרגילים / יומן;
saving a workout and "חזרה ליומן" open `?tab=journal`; E2E uses `progressTab`),
and the journal pages 12 at a time (no score there, only "כוח ±x%"; the score is on the session page).
While resting, the dock itself is the timer (`RestRow`, shared with the floating bar; `useRestDocked`
hides that bar but it still owns the sound and wake lock). UI/UX skills for this work
live in `.claude/skills` (clean-ui first; web-design-guidelines, apple-design, ui-ux-pro-max, hig-* for depth).

**Accessible names are an API.** 51 Playwright tests find controls by their
Hebrew `aria-label` and visible button text. Restyling is free; renaming a
control is a breaking change.

## Verification ritual (do this before declaring any task done)

1. `npm run verify` — build + smoke + vitest. All three must be clean.
2. `npm run test:e2e` — Playwright, must be all green. It is the only thing that proves
   IndexedDB actually survives a reload.
3. `npm run dev` and exercise the actual flow being changed. Console must be clean (no warnings).
4. Re-check the self-test checklist items in the README that the change touches (data persistence, plate calc edge cases, RTL, PWA install, etc.).
5. UI changed? Fresh-eyes review (`clean-ui` rule 20): a new session or subagent that did not
   build the screen lists what can go from screenshots. Delete it, then re-run 1 and 2.
6. Never deliver red.

### Never clamp a user's number into validity

`NumberInput` clamps to `min`/`max` **on blur**, and pressing a modal's save
button blurs first — so a `min` on an input is not validation, it is a silent
rewrite that reaches the DB before any guard runs. A typed `0` was stored as a
real 20.0 kg body measurement, with a success toast. Where a wrong value must be
refused rather than corrected (measurements, anything the user is asserting as
fact), leave `min`/`max` off the input and range-check in the save handler with
a specific Hebrew message.

### Hooks rule (learned the hard way)

There is **no error boundary** in this app, so a React invariant violation unmounts the
whole thing to a white screen. `useLiveQuery` always returns `undefined` on the first
render, so **every hook must be called before any conditional return** — an early `if
(!x) return …` placed above later hooks changes the hook count between render 1 and 2 and
crashes the app on every visit. Where "loading" and "not found" must be told apart, have
the query return `?? null`: `undefined` = loading, `null` = missing.

## Gotchas & decisions

- **RTL with date inputs.** Browser-native `<input type="date">` is direction-sensitive; we display it inline rather than wrapping in custom UI so the OS picker renders correctly.
- **Recharts is LTR.** The chart wrapper sets `direction: ltr` so axis labels and tooltips render correctly even on an RTL page (see `src/index.css`).
- **iOS Notifications.** Web Push fires from a Service Worker registered on a PWA installed to Home Screen on iOS 16.4+. Outside that, only **foreground** scheduling works via `Notification.requestPermission` + `showNotification`. The `supplements/scheduler.ts` runs a 30s tick while the app is open to catch missed doses in-session. Be explicit with the user about these limits.
- **Background push** comes from `worker/` — a Cloudflare Worker (hand-rolled VAPID + RFC 8291) that stores subscriptions in KV and fires pushes from a cron trigger. The frontend (`features/push/webPush.ts`) re-syncs the schedule whenever supplements change. SW lives at `src/sw.ts` and uses `injectManifest` (NOT `generateSW`) so we can add a custom `push` event handler — when changing PWA strategy, both files must stay in sync.
- **Cloudflare KV free-tier ceiling.** The cron runs every **2 minutes** (`*/2 * * * *`) — every-minute cron blew past the 1,000 list ops/day cap. To compensate, `processSubscription` matches HH:MM against *both* the current minute and the previous one (see `candidateMoments` in `worker/src/index.ts`); the existing `SENT_PREFIX` dedupe key (per `date+name+time`) keeps things idempotent so the overlap can't double-fire. When changing cron cadence, keep the match window ≥ the cron interval.
- **Rest timer sound.** Schedules two short beeps via `AudioContext` *absolute* time at `start(rest)` (see `RestTimerBar.tsx`) so they fire even if the main thread is throttled (background tab). Also acquires the Wake Lock API while a timer is active. On iOS PWA, switching to another app suspends the AudioContext — no audio fires; that's a browser limit, not ours. The `setTimeout`-driven SW `showNotification` is a best-effort fallback for backgrounded tabs.
- **Plate math operates in 0.01 kg integer cents** to avoid floating-point drift on 1.25 / 2.5 plates. Plates are loaded in **pairs** (`qty` is the total plates owned, not pairs).
- **`PromiseExtended` vs `Promise`.** `useLiveQuery(() => cond ? db... : Promise.resolve([]), …)` produces an inferred type that confuses TS — always wrap with `useLiveQuery(async () => { if (!cond) return []; return db... })`.
- **Dexie transactions.** Reads inside an `rw` transaction don't reliably reflect uncommitted writes from the same transaction in all browsers — when a save needs to read history (e.g. to compute PRs), do the reads *before* opening the transaction, then write inside it. See `features/workout/buildSession.ts`.
- **No `prompt/confirm/alert`.** Already enforced by lint hygiene; reach for `Modal` + `confirmDialog` instead.

## Native iOS app (Capacitor)

The repo also builds an iOS app: `capacitor.config.ts` + `ios/` (Capacitor 8,
SPM). Full build/TestFlight steps: `docs/ios.md`. `npm run ios:sync` = build +
copy into Xcode project.

- Native-only code lives in `src/native/` and is gated on `isNativeApp()`; the
  web build and E2E must behave exactly as before.
- Reminders in the app are iOS local notifications (`native/reminders.ts`,
  planned by the pure `planReminders()`), not the in-app tick or web push.
- Export uses the share sheet (`native/files.ts`); `<a download>` is a no-op in
  WKWebView.
- Workout Live Activity (lock screen + Dynamic Island): next set (records from
  `activityHistory.ts`), rest countdown, and no other text (owner, 2026-12-28: it was crowded), −15/+15/skip, undo, RPE, −/+
  reps or weight, ✓, and a Spotify player (`SpotifyRemote.swift`; `settings.islandView`, combined by default). `native/restTimer.ts` sends the open draft
  (`features/workout/activityPlan.ts`) and `useTimerStore` to
  `WorkoutActivityStore.swift`; drawn by `RestTimerWidgetExtension`. Its buttons run
  natively with the web view asleep: rules in `ios/App/Shared/WorkoutActivityModel.swift`
  (mirror of `activityPlan.ts`, change both), ticked sets go through the watch inbox,
  and `rev` makes JS adopt native rest changes instead of undoing them. "What comes
  after a set" (rest / drop / superset partner / next exercise) lives only in
  `features/workout/setFlow.ts`. Check: `ios/ActivityCheck/run.sh` (CI). iOS redraws a
  finished rest up to a minute late, so `RestSwitch` draws both states and a timer bar
  uncovers the next set on time; `ActivityModel.meaning` reads the buttons by the clock.
  Rest end
  also rings through notification id 3000 at the end
  time. Unsaved-workout nudges: `native/workoutReminders.ts`, timing in the pure
  `features/workout/unsavedWorkoutPlan.ts` (2 h / 12 h after the draft's last
  change). Local notifications are silent on iOS unless `sound` names a file in
  `public/`. Build number lives on two targets: bump with `npm run ios:bump`.
- Shortcuts actions "סיכום האימון האחרון" / "סיכום שבועי" (App Intents in
  `ios/App/App/SummaryShortcuts.swift`) return text that the web layer renders
  (`utils/summaryText.ts`) and stores in UserDefaults via the `SummaryStore`
  plugin on every session change and app foreground — Swift can't read IndexedDB.
- **Apple Watch app** (`ios/App/IronTrackWatch/`, SwiftUI, watchOS 10+, embedded
  in the app; logic in the `ios/WatchCore` Swift package with XCTest). Sets logged
  on the watch must never be lost: the watch keeps each event on disk until acked;
  `WatchSync.swift` (started in `AppDelegate`) keeps a file inbox; JS
  (`native/watch.ts` → `features/watch/deliver.ts`) writes them into the draft and
  acks only after IndexedDB has them. While `WorkoutPage` shows a workout it
  registers a handler (`registerWatchTarget`) so watch sets go through its state
  and `persistDraft`, never behind its back; otherwise they go into the stored
  draft. Phone → watch is a "pack" rebuilt by a live query
  (`features/watch/pack.ts`). Wire format: `features/watch/protocol.ts` ↔
  `WatchCore/Models.swift`, change both. CI: `.github/workflows/ios.yml` (macOS)
  runs `swift test` and an unsigned simulator build; nothing here compiles Swift.
- The app's IndexedDB is separate from the PWA's (different origin). Moving
  data = export → import. Never tell the owner to delete the PWA before the app
  shows the imported data.

## Adding a new screen / module

1. Drop it under `src/features/<name>/`.
2. Add the route in `src/App.tsx` (lazy-load only if it ships >100kb of code).
3. If it needs new persistence, add fields to the relevant entity in `src/types/index.ts`, then **bump the Dexie version** in `src/db/db.ts` with an upgrade function.
4. UI: follow the `clean-ui` skill and use the existing primitives (`card`, `btn-primary`, `btn-ghost`, `NumberInput`, `Modal`, `Section`, `EmptyState`).
5. Wire any new top-level navigation through the bottom tab bar in `components/AppShell.tsx`.
6. Update this CLAUDE.md if the architecture shifted.
