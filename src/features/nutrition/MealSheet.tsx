import { useState } from 'react';
import { Modal } from '@/components/Modal';
import { NumberInput } from '@/components/NumberInput';
import { IconPlus, IconTrash, IconX } from '@/components/Icon';
import { confirmDialog } from '@/components/Confirm';
import { toast } from '@/store/toast';
import { compressImage } from '@/utils/image';
import { formatHebDate } from '@/utils/dates';
import { cn } from '@/utils/cn';
import { newId } from '@/db/db';
import type { MealLog, MealStatus } from '@/types';
import {
  MAX_MEAL_PHOTOS,
  NUTRITION_FIELDS,
  checkNutritionValue,
  withNutritionField,
  type MealRow,
  type NutritionField,
} from './nutrition';
import { deleteMealLog, editMealContent, mealKey, setMealStatus } from './mealStore';

/** Meal photos are for recognising the plate later, not for zooming in: small on purpose. */
const PHOTO_EDGE = 640;
const PHOTO_QUALITY = 0.7;

const FIELD_LABEL: Record<NutritionField, string> = {
  kcal: 'קלוריות',
  proteinG: 'חלבון (ג׳)',
  carbsG: 'פחמימות (ג׳)',
  fatG: 'שומן (ג׳)',
};

/**
 * One meal: mark, what was eaten, photos, numbers, notes. Every change is
 * written as it happens — there is no save button to forget, matching how the
 * workout logger and the pinned exercise note behave.
 */
export function MealSheet({ row, date, onClose }: { row: MealRow | null; date: string; onClose: () => void }) {
  return (
    <Modal open={row !== null} onClose={onClose} title={row ? `${row.name} · ${formatHebDate(date)}` : ''}>
      {/* Remount per meal so the text fields start from that meal's own values. */}
      {row && <MealSheetBody key={`${row.slotId}|${date}`} row={row} date={date} onDone={onClose} />}
    </Modal>
  );
}

function MealSheetBody({ row, date, onDone }: { row: MealRow; date: string; onDone: () => void }) {
  const log = row.log;
  const key = mealKey(row, date);
  // Text is held locally and written on every keystroke; the live row would
  // otherwise round-trip through IndexedDB and move the caret.
  const [description, setDescription] = useState(log?.description ?? '');
  const [notes, setNotes] = useState(log?.notes ?? '');
  const [values, setValues] = useState<Record<NutritionField, number | ''>>(() => ({
    kcal: log?.nutrition?.kcal ?? '',
    proteinG: log?.nutrition?.proteinG ?? '',
    carbsG: log?.nutrition?.carbsG ?? '',
    fatG: log?.nutrition?.fatG ?? '',
  }));
  const [errors, setErrors] = useState<Partial<Record<NutritionField, string>>>({});
  const [busyPhoto, setBusyPhoto] = useState(false);

  const status = log?.status;
  const photos = log?.photos ?? [];

  const writeText = (field: 'description' | 'notes', text: string) => {
    void editMealContent(key, (cur) => {
      const next: MealLog = { ...cur };
      if (text.trim()) next[field] = text;
      else delete next[field];
      return next;
    });
  };

  const onValue = (field: NutritionField, v: number | '') => {
    setValues((s) => ({ ...s, [field]: v }));
    const err = checkNutritionValue(field, v);
    setErrors((e) => ({ ...e, [field]: err ?? undefined }));
    // A refused number is shown with its message and never reaches the DB;
    // the last good value stays stored until the user fixes it.
    if (err) return;
    void editMealContent(key, (cur) => {
      const next: MealLog = { ...cur };
      const n = withNutritionField(cur.nutrition, field, v);
      if (n) next.nutrition = n;
      else delete next.nutrition;
      return next;
    });
  };

  const onStatus = (s: MealStatus | undefined) => void setMealStatus(key, s);

  const onPick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const room = MAX_MEAL_PHOTOS - photos.length;
    if (room <= 0) {
      toast.warn(`עד ${MAX_MEAL_PHOTOS} תמונות לארוחה`);
      return;
    }
    const picked = Array.from(files).slice(0, room);
    if (files.length > room) toast.warn(`נוספו ${room} תמונות — עד ${MAX_MEAL_PHOTOS} לארוחה`);
    setBusyPhoto(true);
    try {
      const urls: string[] = [];
      for (const f of picked) {
        try {
          urls.push(await compressImage(f, PHOTO_EDGE, PHOTO_QUALITY));
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'לא ניתן לקרוא את התמונה');
        }
      }
      if (urls.length === 0) return;
      await editMealContent(key, (cur) => ({
        ...cur,
        photos: [...(cur.photos ?? []), ...urls.map((dataUrl) => ({ id: newId(), dataUrl }))].slice(
          0,
          MAX_MEAL_PHOTOS,
        ),
      }));
    } finally {
      setBusyPhoto(false);
    }
  };

  const onRemovePhoto = async (id: string) => {
    const ok = await confirmDialog({
      title: 'למחוק את התמונה?',
      body: 'התמונה תימחק מהארוחה.',
      confirmLabel: 'מחק',
      cancelLabel: 'ביטול',
      destructive: true,
    });
    if (!ok) return;
    await editMealContent(key, (cur) => {
      const next: MealLog = { ...cur, photos: (cur.photos ?? []).filter((p) => p.id !== id) };
      if (next.photos?.length === 0) delete next.photos;
      return next;
    });
  };

  const onDelete = async () => {
    if (!log) return;
    const ok = await confirmDialog({
      title: 'למחוק את הארוחה?',
      body: 'הסימון, התיאור, התמונות והערכים של הארוחה הזו יימחקו.',
      confirmLabel: 'מחק',
      cancelLabel: 'ביטול',
      destructive: true,
    });
    if (!ok) return;
    await deleteMealLog(log.id);
    toast.info('הארוחה נמחקה');
    onDone();
  };

  const statusOptions: Array<{ v: MealStatus | undefined; label: string }> = [
    { v: 'eaten', label: 'אכלתי' },
    { v: 'skipped', label: 'דילגתי' },
    { v: undefined, label: 'לא סומן' },
  ];

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="סטטוס ארוחה" className="field grid grid-cols-3 gap-1 p-1">
        {statusOptions.map((o) => {
          const active = status === o.v;
          return (
            <button
              key={o.label}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onStatus(o.v)}
              className={cn(
                'min-h-11 rounded-xl text-sm font-semibold transition-colors duration-150',
                active
                  ? o.v === 'eaten'
                    ? 'bg-good/[0.14] text-good'
                    : o.v === 'skipped'
                      ? 'bg-bad/10 text-bad'
                      : 'card-flat text-fg'
                  : 'text-fg-dim hover:text-fg',
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>

      <div>
        <label htmlFor="meal-description" className="eyebrow mb-1 block">
          מה אכלת?
        </label>
        <textarea
          id="meal-description"
          className="input min-h-20 text-sm"
          placeholder="למשל: חביתה משתי ביצים, שתי פרוסות לחם מלא, סלט"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            writeText('description', e.target.value);
          }}
        />
      </div>

      <div>
        <p className="eyebrow mb-1">תמונות</p>
        <div className="grid grid-cols-4 gap-2">
          {photos.map((p, i) => (
            <div key={p.id} className="relative aspect-square overflow-hidden rounded-xl">
              <img src={p.dataUrl} alt={`תמונה ${i + 1}`} className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => onRemovePhoto(p.id)}
                className="absolute end-0 top-0 flex h-11 w-11 items-start justify-end p-1"
                aria-label={`מחק תמונה ${i + 1}`}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink-950/80 text-fg">
                  <IconX size={14} />
                </span>
              </button>
            </div>
          ))}
          {photos.length < MAX_MEAL_PHOTOS && (
            <label
              className={cn(
                'field flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl text-2xs text-fg-dim',
                busyPhoto && 'pointer-events-none opacity-50',
              )}
            >
              <IconPlus size={18} />
              {busyPhoto ? 'מעבד…' : 'הוסף תמונה'}
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                aria-label="הוסף תמונה"
                onChange={(e) => {
                  void onPick(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>
      </div>

      <div>
        <p className="eyebrow mb-1">ערכים תזונתיים</p>
        <div className="grid grid-cols-2 gap-2">
          {NUTRITION_FIELDS.map((f) => (
            <div key={f}>
              <label htmlFor={`meal-${f}`} className="mb-0.5 block text-2xs text-fg-muted">
                {FIELD_LABEL[f]}
              </label>
              {/* No min/max: NumberInput clamps on blur, which would silently
                  rewrite a typo. Range is checked here and refused instead. */}
              <NumberInput
                id={`meal-${f}`}
                value={values[f]}
                onChange={(v) => onValue(f, v)}
                ariaLabel={FIELD_LABEL[f]}
                decimals={f === 'kcal' ? 0 : 1}
              />
              {errors[f] && <p className="mt-0.5 text-2xs text-bad">{errors[f]}</p>}
            </div>
          ))}
        </div>
        {log?.nutrition && log.nutrition.source !== 'manual' && (
          <p className="mt-1 text-2xs text-fg-dim">הערכה אוטומטית · אפשר לתקן כל מספר</p>
        )}
      </div>

      <div>
        <label htmlFor="meal-notes" className="eyebrow mb-1 block">
          הערות
        </label>
        <textarea
          id="meal-notes"
          className="input min-h-16 text-sm"
          placeholder="איך הרגשת, רעב, שובע…"
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
            writeText('notes', e.target.value);
          }}
        />
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        {log ? (
          <button type="button" onClick={onDelete} className="btn-ghost text-fg-ghost hover:text-bad">
            <IconTrash size={16} /> מחק ארוחה
          </button>
        ) : (
          <span />
        )}
        <button type="button" onClick={onDone} className="btn-primary">
          סיום
        </button>
      </div>
    </div>
  );
}
