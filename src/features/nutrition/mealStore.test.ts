import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '@/db/db';
import { ensureSettings } from '@/db/seed';
import { exportAll, importAll } from '@/features/settings/backup';
import {
  addMealSlot,
  editMealContent,
  ensureMealSlots,
  moveMealSlot,
  removeMealSlot,
  setMealStatus,
  updateMealSlot,
} from './mealStore';
import { bySlotOrder, isLiveSlot } from './nutrition';

const D = '2026-12-07';

beforeEach(async () => {
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
  await ensureSettings();
});

const liveNames = async () =>
  (await db.mealSlots.toArray()).filter(isLiveSlot).sort(bySlotOrder).map((s) => s.name);

describe('ensureMealSlots', () => {
  it('creates the three defaults once', async () => {
    await ensureMealSlots();
    await ensureMealSlots();
    expect(await liveNames()).toEqual(['בוקר', 'צהריים', 'ערב']);
  });

  it('never re-adds meals the user deleted', async () => {
    await ensureMealSlots();
    for (const s of await db.mealSlots.toArray()) await removeMealSlot(s.id);
    await ensureMealSlots();
    expect(await db.mealSlots.count()).toBe(0);
  });
});

describe('meal logs', () => {
  const key = { slotId: 'b', slotName: 'בוקר', date: D };

  it('one row per slot+day; ✓ then ✗ updates it', async () => {
    await setMealStatus(key, 'eaten');
    await setMealStatus(key, 'skipped');
    const rows = await db.mealLogs.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'skipped', slotName: 'בוקר', date: D });
  });

  it('clearing the mark keeps typed content', async () => {
    await editMealContent(key, (c) => ({ ...c, description: 'חביתה' }));
    expect((await db.mealLogs.toArray())[0]?.status).toBe('eaten');
    await setMealStatus(key, undefined);
    const row = (await db.mealLogs.toArray())[0];
    expect(row?.status).toBeUndefined();
    expect(row?.description).toBe('חביתה');
  });

  it('typing after the mark was cleared does not put it back', async () => {
    await editMealContent(key, (c) => ({ ...c, description: 'ח' }));
    await setMealStatus(key, undefined);
    await editMealContent(key, (c) => ({ ...c, description: 'חביתה' }));
    expect((await db.mealLogs.toArray())[0]?.status).toBeUndefined();
  });

  it('content keeps a skipped mark as skipped', async () => {
    await setMealStatus(key, 'skipped');
    await editMealContent(key, (c) => ({ ...c, notes: 'לא היה זמן' }));
    expect((await db.mealLogs.toArray())[0]?.status).toBe('skipped');
  });

  it('a row left with no mark and no content is removed, not kept empty', async () => {
    await setMealStatus(key, 'eaten');
    await setMealStatus(key, undefined);
    expect(await db.mealLogs.count()).toBe(0);
  });

  it('back-to-back writes never lose one another', async () => {
    await Promise.all([
      setMealStatus(key, 'eaten'),
      editMealContent(key, (c) => ({ ...c, description: 'שקשוקה' })),
      editMealContent(key, (c) => ({ ...c, notes: 'טעים' })),
    ]);
    const rows = await db.mealLogs.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'eaten', description: 'שקשוקה', notes: 'טעים' });
  });
});

describe('slots', () => {
  it('a slot with history is archived; an empty one is deleted', async () => {
    const a = await addMealSlot('נשנוש');
    const b = await addMealSlot('לפני אימון', '17:00');
    await setMealStatus({ slotId: a.id, slotName: a.name, date: D }, 'eaten');
    expect(await removeMealSlot(a.id)).toBe('archived');
    expect(await removeMealSlot(b.id)).toBe('deleted');
    expect((await db.mealSlots.get(a.id))?.archivedAt).toBeDefined();
    expect(await db.mealSlots.get(b.id)).toBeUndefined();
    expect(await db.mealLogs.count()).toBe(1);
  });

  it('move renumbers, even from tied orders', async () => {
    await ensureMealSlots();
    const all = await db.mealSlots.toArray();
    await Promise.all(all.map((s) => db.mealSlots.update(s.id, { order: 0 })));
    const dinner = all.find((s) => s.name === 'ערב')!;
    await moveMealSlot(dinner.id, -1);
    expect(await liveNames()).toEqual(['בוקר', 'ערב', 'צהריים']);
    await moveMealSlot(dinner.id, -1);
    await moveMealSlot(dinner.id, -1); // already first: no-op
    expect(await liveNames()).toEqual(['ערב', 'בוקר', 'צהריים']);
  });

  it('update can clear the time', async () => {
    const s = await addMealSlot('נשנוש', '16:00');
    await updateMealSlot(s.id, { name: 'נשנוש', time: undefined });
    expect((await db.mealSlots.get(s.id))?.time).toBeUndefined();
  });
});

describe('backup', () => {
  it('meals ride along in export → import', async () => {
    await ensureMealSlots();
    const slot = (await db.mealSlots.toArray())[0]!;
    await editMealContent({ slotId: slot.id, slotName: slot.name, date: D }, (c) => ({
      ...c,
      description: 'יוגורט',
      photos: [{ id: 'p1', dataUrl: 'data:image/jpeg;base64,AA==' }],
      nutrition: { kcal: 200, proteinG: 20, source: 'manual' },
    }));
    await db.plans.add({ id: 'p', name: 'P', isActive: true, order: 0, createdAt: 1, updatedAt: 1 });
    const backup = JSON.parse(JSON.stringify(await exportAll()));
    await Promise.all(db.tables.map((t) => t.clear()));
    await importAll(backup);
    const logs = await db.mealLogs.toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ description: 'יוגורט', nutrition: { kcal: 200 } });
    expect(logs[0]?.photos).toHaveLength(1);
    expect(await db.mealSlots.count()).toBe(3);
  });

  it('a backup from before meal tracking gets the default meals', async () => {
    await importAll({ tables: { plans: [{ id: 'p', name: 'P', isActive: true, order: 0 }], exercises: [], sessions: [] } });
    expect(await liveNames()).toEqual(['בוקר', 'צהריים', 'ערב']);
  });

  it('a backup whose user removed every meal stays empty', async () => {
    await importAll({
      tables: {
        plans: [{ id: 'p', name: 'P', isActive: true, order: 0 }],
        exercises: [],
        sessions: [],
        mealSlots: [],
        settings: [{ id: 'singleton', mealSlotsSeeded: true }],
      },
    });
    expect(await db.mealSlots.count()).toBe(0);
  });
});

describe('device secrets (Claude key, Spotify login) never leave the device in a backup', () => {
  it('export strips the key; import keeps the device key and ignores one in the file', async () => {
    const spotifyAuth = { accessToken: 'spotify-access', refreshToken: 'spotify-refresh', expiresAt: 1 };
    await db.settings.update('singleton', { claudeApiKey: 'sk-ant-device', aiDeviceId: 'device-aaaaaaaa', spotifyAuth, spotifyEnabled: true });
    await ensureMealSlots();
    const payload = await exportAll();
    expect(JSON.stringify(payload)).not.toContain('sk-ant-device');
    expect(JSON.stringify(payload)).not.toMatch(/spotify/i);
    // The proxy's per-device id stays per device too.
    expect(JSON.stringify(payload)).not.toContain('device-aaaaaaaa');

    // A hand-edited file that carries someone else's key.
    const planted = structuredClone(payload);
    (planted.tables.settings[0] as Record<string, unknown>).claudeApiKey = 'sk-ant-planted';
    // importAll needs plans/exercises/sessions arrays to accept the file.
    planted.tables.plans = planted.tables.plans ?? [];
    await importAll({ ...planted, tables: { ...planted.tables, plans: [{ id: 'p', name: 'x', isActive: true, order: 0, createdAt: 1, updatedAt: 1 }] } });
    expect((await db.settings.get('singleton'))?.claudeApiKey).toBe('sk-ant-device');
    expect((await db.settings.get('singleton'))?.aiDeviceId).toBe('device-aaaaaaaa');
    expect((await db.settings.get('singleton'))?.spotifyAuth).toEqual(spotifyAuth);
    expect((await db.settings.get('singleton'))?.spotifyEnabled).toBe(true);

    await db.settings.update('singleton', { claudeApiKey: undefined });
    await importAll({ ...planted, tables: { ...planted.tables, plans: [{ id: 'p', name: 'x', isActive: true, order: 0, createdAt: 1, updatedAt: 1 }] } });
    expect((await db.settings.get('singleton'))?.claudeApiKey).toBeUndefined();
  });
});
