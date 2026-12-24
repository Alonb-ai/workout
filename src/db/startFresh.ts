import { WHATS_NEW_ID } from '@/features/whatsNew/whatsNew';
import { db, newId, now } from './db';
import { updateSettings } from '@/hooks/useSettings';
import type { BuilderExercise, PlanDraft } from '@/features/onboarding/templates';
import { MUSCLE_LABEL } from '@/utils/exerciseCatalog';

export const EMPTY_PLAN_NAME = 'התכנית שלי';

/**
 * Onboarding's last step: replace the first-run sample program with the plan the
 * trainee built (or an empty plan when `template` is null).
 *
 * Refuses (returns false) once anything has been trained or drafted, so it can
 * never touch history: a sample exercise with a log is real data by then.
 */
export async function installPlan(template: PlanDraft | null): Promise<boolean> {
  return db.transaction(
    'rw',
    [db.plans, db.workouts, db.muscleGroups, db.exercises, db.sessions, db.exerciseLogs, db.workoutDrafts],
    async () => {
      const used =
        (await db.sessions.count()) + (await db.exerciseLogs.count()) + (await db.workoutDrafts.count());
      if (used > 0) return false;

      const plans = await db.plans.orderBy('order').toArray();
      const keep = plans.find((p) => p.isActive) ?? plans[0];

      await db.exercises.clear();
      await db.muscleGroups.clear();
      await db.workouts.clear();
      for (const p of plans) if (p.id !== keep?.id) await db.plans.delete(p.id);

      const t = now();
      const planId = keep?.id ?? newId();
      await db.plans.put({
        id: planId,
        createdAt: keep?.createdAt ?? t,
        name: template?.name ?? EMPTY_PLAN_NAME,
        description: template?.description ?? '',
        isActive: true,
        order: 0,
        updatedAt: t,
      });

      for (const [wi, w] of (template?.workouts ?? []).entries()) {
        const workoutId = newId();
        await db.workouts.add({
          id: workoutId,
          planId,
          name: w.name,
          code: w.code,
          order: wi,
          defaultRestSec: 120,
          createdAt: t,
          updatedAt: t,
        });
        for (const [gi, gr] of groupByMuscle(w.exercises).entries()) {
          const groupId = newId();
          await db.muscleGroups.add({ id: groupId, workoutId, name: gr.name, order: gi });
          for (const [ei, e] of gr.exercises.entries()) {
            await db.exercises.add({
              id: newId(),
              muscleGroupId: groupId,
              name: e.name,
              targetSets: e.sets,
              targetRepsMin: e.repsMin,
              targetRepsMax: e.repsMax,
              defaultRestSec: e.restSec,
              barWeight: e.barWeight,
              isMachine: e.isMachine,
              order: ei,
              createdAt: t,
              updatedAt: t,
            });
          }
        }
      }
      return true;
    },
  );
}

/** Close onboarding for good (also after a backup restore). */
export async function finishOnboarding(): Promise<void> {
  await updateSettings({ showWelcome: false, onboarded: true, whatsNewSeen: WHATS_NEW_ID });
}

/** Consecutive exercises with the same primary muscle share one muscle group. */
export function groupByMuscle(exercises: BuilderExercise[]): { name: string; exercises: BuilderExercise[] }[] {
  const out: { name: string; exercises: BuilderExercise[] }[] = [];
  for (const e of exercises) {
    const name = MUSCLE_LABEL[e.muscle];
    const last = out[out.length - 1];
    if (last && last.name === name) last.exercises.push(e);
    else out.push({ name, exercises: [e] });
  }
  return out;
}
