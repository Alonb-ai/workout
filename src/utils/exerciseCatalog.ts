import type { MuscleTag } from '@/types';

/**
 * Muscle knowledge for "similar exercise" suggestions.
 *
 * Exercise names are free text (mostly Hebrew, some English), so muscles are
 * GUESSED from the name plus the muscle-group label the exercise sits under.
 * The user can override the guess per exercise (`Exercise.muscles`). Pure
 * functions only — no Dexie here.
 */

export const MUSCLE_LABEL: Record<MuscleTag, string> = {
  chest: 'חזה',
  frontDelts: 'כתף קדמית',
  sideDelts: 'כתף צידית',
  rearDelts: 'כתף אחורית',
  triceps: 'יד אחורית',
  lats: 'גב רחב',
  upperBack: 'גב עליון',
  biceps: 'יד קדמית',
  forearms: 'אמות',
  quads: 'ארבע ראשי',
  hamstrings: 'ירך אחורית',
  glutes: 'ישבן',
  adductors: 'מקרבים',
  calves: 'שוקיים',
  abs: 'בטן',
  lowerBack: 'גב תחתון',
};

export const ALL_MUSCLES = Object.keys(MUSCLE_LABEL) as MuscleTag[];

type Rule = { re: RegExp; tags: MuscleTag[]; not?: RegExp };

/**
 * Note: `\b` is ASCII-only in JS regexes, so Hebrew words are bounded with
 * `(^|\s)…($|\s)` instead.
 *
 * Ordered from most to least specific. The FIRST matching rule's first tag is
 * treated as the primary muscle; later rules only add secondary tags. Leg
 * curls must be caught before the generic "curl → biceps" rule.
 */
const NAME_RULES: Rule[] = [
  { re: /leg curl|כפיפ(ת|ות) ברכ|האמסטרינג|המסטרינג|ירך אחורית|hamstring|nordic/, tags: ['hamstrings'] },
  { re: /\brdl\b|רומני|romanian|stiff|good ?morning/, tags: ['hamstrings', 'glutes', 'lowerBack'] },
  { re: /deadlift|דדליפט|מתים/, tags: ['hamstrings', 'glutes', 'lowerBack', 'upperBack'] },
  { re: /hip thrust|גשר|ישבן|glute|kickback|קיקבק|אבדוקש|abduct/, tags: ['glutes', 'hamstrings'] },
  { re: /adduct|מקרב/, tags: ['adductors'] },
  { re: /שוקיים|(^|\s)שוק($|\s)|calf|calves/, tags: ['calves'] },
  { re: /האק|hack|סקוואט|squat|לחיצת רגליים|leg press|בולגרי|bulgarian/, tags: ['quads', 'glutes'] },
  { re: /לאנץ|לאנג|lunge|step ?up|עליה לספסל/, tags: ['quads', 'glutes'] },
  { re: /ארבע[- ]?ראשי|leg extension|פשיטת ברכ|quad/, tags: ['quads'] },
  { re: /גב תחתון|אקסטנשן|extension גב|hyperext|back ext|סופרמן/, tags: ['lowerBack', 'glutes'] },
  { re: /בטן|\babs?\b|crunch|כפיפות בטן|אולר|פנגווין|הנפות רגליים|leg raise|plank|פלאנק|wheel|גלגלת/, tags: ['abs'], not: /על הבטן|חתיר|\brow/ },
  { re: /face ?pull|פייס|לכיוון הפנים|rear delt|כתף אחורית|פרפר הפוך|reverse fly|reverse pec/, tags: ['rearDelts', 'upperBack'] },
  { re: /lateral|הנפ(ה|ות) (ל)?צד|צידית|לצד|כתפיים לצד|upright|חתירה אנכית/, tags: ['sideDelts'] },
  { re: /overhead press|\bohp\b|military|לחיצת כתפיים|לחיצת כתף|shoulder press|arnold|ארנולד/, tags: ['frontDelts', 'sideDelts', 'triceps'] },
  { re: /front raise|הנפה (ל)?קדימה/, tags: ['frontDelts'] },
  { re: /מקבילים|\bdips?\b/, tags: ['chest', 'triceps', 'frontDelts'] },
  { re: /close ?grip|אחיזה צרה/, tags: ['triceps', 'chest'] },
  { re: /יד אחורית|טריצפס|tricep|pushdown|push ?down|skull|פשיטת מרפק|french|צרפתי/, tags: ['triceps'] },
  { re: /פרפר|\bfly\b|flye|crossover|קרוסאובר|pec deck|פק דק/, tags: ['chest', 'frontDelts'] },
  { re: /בנץ|bench|לחיצת חזה|chest press|לחיצת פלטה|שכיבות סמיכה|push ?up|חזה/, tags: ['chest', 'frontDelts', 'triceps'] },
  { re: /פולי|pulldown|pull ?down|מתח|pull ?up|chin|רוחב|כנפיים|straight arm|pullover|פולאובר/, tags: ['lats', 'biceps'] },
  { re: /חתיר|\brow\b|rows|t-?bar|דבליו|שכמות|גב[- ]?עומק|shrug|שראג/, tags: ['upperBack', 'lats', 'biceps'] },
  { re: /פטיש|hammer|ברכיאליס|בריכיאליס|brachialis|reverse curl/, tags: ['biceps', 'forearms'] },
  { re: /יד קדמית|ביצפס|bicep|curl|כפיפת מרפק|preacher|כומר/, tags: ['biceps'], not: /leg|רגל|ברכ/ },
  { re: /אמות|forearm|wrist|שורש כף|farmer|הליכת חקלאי|אחיזה/, tags: ['forearms'] },
  { re: /כתפ|כתף|shoulder|delt/, tags: ['frontDelts', 'sideDelts'] },
  { re: /(^|\s)גב($|\s)|back/, tags: ['lats', 'upperBack'], not: /תחתון|lower|ext/ },
  { re: /רגליים|legs?\b/, tags: ['quads', 'glutes', 'hamstrings'], not: /הנפ|raise|curl|כפיפ/ },
];

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[׳'"`’]/g, '')
    .replace(/[-–—_/·]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchRules(text: string): MuscleTag[] {
  const t = norm(text);
  const out: MuscleTag[] = [];
  for (const rule of NAME_RULES) {
    if (!rule.re.test(t)) continue;
    if (rule.not && rule.not.test(t)) continue;
    for (const tag of rule.tags) if (!out.includes(tag)) out.push(tag);
  }
  return out;
}

/**
 * Muscles an exercise trains, primary first. Name wins; the muscle-group label
 * only fills in when the name says nothing ("מכונה 3" under "חזה").
 */
export function inferMuscles(ex: {
  name: string;
  muscles?: MuscleTag[];
  groupName?: string;
}): MuscleTag[] {
  if (ex.muscles && ex.muscles.length > 0) return ex.muscles;
  const fromName = matchRules(ex.name);
  if (fromName.length > 0) return fromName;
  return ex.groupName ? matchRules(ex.groupName) : [];
}

/** Rough equipment class from the name, used only to break ties. */
export type Equipment = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'bodyweight' | 'other';

export function inferEquipment(ex: { name: string; isMachine?: boolean }): Equipment {
  const n = norm(ex.name);
  if (/כבל|cable/.test(n)) return 'cable';
  if (ex.isMachine || /מכונ|machine|סמית|smith|האק|hack|לחיצת רגליים|leg press|פולי|pec deck/.test(n)) return 'machine';
  if (/דמבל|dumbbell|\bdb\b|פטישים/.test(n)) return 'dumbbell';
  if (/מוט|barbell|בנץ|bench|סקוואט|squat|דדליפט|deadlift|\bez\b/.test(n)) return 'barbell';
  if (/מתח|pull ?up|chin|מקבילים|dips?|שכיבות|push ?up|משקל גוף|bodyweight|בלי משקל/.test(n)) return 'bodyweight';
  return 'other';
}

/**
 * Similarity 0–100 between two exercises' muscle profiles.
 * Same primary muscle dominates; shared secondaries add a little; same
 * equipment breaks ties. Two exercises with no known muscles score 0.
 */
export function similarity(
  a: { muscles: MuscleTag[]; equipment: Equipment },
  b: { muscles: MuscleTag[]; equipment: Equipment },
): number {
  if (a.muscles.length === 0 || b.muscles.length === 0) return 0;
  let score = 0;
  if (a.muscles[0] === b.muscles[0]) score += 60;
  else if (b.muscles.includes(a.muscles[0]!)) score += 20;
  else if (a.muscles.includes(b.muscles[0]!)) score += 15;
  const shared = a.muscles.filter((m) => b.muscles.includes(m)).length;
  const union = new Set([...a.muscles, ...b.muscles]).size;
  score += Math.round((shared / union) * 30);
  if (score > 0 && a.equipment === b.equipment) score += 10;
  return Math.min(100, score);
}

// ============================================================================
// Built-in catalog — suggestions for exercises the user does not have yet, and
// the vocabulary of the onboarding plan builder. Hebrew name + English name.
// ============================================================================

export interface CatalogExercise {
  /** Hebrew name, the one stored on the exercise row. */
  name: string;
  /** English name: shown under the Hebrew one and matched by search. */
  nameEn: string;
  muscles: MuscleTag[];
  isMachine?: boolean;
  /** Bar weight in kg for the plate calculator (Olympic bar 20, EZ bar ~10). */
  barWeight?: number;
  repsMin: number;
  repsMax: number;
}

type Opt = { machine?: boolean; bar?: number };

const C = (
  name: string,
  nameEn: string,
  muscles: MuscleTag[],
  repsMin: number,
  repsMax: number,
  opt: Opt | boolean = {},
): CatalogExercise => {
  const o: Opt = typeof opt === 'boolean' ? { machine: opt } : opt;
  return {
    name,
    nameEn,
    muscles,
    repsMin,
    repsMax,
    ...(o.machine ? { isMachine: true } : {}),
    ...(o.bar ? { barWeight: o.bar } : {}),
  };
};

const M = true; // machine / cable stack
const BAR = { bar: 20 };
const EZ = { bar: 10 };

export const EXERCISE_CATALOG: CatalogExercise[] = [
  // Chest
  C('לחיצת חזה במוט', 'Barbell Bench Press', ['chest', 'frontDelts', 'triceps'], 4, 8, BAR),
  C('לחיצת חזה בשיפוע חיובי במוט', 'Incline Barbell Bench Press', ['chest', 'frontDelts', 'triceps'], 6, 10, BAR),
  C('לחיצת חזה בשיפוע שלילי במוט', 'Decline Barbell Bench Press', ['chest', 'triceps', 'frontDelts'], 6, 10, BAR),
  C('לחיצת חזה דמבלים', 'Dumbbell Bench Press', ['chest', 'frontDelts', 'triceps'], 6, 10),
  C('לחיצת חזה בשיפוע דמבל', 'Incline Dumbbell Press', ['chest', 'frontDelts', 'triceps'], 6, 10),
  C('לחיצת חזה במכונה', 'Machine Chest Press', ['chest', 'frontDelts', 'triceps'], 8, 12, M),
  C('לחיצת חזה בשיפוע במכונה', 'Incline Machine Press', ['chest', 'frontDelts', 'triceps'], 8, 12, M),
  C('לחיצת חזה בסמית׳', 'Smith Machine Bench Press', ['chest', 'frontDelts', 'triceps'], 6, 10, M),
  C('פרפר במכונה', 'Pec Deck Fly', ['chest', 'frontDelts'], 10, 15, M),
  C('פרפר דמבלים', 'Dumbbell Fly', ['chest', 'frontDelts'], 10, 15),
  C('קרוסאובר בכבלים', 'Cable Crossover', ['chest', 'frontDelts'], 10, 15),
  C('קרוסאובר מלמטה למעלה', 'Low-to-High Cable Fly', ['chest', 'frontDelts'], 10, 15),
  C('לחיצת פלטה', 'Plate Squeeze Press', ['chest', 'triceps'], 10, 15),
  C('מקבילים', 'Dips', ['chest', 'triceps', 'frontDelts'], 6, 12),
  C('שכיבות סמיכה', 'Push-up', ['chest', 'triceps', 'frontDelts'], 10, 20),
  // Shoulders
  C('לחיצת כתפיים במוט', 'Overhead Press', ['frontDelts', 'sideDelts', 'triceps'], 4, 8, BAR),
  C('לחיצת כתפיים דמבלים', 'Dumbbell Shoulder Press', ['frontDelts', 'sideDelts', 'triceps'], 6, 10),
  C('לחיצת כתפיים במכונה', 'Machine Shoulder Press', ['frontDelts', 'sideDelts', 'triceps'], 8, 12, M),
  C('לחיצת ארנולד', 'Arnold Press', ['frontDelts', 'sideDelts', 'triceps'], 8, 12),
  C('הנפה לצד דמבלים', 'Dumbbell Lateral Raise', ['sideDelts'], 10, 15),
  C('הנפה לצד בשיפוע דמבל', 'Incline Dumbbell Lateral Raise', ['sideDelts'], 10, 15),
  C('הנפה לצד בכבל', 'Cable Lateral Raise', ['sideDelts'], 10, 15),
  C('הנפה לצד במכונה', 'Machine Lateral Raise', ['sideDelts'], 10, 15, M),
  C('חתירה אנכית', 'Upright Row', ['sideDelts', 'upperBack'], 10, 12),
  C('הנפה קדימה דמבלים', 'Dumbbell Front Raise', ['frontDelts'], 10, 15),
  C('הנפה קדימה עם פלטה', 'Plate Front Raise', ['frontDelts'], 10, 15),
  C('פייס פול בכבל', 'Face Pull', ['rearDelts', 'upperBack'], 12, 15),
  C('פרפר הפוך במכונה', 'Reverse Pec Deck', ['rearDelts', 'upperBack'], 10, 15, M),
  C('פרפר הפוך דמבלים', 'Rear Delt Dumbbell Fly', ['rearDelts', 'upperBack'], 12, 15),
  C('שראגים דמבלים', 'Dumbbell Shrug', ['upperBack'], 10, 15),
  // Triceps
  C('פשיטת מרפקים בכבל (פושדאון)', 'Triceps Pushdown', ['triceps'], 8, 12),
  C('פשיטת מרפקים בחבל', 'Rope Pushdown', ['triceps'], 10, 15),
  C('פשיטת מרפקים מעל הראש בכבל', 'Overhead Cable Triceps Extension', ['triceps'], 8, 12),
  C('פשיטת מרפקים מעל הראש דמבל', 'Overhead Dumbbell Triceps Extension', ['triceps'], 8, 12),
  C('לחיצה צרפתית', 'Skull Crusher', ['triceps'], 8, 12, EZ),
  C('קיקבק יד אחורית', 'Triceps Kickback', ['triceps'], 10, 15),
  C('לחיצת חזה באחיזה צרה', 'Close-Grip Bench Press', ['triceps', 'chest'], 6, 10, BAR),
  C('מקבילים במכונה', 'Machine Dips', ['triceps', 'chest'], 8, 12, M),
  C('מקבילים על ספסל', 'Bench Dips', ['triceps', 'chest'], 10, 15),
  // Back
  C('מתח', 'Pull-up', ['lats', 'biceps'], 4, 10),
  C('מתח באחיזה הפוכה', 'Chin-up', ['lats', 'biceps'], 4, 10),
  C('מתח בעזרת מכונה', 'Assisted Pull-up', ['lats', 'biceps'], 6, 12, M),
  C('פולי עליון אחיזה רחבה', 'Wide-Grip Lat Pulldown', ['lats', 'biceps'], 8, 12, M),
  C('פולי עליון אחיזה צרה', 'Close-Grip Lat Pulldown', ['lats', 'biceps'], 8, 12, M),
  C('פולאובר בכבל ידיים ישרות', 'Straight-Arm Pulldown', ['lats'], 10, 15),
  C('חתירה במוט', 'Barbell Row', ['upperBack', 'lats', 'biceps'], 6, 10, BAR),
  C('חתירה בדמבל יד אחת', 'One-Arm Dumbbell Row', ['upperBack', 'lats', 'biceps'], 8, 12),
  C('חתירה בכבל בישיבה', 'Seated Cable Row', ['upperBack', 'lats', 'biceps'], 8, 12),
  C('חתירה במכונה', 'Machine Row', ['upperBack', 'lats', 'biceps'], 8, 12, M),
  C('חתירה במכונה עם תמיכת חזה', 'Chest-Supported Machine Row', ['upperBack', 'lats', 'biceps'], 8, 12, M),
  C('חתירת T-bar', 'T-Bar Row', ['upperBack', 'lats', 'biceps'], 6, 10),
  C('חתירה בשכיבה על ספסל משופע', 'Incline Dumbbell Row', ['upperBack', 'lats', 'biceps'], 8, 12),
  C('דדליפט', 'Deadlift', ['hamstrings', 'glutes', 'lowerBack', 'upperBack'], 3, 6, BAR),
  C('דדליפט סומו', 'Sumo Deadlift', ['glutes', 'hamstrings', 'adductors', 'lowerBack'], 3, 6, BAR),
  C('דדליפט במוט משושה', 'Trap Bar Deadlift', ['quads', 'glutes', 'hamstrings', 'lowerBack'], 4, 8, BAR),
  // Biceps / forearms
  C('כפיפת מרפקים במוט', 'Barbell Curl', ['biceps'], 6, 10, BAR),
  C('כפיפת מרפקים במוט W', 'EZ-Bar Curl', ['biceps'], 8, 12, EZ),
  C('כפיפת מרפקים דמבלים', 'Dumbbell Curl', ['biceps'], 8, 12),
  C('כפיפת מרפקים בכבל', 'Cable Curl', ['biceps'], 10, 15),
  C('כפיפת מרפקים במכונה', 'Machine Biceps Curl', ['biceps'], 8, 12, M),
  C('כפיפת מרפקים על ספסל כומר', 'Preacher Curl', ['biceps'], 8, 12),
  C('כפיפת מרפקים בשיפוע דמבלים', 'Incline Dumbbell Curl', ['biceps'], 8, 12),
  C('כפיפת ריכוז', 'Concentration Curl', ['biceps'], 10, 12),
  C('פטישים דמבלים', 'Hammer Curl', ['biceps', 'forearms'], 8, 12),
  C('פטישים בחבל', 'Rope Hammer Curl', ['biceps', 'forearms'], 10, 15),
  C('כפיפת מרפקים אחיזה הפוכה', 'Reverse Curl', ['forearms', 'biceps'], 10, 15, EZ),
  C('כפיפת שורש כף יד', 'Wrist Curl', ['forearms'], 12, 20),
  // Quads
  C('סקוואט במוט', 'Barbell Back Squat', ['quads', 'glutes'], 4, 8, BAR),
  C('סקוואט קדמי', 'Front Squat', ['quads', 'glutes'], 4, 8, BAR),
  C('סקוואט גביע', 'Goblet Squat', ['quads', 'glutes'], 8, 12),
  C('סקוואט בסמית׳', 'Smith Machine Squat', ['quads', 'glutes'], 6, 10, M),
  C('האק סקוואט במכונה', 'Hack Squat', ['quads', 'glutes'], 6, 10, M),
  C('לחיצת רגליים', 'Leg Press', ['quads', 'glutes'], 8, 12, M),
  C('סקוואט בולגרי', 'Bulgarian Split Squat', ['quads', 'glutes'], 8, 12),
  C('לאנג׳ים עם דמבלים', 'Dumbbell Lunge', ['quads', 'glutes'], 8, 12),
  C('לאנג׳ים בהליכה', 'Walking Lunge', ['quads', 'glutes'], 10, 14),
  C('עליה לספסל', 'Step-up', ['quads', 'glutes'], 8, 12),
  C('פשיטת ברכיים במכונה', 'Leg Extension', ['quads'], 10, 15, M),
  // Hamstrings / glutes
  C('דדליפט רומני (RDL)', 'Romanian Deadlift', ['hamstrings', 'glutes', 'lowerBack'], 6, 10, BAR),
  C('דדליפט רומני דמבלים', 'Dumbbell Romanian Deadlift', ['hamstrings', 'glutes', 'lowerBack'], 8, 12),
  C('גוד מורנינג', 'Good Morning', ['hamstrings', 'glutes', 'lowerBack'], 8, 10, BAR),
  C('כפיפת ברכיים בשכיבה במכונה', 'Lying Leg Curl', ['hamstrings'], 8, 12, M),
  C('כפיפת ברכיים בישיבה במכונה', 'Seated Leg Curl', ['hamstrings'], 8, 12, M),
  C('כפיפת ברכיים בעמידה בכבל', 'Standing Cable Leg Curl', ['hamstrings'], 10, 12),
  C('נורדיק', 'Nordic Curl', ['hamstrings'], 4, 8),
  C('היפ ת׳ראסט', 'Barbell Hip Thrust', ['glutes', 'hamstrings'], 8, 12, BAR),
  C('היפ ת׳ראסט במכונה', 'Machine Hip Thrust', ['glutes', 'hamstrings'], 8, 12, M),
  C('היפ ת׳ראסט רגל אחת', 'Single-Leg Hip Thrust', ['glutes', 'hamstrings'], 8, 12),
  C('גשר ישבן', 'Glute Bridge', ['glutes', 'hamstrings'], 10, 15),
  C('קיקבק ישבן בכבל', 'Cable Glute Kickback', ['glutes'], 10, 15),
  C('מכונת מרחיקים', 'Hip Abduction Machine', ['glutes'], 12, 20, M),
  C('גב תחתון אקסטנשן', 'Back Extension', ['lowerBack', 'glutes', 'hamstrings'], 10, 15),
  C('מכונת מקרבים', 'Hip Adduction Machine', ['adductors'], 10, 15, M),
  // Calves
  C('שוקיים בעמידה במכונה', 'Standing Calf Raise', ['calves'], 10, 15, M),
  C('שוקיים בישיבה במכונה', 'Seated Calf Raise', ['calves'], 12, 15, M),
  C('שוקיים בלחיצת רגליים', 'Leg Press Calf Raise', ['calves'], 12, 15, M),
  C('שוקיים בעמידה עם דמבל', 'Dumbbell Calf Raise', ['calves'], 12, 15),
  // Abs
  C('כפיפות בטן בכבל', 'Cable Crunch', ['abs'], 10, 15),
  C('כפיפות בטן', 'Crunch', ['abs'], 15, 25),
  C('הנפות רגליים בתלייה', 'Hanging Leg Raise', ['abs'], 8, 15),
  C('הנפות ברכיים בתלייה', 'Hanging Knee Raise', ['abs'], 10, 15),
  C('בטן במכונה', 'Machine Crunch', ['abs'], 10, 15, M),
  C('גלגלת בטן', 'Ab Wheel Rollout', ['abs'], 8, 15),
  C('פנגווין (נגיעות בעקבים)', 'Heel Taps', ['abs'], 15, 25),
  C('אולרים', 'V-up', ['abs'], 10, 15),
  C('טוויסט רוסי', 'Russian Twist', ['abs'], 12, 20),
  C('פאלוף פרס', 'Pallof Press', ['abs'], 10, 15),
];

/** Catalog entry by Hebrew name (exact). */
export function catalogEntry(name: string): CatalogExercise | undefined {
  return EXERCISE_CATALOG.find((c) => c.name === name);
}

/** Name comparison that ignores case, punctuation and geresh variants. */
export function sameExerciseName(a: string, b: string): boolean {
  return norm(a) === norm(b);
}

export interface SimilarCandidate<T> {
  item: T;
  score: number;
}

/**
 * Rank candidates by similarity to `target`. Candidates scoring below
 * `minScore` are dropped (they share no meaningful muscle).
 */
export function rankSimilar<T>(
  target: { name: string; muscles?: MuscleTag[]; groupName?: string; isMachine?: boolean },
  candidates: T[],
  describe: (c: T) => { name: string; muscles?: MuscleTag[]; groupName?: string; isMachine?: boolean },
  minScore = 40,
): SimilarCandidate<T>[] {
  const t = { muscles: inferMuscles(target), equipment: inferEquipment(target) };
  return candidates
    .map((item) => {
      const d = describe(item);
      return {
        item,
        score: similarity(t, { muscles: inferMuscles(d), equipment: inferEquipment(d) }),
      };
    })
    .filter((c) => c.score >= minScore)
    .sort((a, b) => b.score - a.score);
}
