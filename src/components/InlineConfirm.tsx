/**
 * A question asked in place, for use INSIDE a sheet: a dialog on top of a sheet
 * hides what is being asked about. Outside a sheet use `confirmDialog`.
 */
export function InlineConfirm({
  question,
  confirmLabel,
  cancelLabel = 'ביטול',
  destructive = false,
  onConfirm,
  onCancel,
}: {
  question: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div role="group" aria-label={question} className="space-y-2">
      <p className="text-sm">{question}</p>
      <div className="flex gap-2">
        <button type="button" className="btn-ghost flex-1" onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className={destructive ? 'btn flex-1 bg-bad text-ink-950 hover:bg-bad/90' : 'btn-primary flex-1'}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}
