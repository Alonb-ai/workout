/**
 * Domain types for Iron Track.
 *
 * Conventions:
 *  - All weights are NET (plates/stack only — bar is excluded from stored/scored values).
 *  - `barWeight` on Exercise is informational only and is used solely by the plate calculator.
 *  - IDs are nanoid-style strings (generated via `crypto.randomUUID` shortened).
 */

export type ID = string;
export type ISODate = string; // YYYY-MM-DD (no time)
export type Timestamp = number; // ms epoch

export type Unit = 'kg' | 'lb';

export interface Plan {
  id: ID;
  name: string;
  description?: string;
  isActive: boolean;
  order: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type WorkoutCode = 'UA' | 'LA' | 'UB' | 'LB' | string;

export interface Workout {
  id: ID;
  planId: ID;
  name: string; // Hebrew display name
  code: WorkoutCode; // short identifier
  order: number;
  defaultRestSec: number;
  /**
   * A freestyle workout has no fixed exercise list: every session starts empty
   * and the user adds lifts as he goes. Its own exercises still live in the plan
   * (that is what keeps an exercise's id, and therefore its history, stable),
   * they are just not pre-loaded into the next session.
   * Not indexed — no Dexie migration needed.
   */
  isFreestyle?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface MuscleGroup {
  id: ID;
  workoutId: ID;
  name: string; // Hebrew
  order: number;
}

export interface Exercise {
  id: ID;
  muscleGroupId: ID;
  name: string; // English name as per program
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
  defaultRestSec: number;
  /** Bar/handle weight in the user's unit. Used ONLY by plate calculator. Default 0. */
  barWeight: number;
  /** True if this lift uses a machine/stack (plate calc shows net only). */
  isMachine?: boolean;
  /**
   * The exercise's pinned note: machine settings, seat height, grip — whatever
   * the user needs to see every time. Shown on the card in every session and
   * edited from there (written straight to this row, not via the session).
   */
  notes?: string;
  order: number;
  /**
   * Exercises in the same workout that share this id, and sit next to each
   * other in the lineup, are done as a superset: rest starts only once every
   * member has done the round. Not indexed; no migration.
   */
  supersetGroup?: string;
  /** Seed starting weight (informational only — used by logger when no prior session). */
  seedWeight?: number;
  /**
   * Smallest weight step this exercise can actually be loaded with, for the
   * progression engine. Optional: barbells fall back to the smallest owned
   * plate pair, machines to 2.5 kg. Set it when a stack jumps in 5 kg.
   * Not indexed — no Dexie migration needed to add it.
   */
  incrementKg?: number;
  /**
   * Set when the exercise was taken out of the plan. An archived exercise is
   * never pre-loaded into a session, but its row — and therefore its id and
   * every log that points at it — stays, so its history and progression are
   * intact and it can be put back at any time. Removing an exercise from the
   * plan archives it; only an exercise with no history is ever hard-deleted.
   * `muscleGroupId` keeps pointing at where it last lived (the group may since
   * have been deleted — code must tolerate that). Not indexed; no migration.
   */
  archivedAt?: Timestamp;
  /** Where an archived exercise was taken from, for display ("יום 2 · גב"). */
  archivedFrom?: { workoutName: string; groupName: string };
  /**
   * Ids of OTHER exercise rows whose logs count as this exercise's history:
   * an older copy from before the plan was duplicated, or a variant the user
   * linked by hand. Logs are never rewritten to link them — unlinking is just
   * removing the id again.
   */
  historyIds?: ID[];
  /** This exercise's history was linked into that exercise; it is hidden. */
  mergedInto?: ID;
  /**
   * Muscles this exercise trains, overriding the name-based guess in
   * `utils/exerciseCatalog.ts`. Drives "similar exercise" suggestions.
   */
  muscles?: MuscleTag[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type MuscleTag =
  | 'chest'
  | 'frontDelts'
  | 'sideDelts'
  | 'rearDelts'
  | 'triceps'
  | 'lats'
  | 'upperBack'
  | 'biceps'
  | 'forearms'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'adductors'
  | 'calves'
  | 'abs'
  | 'lowerBack';

export type SessionStatus = 'draft' | 'completed';

export interface Session {
  id: ID;
  workoutId: ID;
  planId: ID;
  workoutName: string; // snapshot
  workoutCode: WorkoutCode; // snapshot
  date: ISODate; // session date (defaults today; user-editable)
  startedAt: Timestamp;
  finishedAt?: Timestamp;
  status: SessionStatus;
  score?: number; // 0..100
  notes?: string;
  // computed at save time, stored for fast queries
  totalVolume?: number;
  prCount?: number;
  completionPct?: number;
  /**
   * Target sets across the whole workout as planned that day, including
   * exercises that were skipped. Skipped exercises write no ExerciseLog, so
   * this cannot be re-derived afterwards — without it, re-scoring a session
   * later would silently raise its completion. Not indexed; no migration.
   */
  plannedSets?: number;
}

export interface ExerciseLog {
  id: ID;
  sessionId: ID;
  exerciseId: ID;
  order: number;
  // Snapshots at session time
  exerciseName: string;
  muscleGroupName: string;
  targetSets: number;
  targetRepsMin: number;
  targetRepsMax: number;
  barWeight: number;
  isMachine?: boolean;
  /**
   * What the user wrote about this exercise in THIS session ("stay at 70 until
   * 8×6"). Shown on the card next time. Logs saved before the pinned note
   * existed may hold a copy of the exercise's notes here instead.
   */
  notes?: string;
}

export interface SetLog {
  id: ID;
  exerciseLogId: ID;
  sessionId: ID; // denormalised for fast queries
  exerciseId: ID; // denormalised
  setNumber: number;
  /** Net weight (kg). 0 is allowed (bodyweight) but completed=false if both weight & reps empty. */
  weight: number;
  reps: number;
  rpe?: number;
  completed: boolean;
  restSec?: number;
  /**
   * A drop set: done straight after the set before it at a lower weight. It
   * counts toward volume but not toward the planned set count, and progression
   * never reads it. Not indexed; no migration.
   */
  isDrop?: boolean;
  /**
   * Reps per side for a set done one arm / one leg at a time. `reps` is then the
   * weaker side; see utils/sides.ts. Not indexed; no migration.
   */
  sides?: SetSides;
}

/** A side is missing only when the set was saved half-filled. */
export interface SetSides {
  right?: number;
  left?: number;
}

export interface Supplement {
  id: ID;
  name: string;
  dose: number;
  unit: string; // mg, g, ml, capsule, scoop...
  color: string; // hex (used for chips)
  withFood: boolean;
  daysOfWeek: number[]; // 0=Sun ... 6=Sat
  times: string[]; // "HH:MM" 24h
  notes?: string;
  active: boolean;
  order: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type SupplementLogStatus = 'taken' | 'skipped' | 'snoozed';

export interface SupplementLog {
  id: ID;
  supplementId: ID;
  date: ISODate;
  scheduledTime: string; // HH:MM
  takenAt?: Timestamp;
  status: SupplementLogStatus;
}

// ============================================================================
// Nutrition (meal tracking)
// ============================================================================

/**
 * A meal the user tracks every day ("בוקר", "צהריים", "ערב", or anything they
 * add). Defaults are seeded once per database; after that the list is the
 * user's own. A slot with logged meals is archived, never deleted, so its
 * history keeps a home; logs also snapshot the name.
 */
export interface MealSlot {
  id: ID;
  name: string;
  /** Optional "HH:MM" — used to order the day and, later, for reminders. */
  time?: string;
  order: number;
  /** Set when the user removed a slot that already had logged meals. */
  archivedAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type MealStatus = 'eaten' | 'skipped';

/** Where a set of nutrition numbers came from. Typed numbers are always `manual`. */
export type NutritionSource = 'manual' | 'ai-apple' | 'ai-claude';

export type NutritionFieldKey = 'kcal' | 'proteinG' | 'carbsG' | 'fatG';

export type ClaudeEstimateModel = 'claude-opus-5-5' | 'claude-haiku-5-5';

/** Nutrition of one meal. Every field optional: a user may know only protein. */
export interface NutritionValues {
  kcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  /** Who produced the AI numbers, or `manual` when none came from an estimate. */
  source: NutritionSource;
  /**
   * Fields whose value is still an AI estimate. Typing a field removes it from
   * here, so the screen can mark exactly the numbers the user hasn't confirmed.
   * Unset = nothing estimated (also every record written before estimates).
   */
  estimatedFields?: NutritionFieldKey[];
}

/** What the estimator said about the meal, kept to show next to the numbers. */
export interface MealEstimateInfo {
  source: Exclude<NutritionSource, 'manual'>;
  /** Model id, e.g. `apple-on-device` or `claude-opus-5-5`. */
  model: string;
  items: Array<{ name: string; amount: string }>;
  confidence: 'low' | 'medium' | 'high';
  at: Timestamp;
}

export interface MealPhoto {
  id: ID;
  /** `data:image/jpeg;base64,…`, long edge ≤ 640 px (~30–50 KB). */
  dataUrl: string;
}

/**
 * What happened with one meal slot on one day. One row per [slotId+date].
 * `status` undefined = not marked yet (the row may still hold a typed
 * description or a photo — content is never thrown away with a status).
 */
export interface MealLog {
  id: ID;
  slotId: ID;
  date: ISODate;
  /** Snapshot of the slot name, so history reads right after a rename/removal. */
  slotName: string;
  status?: MealStatus;
  /** Free text: what was eaten. */
  description?: string;
  notes?: string;
  photos?: MealPhoto[];
  nutrition?: NutritionValues;
  /** Last AI estimate's breakdown (items, confidence). Cleared with the numbers. */
  estimate?: MealEstimateInfo;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Daily targets. Unset = no target shown for that measure. */
export interface NutritionTargets {
  kcal?: number;
  proteinG?: number;
}

/**
 * Self-reported body measurement (manual entry; no API integration).
 * `bodyWeight` is required; the rest are optional so the entry form stays
 * fast on weight-only days and lets InBody numbers be filled in when
 * available.
 */
export interface BodyMeasurement {
  id: ID;
  date: ISODate; // user-editable; defaults to today
  bodyWeight: number; // kg
  fatPct?: number; // 0-100
  muscleMass?: number; // kg (skeletal muscle mass per InBody convention)
  /**
   * Tape-measure circumferences, cm. Optional and non-indexed, so adding them
   * needed no Dexie version bump.
   */
  waistCm?: number;
  chestCm?: number;
  armCm?: number;
  thighCm?: number;
  hipsCm?: number;
  /**
   * Progress photos taken with this weigh-in, at most one per pose. Stored
   * inline as downscaled JPEG data URLs so they live in IndexedDB with
   * everything else and ride along in the JSON backup — a photo that only
   * existed in a separate blob store would be the first thing a restore lost.
   * Non-indexed: no Dexie version bump.
   */
  photos?: ProgressPhoto[];
  notes?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type PhotoPose = 'front' | 'side' | 'back';

export interface ProgressPhoto {
  id: ID;
  pose: PhotoPose;
  /** `data:image/jpeg;base64,…`, long edge ≤ 1280 px. */
  dataUrl: string;
}

/**
 * Static-ish per-user metrics used by FFMI / strength-standard benchmarks.
 * Asked once on the body page; editable from settings.
 */
export interface BodyProfile {
  sex?: 'male' | 'female';
  birthYear?: number;
  heightCm?: number;
}

export interface PlatePair {
  weight: number; // single plate weight
  qty: number; // number of plates the user OWNS (NOT pairs). e.g. 4 = 2 pairs of that weight.
}

export interface AppSettings {
  id: 'singleton';
  unit: Unit;
  restTimerDefaultSec: number;
  plateInventory: PlatePair[];
  /** Whether user enabled scheduled supplement notifications. */
  notificationsEnabled: boolean;
  /** Whether to play a sound + vibrate when rest timer ends. */
  restTimerSound: boolean;
  /**
   * iOS app only: lock-screen countdown (Live Activity) + a notification when
   * rest ends while the app is in the background. Unset = on.
   */
  restTimerLockScreen?: boolean;
  /**
   * iOS app only: what the Dynamic Island shows during a workout. 'spotify'
   * and 'both' need a connected account; the lock screen always shows the
   * workout. Unset = 'both', which without an account is just the workout.
   */
  islandView?: 'both' | 'workout' | 'spotify';
  /** iOS app only: nudge when a workout with logged sets sits unsaved. Unset = on. */
  unsavedWorkoutReminder?: boolean;
  /** Last successful export timestamp. */
  lastBackupAt?: Timestamp;
  /** Tracks dismissed stall suggestions (exerciseId -> last sessionId dismissed). */
  dismissedStalls: Record<ID, ID>;
  /** Onboarding/seed flag. */
  seeded: boolean;
  /** First-run welcome card on the dashboard. Set only when the sample plan is
   *  seeded into an empty database; unset (existing installs) = hidden. */
  showWelcome?: boolean;
  /** Set when this database was set up through onboarding (a new trainee, not a
   *  move from the old home-screen web app), so migration hints stay hidden. */
  onboarded?: boolean;
  /** `WHATS_NEW_ID` of the last "what's new" window closed on this device. */
  whatsNewSeen?: string;
  /** Schema version (mirrors Dexie schema version for reference). */
  schemaVersion: number;
  // ----- Web Push (background notifications via the CF Worker) -----
  /** Base URL of the deployed Cloudflare Worker (e.g. https://iron-track-push.<sub>.workers.dev). */
  pushBackendUrl?: string;
  /** VAPID public key (base64url, 65-byte uncompressed P-256). */
  pushVapidPublicKey?: string;
  /** Optional shared secret sent as X-Shared-Secret header. Empty = no auth. */
  pushSharedSecret?: string;
  /** Stable client identifier used to key this device's subscription on the server. */
  pushClientId?: string;
  /** Whether a push subscription is currently active. */
  pushSubscribed?: boolean;
  /** Last successful /subscribe sync timestamp. */
  pushLastSyncAt?: Timestamp;
  // ----- Body measurements -----
  /** Static-ish user profile used by FFMI / strength benchmarks. */
  bodyProfile?: BodyProfile;
  /** Whether the weekly body-measurement reminder is enabled. */
  bodyReminderEnabled?: boolean;
  /** Day of week the weekly reminder fires (0=Sun … 6=Sat). */
  bodyReminderDow?: number;
  /** HH:MM time the weekly reminder fires (user-local). */
  bodyReminderTime?: string;
  // ----- Nutrition -----
  /** Daily calorie / protein targets for the nutrition screen. */
  nutritionTargets?: NutritionTargets;
  /** Default meal slots were created once; never re-seed after the user edits them. */
  mealSlotsSeeded?: boolean;
  /**
   * The owner's own Claude API key, the fallback estimator when Apple
   * Intelligence can't run. Kept on this device only: stripped from every
   * export so a shared backup file never carries it.
   */
  claudeApiKey?: string;
  /** Model for the Claude fallback. Unset = Claude Opus 5.5. */
  claudeModel?: ClaudeEstimateModel;
  /**
   * Anonymous id the meal-estimate proxy counts this device's daily estimates
   * by (`proxyEstimator.ts`). Per device: stripped from backups like the key.
   */
  aiDeviceId?: string;
  /** Spotify is offered on this device (`useSpotifyUnlock`). Never in backups, so
   *  a shared file can't turn it on for someone else. */
  spotifyEnabled?: boolean;
  /** Login to the user's Spotify account. Device-only: stripped from backups. */
  spotifyAuth?: SpotifyAuth;
}

export interface SpotifyAuth {
  accessToken: string;
  refreshToken: string;
  /** When the access token ends (about an hour after it was issued). */
  expiresAt: Timestamp;
}

// ============================================================================
// Computed view types (not persisted)
// ============================================================================

export interface ExerciseSessionStats {
  exerciseId: ID;
  sessionId: ID;
  date: ISODate;
  topWeight: number;
  topReps: number;
  volume: number; // sum(weight * reps) across completed sets
  est1RM: number; // best Epley across completed sets
  completedSets: number;
  plannedSets: number;
}

export interface ComparisonTag {
  kind: 'pr' | 'up' | 'same' | 'down' | 'new';
  label: string; // Hebrew label
  deltaVolumePct?: number;
  deltaTopPct?: number;
}

export interface WorkoutScore {
  score: number; // 0..100
  volume: number;
  volumeAvgPrev3: number;
  volumeDeltaPct: number; // vs avg of last 3
  prCount: number;
  plannedSets: number;
  completedSets: number;
  completionPct: number;
  message: string; // human-friendly Hebrew sentence
}

export interface PlateLayout {
  /** Plates per side, largest first. */
  perSide: number[];
  /** Exact total achievable (bar + 2 * plates). */
  achievedTotal: number;
  /** What the user asked for (bar + net). */
  requestedTotal: number;
  /** Plates net total per side (without bar). */
  perSideNet: number;
  /** Remainder net (achievedTotal - requestedTotal). Negative=under, positive=over. */
  remainderNet: number;
  /** True if exact match. */
  exact: boolean;
  /** No bar (machine/stack): we just show the net. */
  machine: boolean;
}

export interface StallFlag {
  exerciseId: ID;
  exerciseName: string;
  lastThreeSessionIds: ID[];
  topWeight: number;
  reason: string; // Hebrew
  /** Concrete deload suggestion (from → to, with %). null when math can't decide. */
  deload?: { fromKg: number; toKg: number; pct: number };
  /** Same-muscle-group alternatives (name + id) for substitution hints. */
  substitutes?: { id: ID; name: string }[];
}
