import type { ClaudeEstimateModel } from '@/types';
import { EstimateError, type EstimateInput, type Estimator, type RawEstimate } from './estimate';

/**
 * Fallback estimator: the owner's own Claude API key (chosen 2026-12-07 for
 * when Apple Intelligence can't run). The call goes straight from the device
 * to api.anthropic.com — no server of ours. Only the meal's text and photos
 * are sent, never training data or anything else from the app.
 */

export const DEFAULT_CLAUDE_MODEL: ClaudeEstimateModel = 'claude-opus-5-5';

export const CLAUDE_MODEL_LABEL: Record<ClaudeEstimateModel, string> = {
  'claude-opus-5-5': 'Claude Opus 5.5 — מדויק יותר',
  'claude-haiku-5-5': 'Claude Haiku 5.5 — זול ומהיר',
};

const SYSTEM = [
  'You estimate the nutrition of one meal from a short description (usually Hebrew) and optional photos.',
  'Assume typical Israeli home and restaurant portions when amounts are not given.',
  'Return totals for the whole meal: kcal, protein, carbohydrate and fat in grams.',
  'List the foods you counted with the amount you assumed, item names in Hebrew.',
  'confidence: high when amounts are stated or clearly visible, low when you had to guess most portions.',
  'If the input contains no food at all, return zeros for every number and an empty items list.',
].join(' ');

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'kcal', 'proteinG', 'carbsG', 'fatG', 'confidence'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'amount'],
        properties: { name: { type: 'string' }, amount: { type: 'string' } },
      },
    },
    kcal: { type: 'number' },
    proteinG: { type: 'number' },
    carbsG: { type: 'number' },
    fatG: { type: 'number' },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
  },
} as const;

/** `data:image/jpeg;base64,…` → its base64 part, or null for anything else. */
function jpegBase64(dataUrl: string): string | null {
  const m = /^data:image\/jpeg;base64,(.+)$/.exec(dataUrl);
  return m ? m[1] : null;
}

export function buildUserText(input: EstimateInput): string {
  const lines = [`What I ate: ${input.description.trim() || '(see photo)'}`];
  if (input.notes.trim()) lines.push(`Notes: ${input.notes.trim()}`);
  return lines.join('\n');
}

/**
 * Map an API failure to something the person can act on. Read from the
 * error's HTTP status, so the SDK can stay out of the main bundle (it is
 * loaded on the first estimate only).
 */
export function friendlyError(err: unknown): EstimateError {
  if (err instanceof EstimateError) return err;
  const status = typeof err === 'object' && err !== null && 'status' in err ? (err as { status: unknown }).status : null;
  if (status === 401 || status === 403) {
    return new EstimateError('מפתח Claude לא תקין — בדקו אותו בהגדרות', 'failed');
  }
  if (status === 402) {
    return new EstimateError('אין יתרה בחשבון Claude — אפשר להטעין ב-console.anthropic.com', 'failed');
  }
  if (status === 429 || status === 529) {
    return new EstimateError('Claude עמוס כרגע או שנגמרה המכסה בחשבון — נסו שוב בעוד רגע', 'failed');
  }
  if (typeof status !== 'number') {
    return new EstimateError('אין חיבור ל-Claude — בדקו את האינטרנט ונסו שוב', 'failed');
  }
  return new EstimateError('ההערכה דרך Claude נכשלה — נסו שוב', 'failed');
}

export function makeClaudeEstimator(
  getConfig: () => Promise<{ apiKey?: string; model?: ClaudeEstimateModel }>,
): Estimator {
  return {
    id: 'ai-claude',
    available: async () => Boolean((await getConfig()).apiKey?.trim()),
    run: async (input): Promise<RawEstimate> => {
      const { apiKey, model = DEFAULT_CLAUDE_MODEL } = await getConfig();
      if (!apiKey) throw new EstimateError('מפתח Claude לא הוגדר', 'failed');
      // The key is the user's own and lives only on this device; a browser
      // call is the point (no server), hence dangerouslyAllowBrowser.
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      const client = new Anthropic({ apiKey: apiKey.trim(), dangerouslyAllowBrowser: true, maxRetries: 1 });
      const images = input.photos
        .map(jpegBase64)
        .filter((b): b is string => b !== null)
        .slice(0, 4)
        .map((data) => ({
          type: 'image' as const,
          source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data },
        }));
      try {
        const res = await client.beta.messages.create({
          model,
          max_tokens: 4096,
          system: SYSTEM,
          betas: ['server-side-fallback-2026-07-01'],
          // If the model declines, the server retries on its default fallback.
          fallbacks: 'default',
          output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
          messages: [{ role: 'user', content: [...images, { type: 'text', text: buildUserText(input) }] }],
        });
        if (res.stop_reason === 'refusal') {
          throw new EstimateError('Claude סירב להעריך את הארוחה הזאת', 'failed');
        }
        const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new EstimateError('התשובה מ-Claude נקטעה — נסו שוב', 'invalid');
        }
        if (typeof parsed !== 'object' || parsed === null) {
          throw new EstimateError('התשובה מ-Claude לא תקינה', 'invalid');
        }
        return { ...(parsed as RawEstimate), model: res.model || model };
      } catch (err) {
        throw friendlyError(err);
      }
    },
  };
}
