import { db } from '@/db/db';
import { ensureSettings } from '@/db/seed';
import { repairLiveDatabase } from '@/db/exerciseLibrary';
import { ensureMealSlots } from '@/features/nutrition/mealStore';
import { updateSettings } from '@/hooks/useSettings';
import type { AppSettings } from '@/types';

/**
 * Backup/restore/wipe are all driven off `db.tables` rather than a hand-written
 * list of table names. Every hand-listed version of this file silently forgot a
 * table that a later `.version()` had added — body measurements were missing
 * from every export ever taken, and "reset all data" left them behind.
 */
export interface ExportPayload {
  /** Dexie schema version the backup was taken at. */
  version: number;
  exportedAt: number;
  /** Table name → rows. Covers every table in the schema, always. */
  tables: Record<string, unknown[]>;
}

export async function exportAll(): Promise<ExportPayload> {
  const entries = await Promise.all(
    db.tables.map(async (t) => [t.name, await t.toArray()] as const),
  );
  const tables: Record<string, unknown[]> = Object.fromEntries(entries);
  // The Claude API key and the Spotify login are secrets of this device, not
  // data: a backup file gets shared, mailed and uploaded, so it never carries them.
  if (tables.settings) tables.settings = tables.settings.map(withoutSecrets);
  return {
    version: db.verno,
    exportedAt: Date.now(),
    tables,
  };
}

/** Settings that belong to this device: never exported, never taken from a file. */
const DEVICE_ONLY = ['claudeApiKey', 'aiDeviceId', 'spotifyEnabled', 'spotifyAuth', 'whatsNewSeen'] as const satisfies readonly (keyof AppSettings)[];

/** A settings row minus anything that must stay on this device. */
function withoutSecrets(row: unknown): unknown {
  if (typeof row !== 'object' || row === null) return row;
  const copy: Record<string, unknown> = { ...row };
  for (const k of DEVICE_ONLY) delete copy[k];
  return copy;
}

/**
 * Pull the table rows out of a backup file. Accepts the current
 * `{ tables: { … } }` shape and the older flat one (`{ plans: [], … }`) so
 * backups taken before this change still restore.
 */
function readTables(raw: unknown): Record<string, unknown[]> {
  const data = (raw ?? {}) as Record<string, unknown>;
  const src = (
    data.tables && typeof data.tables === 'object' ? data.tables : data
  ) as Record<string, unknown>;
  const out: Record<string, unknown[]> = {};
  for (const t of db.tables) {
    const rows = src[t.name];
    if (Array.isArray(rows)) out[t.name] = rows;
  }
  return out;
}

/** Row counts per table, for the pre-import confirmation screen. */
export function summarizeBackup(raw: unknown): Record<string, number> {
  const tables = readTables(raw);
  return Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]));
}

export async function importAll(rawData: unknown): Promise<void> {
  const tables = readTables(rawData);

  // Validate BEFORE touching the database. The old version cleared all ten
  // tables first and coerced anything unrecognised to [], so importing a
  // random JSON file wiped everything and reported success.
  if (!tables.plans || !tables.exercises || !tables.sessions) {
    throw new Error('הקובץ אינו גיבוי של Iron Track');
  }
  if (Object.values(tables).every((rows) => rows.length === 0)) {
    throw new Error('הגיבוי ריק — לא בוצע שינוי');
  }

  // Secrets belong to this device: keep the ones set here, and never take one
  // from a file (exports strip it; a hand-edited file shouldn't plant one).
  const before = await db.settings.get('singleton');
  if (tables.settings) tables.settings = tables.settings.map(withoutSecrets);

  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) {
      await t.clear();
      const rows = tables[t.name];
      if (rows && rows.length > 0) await t.bulkAdd(rows as never);
    }
  });
  await ensureSettings();
  if (before) {
    const kept: Partial<AppSettings> = Object.fromEntries(DEVICE_ONLY.filter((k) => before[k]).map((k) => [k, before[k]]));
    await updateSettings(kept);
  }
  // Backups taken before v6 can carry logs whose exercise row an older version
  // deleted. Re-attach them exactly as the v6 upgrade does, so a restored (or
  // migrated-to-iOS) database is never worse off than an upgraded one.
  await repairLiveDatabase();
  // A backup without a `settings` row (older or hand-edited file) would leave
  // `seeded: false`, and the next boot would seed a SECOND copy of the default
  // program on top of the imported one — two plans, both flagged active.
  // Importing plans is proof enough that this database is already set up.
  if ((tables.plans?.length ?? 0) > 0) {
    await db.settings.update('singleton', { seeded: true, showWelcome: false });
  }
  // A backup from before meal tracking has no meal slots; give it the
  // defaults. One that has its own slots (or its own flag) is left as is.
  if ((tables.mealSlots?.length ?? 0) > 0) {
    await db.settings.update('singleton', { mealSlotsSeeded: true });
  }
  await ensureMealSlots();
}

export async function wipeAll(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear();
  });
}
