import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { Modal } from '@/components/Modal';
import { NumberInput } from '@/components/NumberInput';
import { db } from '@/db/db';
import { toast } from '@/store/toast';
import { updateSettings, useSettings } from '@/hooks/useSettings';
import type { NutritionTargets } from '@/types';
import { ACTIVITY_FACTOR, PROTEIN_PER_KG, checkTarget, suggestTargets } from './nutrition';

/**
 * Daily calorie and protein targets. Typed numbers are range-checked on save
 * and refused with a message, never clamped. "הצע" fills both from the body
 * profile and the latest weigh-in, and says what is missing when it can't.
 */
export function TargetsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useSettings();
  const latestWeight = useLiveQuery(async () => {
    const last = await db.bodyMeasurements.orderBy('date').last();
    return last?.bodyWeight ?? null;
  }, []);
  const [kcal, setKcal] = useState<number | ''>('');
  const [protein, setProtein] = useState<number | ''>('');
  const [missing, setMissing] = useState<string[]>([]);

  // Load the stored targets each time the sheet opens.
  useEffect(() => {
    if (!open) return;
    setKcal(settings.nutritionTargets?.kcal ?? '');
    setProtein(settings.nutritionTargets?.proteinG ?? '');
    setMissing([]);
    // Only on open: re-reading on every settings change would wipe typing.
  }, [open]);

  const onSuggest = () => {
    const s = suggestTargets(settings.bodyProfile, latestWeight ?? undefined, new Date().getFullYear());
    if (!s.ok) {
      setMissing(s.missing);
      return;
    }
    setMissing([]);
    setKcal(s.kcal);
    setProtein(s.proteinG);
    toast.info(`לפי ${s.weightKg} ק״ג — אפשר לשנות`);
  };

  const onSave = async () => {
    const err = checkTarget('kcal', kcal) ?? checkTarget('proteinG', protein);
    if (err) {
      toast.error(err);
      return;
    }
    const next: NutritionTargets = {};
    if (kcal !== '') next.kcal = Math.round(kcal);
    if (protein !== '') next.proteinG = Math.round(protein);
    await updateSettings({ nutritionTargets: next });
    toast.success('היעדים נשמרו');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="יעדים יומיים"
      footer={
        <button type="button" className="btn-primary w-full" onClick={onSave}>
          שמור
        </button>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="target-kcal" className="mb-0.5 block text-2xs text-fg-muted">
              קלוריות ליום
            </label>
            <NumberInput id="target-kcal" value={kcal} onChange={setKcal} ariaLabel="יעד קלוריות" decimals={0} />
          </div>
          <div>
            <label htmlFor="target-protein" className="mb-0.5 block text-2xs text-fg-muted">
              חלבון ליום (ג׳)
            </label>
            <NumberInput
              id="target-protein"
              value={protein}
              onChange={setProtein}
              ariaLabel="יעד חלבון"
              decimals={0}
            />
          </div>
        </div>
        <p className="text-2xs text-fg-dim">השאירו שדה ריק כדי לא להציג לו יעד.</p>

        <div className="card-flat space-y-2 p-3">
          <button type="button" className="btn-ghost w-full" onClick={onSuggest}>
            הצע לפי הפרופיל
          </button>
          <p className="text-2xs text-fg-dim">
            חלבון {PROTEIN_PER_KG} ג׳ לק״ג משקל גוף. קלוריות לשמירה על המשקל (Mifflin-St Jeor × {ACTIVITY_FACTOR}).
            להורדה במשקל הורידו כ-300–500, לעלייה הוסיפו כ-200–300.
          </p>
          {missing.length > 0 && (
            <p className="text-2xs text-warn">
              חסר: {missing.join(', ')}.{' '}
              <Link to="/body" className="font-semibold text-accent-text underline" onClick={onClose}>
                למסך הגוף
              </Link>
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
