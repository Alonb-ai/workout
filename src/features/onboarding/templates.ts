/**
 * Ready-made plans for first-run onboarding, and the editable plan model the
 * builder works on. Pure data: nothing here carries anyone's weights or history.
 *
 * Every exercise name comes from EXERCISE_CATALOG, so the muscle group, bar
 * weight, machine flag and English name are looked up rather than repeated.
 */
import type { MuscleTag } from '@/types';
import { catalogEntry, inferMuscles, type CatalogExercise } from '@/utils/exerciseCatalog';

export interface BuilderExercise {
  name: string;
  nameEn?: string;
  sets: number;
  repsMin: number;
  repsMax: number;
  restSec: number;
  isMachine: boolean;
  /** Plate-calculator only; never added to a logged weight. */
  barWeight: number;
  /** Primary muscle: names the muscle group the exercise is filed under. */
  muscle: MuscleTag;
}

export interface BuilderWorkout {
  /** Local key for React lists; not stored. */
  key: string;
  code: string;
  name: string;
  exercises: BuilderExercise[];
}

export interface PlanDraft {
  name: string;
  description: string;
  workouts: BuilderWorkout[];
}

export type Level = 'מתחילים' | 'בינוני' | 'מתקדם';

export interface PlanPreset {
  id: string;
  name: string;
  /** Training days per week. */
  days: number;
  level: Level;
  blurb: string;
  workouts: { code: string; name: string; exercises: BuilderExercise[] }[];
}

/** Rest that fits the rep range: heavy sets rest longest. */
export function restFor(repsMax: number): number {
  if (repsMax <= 6) return 180;
  if (repsMax <= 10) return 120;
  return 75;
}

export function fromCatalog(c: CatalogExercise, sets = 3, repsMin = c.repsMin, repsMax = c.repsMax): BuilderExercise {
  return {
    name: c.name,
    nameEn: c.nameEn,
    sets,
    repsMin,
    repsMax,
    restSec: restFor(repsMax),
    isMachine: !!c.isMachine,
    barWeight: c.barWeight ?? 0,
    muscle: c.muscles[0]!,
  };
}

/** A name the trainee typed that is not in the catalog. */
export function customExercise(name: string): BuilderExercise {
  const muscle = inferMuscles({ name })[0] ?? 'chest';
  return { name, sets: 3, repsMin: 8, repsMax: 12, restSec: 120, isMachine: false, barWeight: 0, muscle };
}

/** Catalog exercise by Hebrew name. Throws on a typo, which the unit test catches. */
function x(name: string, sets = 3, repsMin?: number, repsMax?: number): BuilderExercise {
  const c = catalogEntry(name);
  if (!c) throw new Error(`Unknown catalog exercise: ${name}`);
  return fromCatalog(c, sets, repsMin ?? c.repsMin, repsMax ?? c.repsMax);
}

const w = (code: string, name: string, ...exercises: BuilderExercise[]) => ({ code, name, exercises });

export const PRESETS: PlanPreset[] = [
  {
    id: 'beginner-fb3',
    name: 'מתחילים · גוף מלא',
    days: 3,
    level: 'מתחילים',
    blurb: 'כל הגוף בכל אימון, בעיקר מכונות ודמבלים. נקודת פתיחה טובה למי שמתחיל.',
    workouts: [
      w('A', 'גוף מלא A',
        x('לחיצת חזה במכונה'), x('פולי עליון אחיזה רחבה'), x('לחיצת רגליים'),
        x('כפיפת ברכיים בישיבה במכונה'), x('לחיצת כתפיים במכונה', 2), x('כפיפות בטן בכבל', 2)),
      w('B', 'גוף מלא B',
        x('לחיצת חזה דמבלים'), x('חתירה בכבל בישיבה'), x('סקוואט גביע'),
        x('דדליפט רומני דמבלים'), x('הנפה לצד דמבלים', 2), x('פטישים דמבלים', 2)),
      w('C', 'גוף מלא C',
        x('לחיצת חזה בשיפוע דמבל'), x('חתירה במכונה'), x('לאנג׳ים עם דמבלים'),
        x('פשיטת ברכיים במכונה'), x('פשיטת מרפקים בכבל (פושדאון)', 2), x('הנפות ברכיים בתלייה', 2)),
    ],
  },
  {
    id: 'fb2',
    name: 'גוף מלא · פעמיים בשבוע',
    days: 2,
    level: 'בינוני',
    blurb: 'שני אימונים מלאים לשבוע עמוס. התרגילים המרכזיים עם מוט, ומעט עזר.',
    workouts: [
      w('A', 'גוף מלא A',
        x('סקוואט במוט', 3, 5, 8), x('לחיצת חזה במוט', 3, 5, 8), x('חתירה במוט'),
        x('הנפה לצד דמבלים'), x('כפיפת מרפקים דמבלים', 2), x('כפיפות בטן בכבל', 2)),
      w('B', 'גוף מלא B',
        x('דדליפט רומני (RDL)'), x('לחיצת כתפיים במוט', 3, 5, 8), x('פולי עליון אחיזה רחבה'),
        x('לחיצת רגליים'), x('פשיטת מרפקים בכבל (פושדאון)', 2), x('הנפות רגליים בתלייה', 2)),
    ],
  },
  {
    id: 'strength-5x5',
    name: 'כוח בסיסי 5×5',
    days: 3,
    level: 'מתחילים',
    blurb: 'שני אימונים מתחלפים (A, B, A…), חמישה סטים של חמש. משקל עולה כשכל הסטים הושלמו.',
    workouts: [
      w('A', 'כוח A · סקוואט, לחיצת חזה, חתירה',
        x('סקוואט במוט', 5, 5, 5), x('לחיצת חזה במוט', 5, 5, 5), x('חתירה במוט', 5, 5, 5)),
      w('B', 'כוח B · סקוואט, לחיצת כתפיים, דדליפט',
        x('סקוואט במוט', 5, 5, 5), x('לחיצת כתפיים במוט', 5, 5, 5), x('דדליפט', 1, 5, 5)),
    ],
  },
  {
    id: 'ppl3',
    name: 'דחיפה · משיכה · רגליים',
    days: 3,
    level: 'בינוני',
    blurb: 'שלושה אימונים מפוצלים, כל שריר פעם בשבוע עם הרבה נפח.',
    workouts: [
      w('A', 'דחיפה · חזה, כתפיים, יד אחורית',
        x('לחיצת חזה במוט', 3, 5, 8), x('לחיצת חזה בשיפוע דמבל'), x('פרפר במכונה', 2),
        x('לחיצת כתפיים דמבלים'), x('הנפה לצד דמבלים'), x('פשיטת מרפקים בכבל (פושדאון)')),
      w('B', 'משיכה · גב, יד קדמית',
        x('פולי עליון אחיזה רחבה'), x('חתירה במוט'), x('חתירה בכבל בישיבה'),
        x('פייס פול בכבל'), x('כפיפת מרפקים דמבלים'), x('פטישים דמבלים', 2)),
      w('C', 'רגליים · ובטן',
        x('סקוואט במוט', 3, 5, 8), x('דדליפט רומני (RDL)'), x('לחיצת רגליים'),
        x('כפיפת ברכיים בשכיבה במכונה'), x('שוקיים בעמידה במכונה'), x('כפיפות בטן בכבל')),
    ],
  },
  {
    id: 'pld-machines',
    name: 'דחיפה · רגליים · משיכה (מכונות וכבלים)',
    days: 3,
    level: 'בינוני',
    blurb: 'מבוססת על התכנית של Iron Track: 45–60 דקות, 2–3 תרגילים לשריר, רוב העבודה במכונות.',
    workouts: [
      w('A', 'דחיפה',
        x('לחיצת חזה במוט', 3, 4, 6), x('לחיצת חזה בשיפוע דמבל', 2, 6, 8), x('לחיצת כתפיים במכונה', 3, 6, 8),
        x('הנפה לצד בשיפוע דמבל', 3, 8, 12), x('פשיטת מרפקים מעל הראש בכבל', 2, 8, 10)),
      w('B', 'רגליים',
        x('האק סקוואט במכונה', 4, 6, 10), x('לחיצת רגליים', 3, 4, 8), x('כפיפת ברכיים בשכיבה במכונה', 3, 6, 10),
        x('שוקיים בישיבה במכונה', 3, 12, 15), x('בטן במכונה', 3, 6, 10), x('פנגווין (נגיעות בעקבים)', 3)),
      w('C', 'משיכה',
        x('פולי עליון אחיזה רחבה', 3, 6, 10), x('מתח', 3, 6, 10), x('חתירה במכונה', 3, 6, 10),
        x('פרפר במכונה', 2, 8, 10), x('פרפר הפוך במכונה', 2, 10, 15), x('כפיפת מרפקים במכונה', 3, 6, 10),
        x('פטישים דמבלים', 2, 6, 10), x('פשיטת מרפקים בכבל (פושדאון)', 2, 8, 10)),
    ],
  },
  {
    id: 'ul4',
    name: 'עליון / תחתון',
    days: 4,
    level: 'בינוני',
    blurb: 'ארבעה אימונים, כל שריר פעמיים בשבוע. האיזון הקלאסי בין כוח לנפח.',
    workouts: [
      w('UA', 'עליון A',
        x('לחיצת חזה במוט', 3, 5, 8), x('חתירה במוט'), x('לחיצת כתפיים דמבלים'),
        x('פולי עליון אחיזה רחבה'), x('הנפה לצד דמבלים'), x('פשיטת מרפקים בכבל (פושדאון)', 2), x('כפיפת מרפקים דמבלים', 2)),
      w('LA', 'תחתון A',
        x('סקוואט במוט', 3, 5, 8), x('דדליפט רומני (RDL)'), x('פשיטת ברכיים במכונה'),
        x('כפיפת ברכיים בשכיבה במכונה'), x('שוקיים בעמידה במכונה'), x('כפיפות בטן בכבל')),
      w('UB', 'עליון B',
        x('לחיצת חזה בשיפוע דמבל'), x('מתח'), x('חתירה בכבל בישיבה'),
        x('פרפר במכונה', 2), x('פייס פול בכבל'), x('פשיטת מרפקים מעל הראש בכבל', 2), x('פטישים דמבלים', 2)),
      w('LB', 'תחתון B',
        x('לחיצת רגליים'), x('היפ ת׳ראסט'), x('סקוואט בולגרי'),
        x('כפיפת ברכיים בישיבה במכונה'), x('שוקיים בישיבה במכונה'), x('הנפות רגליים בתלייה')),
    ],
  },
  {
    id: 'power-hyp4',
    name: 'כוח + נפח · 4 ימים',
    days: 4,
    level: 'מתקדם',
    blurb: 'שני אימוני כוח כבדים ושני אימוני נפח בשבוע, עליון ותחתון.',
    workouts: [
      w('UP', 'עליון · כוח',
        x('לחיצת חזה במוט', 4, 3, 5), x('חתירה במוט', 4, 4, 6), x('לחיצת כתפיים במוט', 3, 5, 8),
        x('מתח', 3, 5, 8), x('כפיפת מרפקים במוט', 2, 6, 10), x('לחיצה צרפתית', 2, 6, 10)),
      w('LP', 'תחתון · כוח',
        x('סקוואט במוט', 4, 3, 5), x('דדליפט', 3, 3, 5), x('לחיצת רגליים', 3, 8, 12),
        x('כפיפת ברכיים בשכיבה במכונה'), x('שוקיים בעמידה במכונה', 4)),
      w('UH', 'עליון · נפח',
        x('לחיצת חזה בשיפוע דמבל', 3, 8, 12), x('חתירה בכבל בישיבה'), x('פרפר במכונה'),
        x('פולי עליון אחיזה צרה'), x('הנפה לצד דמבלים'), x('כפיפת מרפקים בשיפוע דמבלים'), x('פשיטת מרפקים בחבל')),
      w('LH', 'תחתון · נפח',
        x('סקוואט קדמי', 3, 6, 10), x('דדליפט רומני (RDL)', 3, 8, 12), x('סקוואט בולגרי'),
        x('פשיטת ברכיים במכונה'), x('כפיפת ברכיים בישיבה במכונה'), x('שוקיים בישיבה במכונה')),
    ],
  },
  {
    id: 'bro5',
    name: 'פיצול לפי שריר · 5 ימים',
    days: 5,
    level: 'בינוני',
    blurb: 'יום לכל קבוצת שרירים: חזה, גב, כתפיים, רגליים, ידיים.',
    workouts: [
      w('1', 'חזה',
        x('לחיצת חזה במוט', 4, 6, 10), x('לחיצת חזה בשיפוע דמבל'), x('לחיצת חזה במכונה'),
        x('קרוסאובר בכבלים'), x('מקבילים')),
      w('2', 'גב',
        x('מתח'), x('חתירה במוט'), x('פולי עליון אחיזה צרה'), x('חתירה בדמבל יד אחת'), x('פולאובר בכבל ידיים ישרות')),
      w('3', 'כתפיים',
        x('לחיצת כתפיים במוט', 4, 6, 10), x('הנפה לצד דמבלים', 4), x('הנפה לצד בכבל'),
        x('פרפר הפוך במכונה'), x('שראגים דמבלים')),
      w('4', 'רגליים',
        x('סקוואט במוט', 4, 6, 10), x('לחיצת רגליים'), x('דדליפט רומני (RDL)'),
        x('פשיטת ברכיים במכונה'), x('כפיפת ברכיים בשכיבה במכונה'), x('שוקיים בעמידה במכונה', 4)),
      w('5', 'ידיים ובטן',
        x('כפיפת מרפקים במוט W'), x('לחיצת חזה באחיזה צרה'), x('כפיפת מרפקים על ספסל כומר'),
        x('פשיטת מרפקים מעל הראש בכבל'), x('פטישים דמבלים'), x('פשיטת מרפקים בחבל'), x('גלגלת בטן')),
    ],
  },
  {
    id: 'ppl6',
    name: 'דחיפה · משיכה · רגליים × 2',
    days: 6,
    level: 'מתקדם',
    blurb: 'כל אימון פעמיים בשבוע: סבב כבד וסבב נפח. למי שמתאמן כמעט כל יום.',
    workouts: [
      w('A1', 'דחיפה · כבד',
        x('לחיצת חזה במוט', 4, 4, 6), x('לחיצת כתפיים במוט', 3, 5, 8), x('לחיצת חזה בשיפוע דמבל'),
        x('הנפה לצד דמבלים'), x('לחיצה צרפתית')),
      w('B1', 'משיכה · כבד',
        x('דדליפט', 3, 3, 5), x('מתח', 3, 5, 8), x('חתירה במוט'), x('פייס פול בכבל'), x('כפיפת מרפקים במוט')),
      w('C1', 'רגליים · כבד',
        x('סקוואט במוט', 4, 4, 6), x('דדליפט רומני (RDL)'), x('לחיצת רגליים'),
        x('כפיפת ברכיים בשכיבה במכונה'), x('שוקיים בעמידה במכונה', 4)),
      w('A2', 'דחיפה · נפח',
        x('לחיצת חזה בשיפוע במכונה'), x('לחיצת כתפיים דמבלים'), x('קרוסאובר בכבלים'),
        x('הנפה לצד בכבל', 4), x('פשיטת מרפקים בחבל'), x('פשיטת מרפקים מעל הראש בכבל')),
      w('B2', 'משיכה · נפח',
        x('פולי עליון אחיזה רחבה'), x('חתירה בכבל בישיבה'), x('חתירה בדמבל יד אחת'),
        x('פרפר הפוך במכונה'), x('כפיפת מרפקים בשיפוע דמבלים'), x('פטישים בחבל')),
      w('C2', 'רגליים · נפח',
        x('האק סקוואט במכונה'), x('סקוואט בולגרי'), x('פשיטת ברכיים במכונה'),
        x('כפיפת ברכיים בישיבה במכונה'), x('שוקיים בישיבה במכונה'), x('הנפות רגליים בתלייה')),
    ],
  },
  {
    id: 'home3',
    name: 'בבית עם דמבלים',
    days: 3,
    level: 'מתחילים',
    blurb: 'רק זוג דמבלים, ספסל ומשקל גוף. שלושה אימוני גוף מלא.',
    workouts: [
      w('A', 'בית A',
        x('סקוואט גביע'), x('לחיצת חזה דמבלים'), x('חתירה בדמבל יד אחת'),
        x('הנפה לצד דמבלים'), x('כפיפת מרפקים דמבלים', 2), x('כפיפות בטן', 2)),
      w('B', 'בית B',
        x('דדליפט רומני דמבלים'), x('לחיצת כתפיים דמבלים'), x('שכיבות סמיכה'),
        x('לאנג׳ים עם דמבלים'), x('פשיטת מרפקים מעל הראש דמבל', 2), x('טוויסט רוסי', 2)),
      w('C', 'בית C',
        x('סקוואט בולגרי'), x('לחיצת חזה בשיפוע דמבל'), x('חתירה בשכיבה על ספסל משופע'),
        x('גשר ישבן'), x('פטישים דמבלים', 2), x('שוקיים בעמידה עם דמבל', 2)),
    ],
  },
  {
    id: 'glutes3',
    name: 'ישבן ורגליים',
    days: 3,
    level: 'בינוני',
    blurb: 'שני ימי פלג גוף תחתון עם דגש על ישבן, ויום אחד לפלג גוף עליון.',
    workouts: [
      w('A', 'תחתון · ישבן',
        x('היפ ת׳ראסט', 4), x('דדליפט רומני דמבלים'), x('סקוואט בולגרי'),
        x('מכונת מרחיקים'), x('קיקבק ישבן בכבל')),
      w('B', 'עליון',
        x('לחיצת חזה דמבלים'), x('פולי עליון אחיזה רחבה'), x('חתירה בכבל בישיבה'),
        x('הנפה לצד דמבלים'), x('פשיטת מרפקים בחבל', 2), x('כפיפת מרפקים דמבלים', 2)),
      w('C', 'תחתון · ארבע ראשי',
        x('האק סקוואט במכונה'), x('לחיצת רגליים'), x('לאנג׳ים בהליכה'),
        x('כפיפת ברכיים בשכיבה במכונה'), x('גשר ישבן'), x('שוקיים בעמידה במכונה')),
    ],
  },
];

let keySeq = 0;
const nextKey = () => `w${++keySeq}`;

/** Editable copy of a preset (or an empty plan with one blank workout). */
export function draftFromPreset(preset: PlanPreset | null): PlanDraft {
  if (!preset) {
    return { name: 'התכנית שלי', description: '', workouts: [blankWorkout(0)] };
  }
  return {
    name: preset.name,
    description: preset.blurb,
    workouts: preset.workouts.map((wk) => ({
      key: nextKey(),
      code: wk.code,
      name: wk.name,
      exercises: wk.exercises.map((e) => ({ ...e })),
    })),
  };
}

export function blankWorkout(index: number): BuilderWorkout {
  const code = String.fromCharCode(65 + (index % 26));
  return { key: nextKey(), code, name: `אימון ${code}`, exercises: [] };
}

export function exerciseCount(d: PlanDraft): number {
  return d.workouts.reduce((n, wk) => n + wk.exercises.length, 0);
}
