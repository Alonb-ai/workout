import { useEffect, useState } from 'react';
import { Section } from '@/components/Section';
import { useSettings, updateSettings } from '@/hooks/useSettings';
import { toast } from '@/store/toast';
import { appleIntelligenceStatus } from '@/native/nutritionEstimator';
import { CLAUDE_MODEL_LABEL, DEFAULT_CLAUDE_MODEL, makeClaudeEstimator } from '@/features/nutrition/claudeEstimator';
import { EstimateError, estimateMeal } from '@/features/nutrition/estimate';
import type { ClaudeEstimateModel } from '@/types';
import { AI_PROXY_URL } from '@/features/nutrition/proxyEstimator';

const APPLE_REASON: Record<string, string> = {
  deviceNotEligible: 'המכשיר הזה לא תומך ב-Apple Intelligence',
  appleIntelligenceNotEnabled: 'Apple Intelligence כבוי — מפעילים ב"הגדרות" של האייפון',
  modelNotReady: 'המודל של Apple עדיין יורד למכשיר — נסו שוב מאוחר יותר',
  unsupportedOS: 'דורש iOS 26 ומעלה',
  unsupported: 'לא זמין בגרסה הזו של האפליקציה',
};

/**
 * Where meal estimates come from: Apple Intelligence on the phone, else the
 * owner's own Claude API key. The key is stored on this device only and is
 * stripped from every backup (`backup.ts`).
 */
export function AiEstimateSettings() {
  const settings = useSettings();
  const [apple, setApple] = useState<{ available: boolean; reason: string } | null | undefined>(undefined);
  const [keyDraft, setKeyDraft] = useState('');
  const [testing, setTesting] = useState(false);
  const hasKey = Boolean(settings.claudeApiKey);
  const model = settings.claudeModel ?? DEFAULT_CLAUDE_MODEL;

  useEffect(() => {
    let alive = true;
    void appleIntelligenceStatus().then((s) => alive && setApple(s));
    return () => {
      alive = false;
    };
  }, []);

  const appleLine =
    apple === undefined
      ? 'בודק…'
      : apple === null
        ? 'זמין רק באפליקציית האייפון'
        : apple.available
          ? 'פעיל — ההערכה נעשית על המכשיר, בחינם'
          : (APPLE_REASON[apple.reason] ?? 'לא זמין במכשיר הזה');

  const saveKey = async () => {
    const k = keyDraft.trim();
    if (!k) return;
    if (!k.startsWith('sk-ant-')) {
      toast.error('זה לא נראה כמו מפתח Claude (מתחיל ב-sk-ant-)');
      return;
    }
    await updateSettings({ claudeApiKey: k });
    setKeyDraft('');
    toast.success('המפתח נשמר במכשיר הזה');
  };

  const removeKey = async () => {
    await updateSettings({ claudeApiKey: undefined });
    toast.info('המפתח נמחק מהמכשיר');
  };

  const test = async () => {
    setTesting(true);
    try {
      const claude = makeClaudeEstimator(async () => ({ apiKey: settings.claudeApiKey, model }));
      const est = await estimateMeal({ description: 'ביצה קשה אחת', notes: '', photos: [] }, [claude]);
      toast.success(`המפתח עובד · ביצה קשה ≈ ${est.values.kcal} קק״ל, ${est.values.proteinG} ג׳ חלבון`);
    } catch (err) {
      toast.error(err instanceof EstimateError ? err.message : 'הבדיקה נכשלה');
    } finally {
      setTesting(false);
    }
  };

  return (
    <Section
      title="הערכה תזונתית (AI)"
      description={`לחצן ״חשב ערכים״ בארוחה. קודם Apple Intelligence, ואם הוא לא זמין — Claude${
        AI_PROXY_URL ? ' דרך השירות של Iron Track (מספר הערכות מוגבל ביום), או עם מפתח משלך' : ' עם המפתח שלך'
      }.`}
    >
      <div className="card space-y-4 p-3">
        <div>
          <p className="text-sm font-medium">Apple Intelligence</p>
          <p className="mt-0.5 text-2xs text-fg-dim" data-testid="apple-status">
            {appleLine}
          </p>
        </div>

        <div>
          <p className="text-sm font-medium">Claude (גיבוי)</p>
          <p className="mt-0.5 text-2xs text-fg-dim">
            {hasKey
              ? 'מפתח שמור במכשיר הזה.'
              : AI_PROXY_URL
                ? 'לא חובה: בלי מפתח ההערכה עוברת דרך השירות של Iron Track. מפתח משלך (מ-console.anthropic.com) מסיר את המגבלה היומית.'
                : 'אין מפתח. יוצרים מפתח ב-console.anthropic.com ומדביקים כאן.'}{' '}
            המפתח לא נכלל בקובץ הגיבוי. עם מפתח משלך, כל הערכה עולה סנטים בודדים ונגבית מהחשבון שלך ב-Anthropic. נשלחים רק התיאור, ההערות
            והתמונות של הארוחה.
          </p>
          {hasKey ? (
            <div className="mt-2 flex gap-2">
              <button type="button" className="btn-ghost flex-1" onClick={() => void test()} disabled={testing}>
                {testing ? 'בודק…' : 'בדוק מפתח'}
              </button>
              <button type="button" className="btn-ghost text-fg-ghost hover:text-bad" onClick={() => void removeKey()}>
                מחק מפתח
              </button>
            </div>
          ) : (
            <div className="mt-2 flex gap-2">
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                dir="ltr"
                className="input min-w-0 flex-1 font-mono text-xs"
                placeholder="sk-ant-…"
                aria-label="מפתח Claude API"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
              />
              <button type="button" className="btn-primary" onClick={() => void saveKey()} disabled={!keyDraft.trim()}>
                שמור
              </button>
            </div>
          )}
          <label className="mt-3 block">
            <span className="eyebrow mb-1 block">מודל</span>
            <select
              className="input text-sm"
              aria-label="מודל Claude"
              value={model}
              onChange={(e) => void updateSettings({ claudeModel: e.target.value as ClaudeEstimateModel })}
            >
              {(Object.keys(CLAUDE_MODEL_LABEL) as ClaudeEstimateModel[]).map((m) => (
                <option key={m} value={m}>
                  {CLAUDE_MODEL_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </Section>
  );
}
