import { db, newId, now } from '@/db/db';
import { ensureSettings } from '@/db/seed';
import type { ISODate, MealLog, MealSlot, MealStatus } from '@/types';
import {
  DEFAULT_MEAL_SLOTS,
  isLiveSlot,
  mealHasContent,
  nextSlotOrder,
  bySlotOrder,
  type MealRow,
} from './nutrition';

/**
 * Every write the nutrition screen makes. Each one is a single rw transaction
 * that re-reads the row it changes, so two quick taps (✓ then a keystroke in
 * the sheet) can never write over each other with a stale copy.
 */

/**
 * Create the default meals once per database. Runs at boot and after an
 * import; the flag stops it from re-adding a meal the user deleted.
 */
export async function ensureMealSlots(): Promise<void> {
  await ensureSettings();
  await db.transaction('rw', db.mealSlots, db.settings, async () => {
    const s = await db.settings.get('singleton');
    if (!s || s.mealSlotsSeeded) return;
    if ((await db.mealSlots.count()) === 0) {
      const t = now();
      await db.mealSlots.bulkAdd(
        DEFAULT_MEAL_SLOTS.map((d, i) => ({
          id: newId(),
          name: d.name,
          time: d.time,
          order: i,
          createdAt: t,
          updatedAt: t,
        })),
      );
    }
    await db.settings.put({ ...s, mealSlotsSeeded: true });
  });
}

/** Where a log lives: the slot it belongs to and the name to snapshot. */
export interface MealKey {
  slotId: string;
  slotName: string;
  date: ISODate;
}

export function mealKey(row: MealRow, date: ISODate): MealKey {
  return { slotId: row.slotId, slotName: row.name, date };
}

/**
 * Read-modify-write the log for one slot on one day, creating it on first
 * write. `fn` gets the current row (or a blank one) and returns the next one.
 * A row left with no status and no content is deleted rather than kept as an
 * empty shell.
 */
export async function updateMealLog(
  key: MealKey,
  fn: (cur: MealLog) => MealLog,
): Promise<MealLog | null> {
  return db.transaction('rw', db.mealLogs, async () => {
    const existing = await db.mealLogs
      .where('[slotId+date]')
      .equals([key.slotId, key.date])
      .toArray();
    // Newest wins if a merge ever left two, matching what `mealRowsForDay`
    // shows. The older one is left in place, never deleted: it is still data.
    existing.sort((a, b) => b.updatedAt - a.updatedAt);
    const cur: MealLog = existing[0] ?? {
      id: newId(),
      slotId: key.slotId,
      date: key.date,
      slotName: key.slotName,
      createdAt: now(),
      updatedAt: now(),
    };
    const next: MealLog = { ...fn({ ...cur }), id: cur.id, slotId: key.slotId, date: key.date, updatedAt: now() };
    if (!next.slotName) next.slotName = key.slotName;
    if (!next.status && !mealHasContent(next)) {
      if (existing[0]) await db.mealLogs.delete(cur.id);
      return null;
    }
    await db.mealLogs.put(next);
    return next;
  });
}

/** ✓ / ✗ / clear. Clearing the mark never deletes what was typed or attached. */
export function setMealStatus(key: MealKey, status: MealStatus | undefined): Promise<MealLog | null> {
  return updateMealLog(key, (cur) => {
    const next = { ...cur };
    if (status) next.status = status;
    else delete next.status;
    return next;
  });
}

/**
 * Content edits from the meal sheet. The first thing typed into an empty meal
 * marks it eaten — writing down what you ate is the strongest "I ate" there is.
 * A meal already marked skipped keeps that mark.
 */
export function editMealContent(
  key: MealKey,
  patch: (cur: MealLog) => MealLog,
): Promise<MealLog | null> {
  return updateMealLog(key, (cur) => {
    const next = patch(cur);
    // Only the FIRST content marks it: after the user cleared the mark on
    // purpose, further typing must not keep putting it back.
    if (!next.status && !mealHasContent(cur) && mealHasContent(next)) next.status = 'eaten';
    return next;
  });
}

/** Remove a meal's log entirely: mark, text, photos and numbers. */
export async function deleteMealLog(id: string): Promise<void> {
  await db.mealLogs.delete(id);
}

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

export async function addMealSlot(name: string, time?: string): Promise<MealSlot> {
  return db.transaction('rw', db.mealSlots, async () => {
    const all = await db.mealSlots.toArray();
    const t = now();
    const slot: MealSlot = {
      id: newId(),
      name: name.trim(),
      ...(time ? { time } : {}),
      order: nextSlotOrder(all),
      createdAt: t,
      updatedAt: t,
    };
    await db.mealSlots.add(slot);
    return slot;
  });
}

export async function updateMealSlot(id: string, patch: { name: string; time?: string }): Promise<void> {
  await db.transaction('rw', db.mealSlots, async () => {
    const cur = await db.mealSlots.get(id);
    if (!cur) return;
    const next: MealSlot = { ...cur, name: patch.name.trim(), updatedAt: now() };
    if (patch.time) next.time = patch.time;
    else delete next.time;
    await db.mealSlots.put(next);
  });
}

/**
 * Take a meal off the daily list. With history it is archived (its logs keep
 * pointing at a row that still exists); without any it is deleted outright.
 * Returns which one happened so the toast can say so.
 */
export async function removeMealSlot(id: string): Promise<'archived' | 'deleted'> {
  return db.transaction('rw', db.mealSlots, db.mealLogs, async () => {
    const logs = await db.mealLogs.where('slotId').equals(id).count();
    if (logs > 0) {
      await db.mealSlots.update(id, { archivedAt: now(), updatedAt: now() });
      return 'archived';
    }
    await db.mealSlots.delete(id);
    return 'deleted';
  });
}

/** Move a live slot one place up (-1) or down (+1) in the day. */
export async function moveMealSlot(id: string, dir: -1 | 1): Promise<void> {
  await db.transaction('rw', db.mealSlots, async () => {
    const live = (await db.mealSlots.toArray()).filter(isLiveSlot).sort(bySlotOrder);
    const i = live.findIndex((s) => s.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= live.length) return;
    const [a, b] = [live[i]!, live[j]!];
    live[i] = b;
    live[j] = a;
    // Renumber the whole list: orders may have ties (equal orders are sorted
    // by time), and a plain swap of two equal numbers would change nothing.
    const t = now();
    await Promise.all(live.map((s, k) => db.mealSlots.update(s.id, { order: k, updatedAt: t })));
  });
}
