import type { ReactNode } from 'react';

/**
 * A switch rather than a checkbox: the track is a recessed groove and the knob
 * rides on it, which is the same lit/carved logic the rest of the app uses. The
 * real <input> stays in the DOM (screen-reader only) so the label still names it.
 */
export function ToggleRow({
  title,
  sub,
  checked,
  disabled = false,
  onChange,
}: {
  title: string;
  sub?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label
      className={`flex min-h-[56px] items-center gap-3 px-3 py-2.5 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}
    >
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        {sub && <span className="block text-2xs text-fg-dim mt-0.5">{sub}</span>}
      </span>
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden
        className="relative h-7 w-12 shrink-0 field rounded-full transition-colors duration-150
                   peer-checked:bg-accent peer-checked:border-accent
                   peer-focus-visible:ring-2 peer-focus-visible:ring-accent-ring
                   peer-checked:[&>span]:start-[1.375rem] peer-checked:[&>span]:bg-ink-950"
      >
        <span className="absolute top-1/2 -translate-y-1/2 start-1 h-5 w-5 rounded-full bg-fg-dim transition-[inset-inline-start,background-color] duration-150" />
      </span>
    </label>
  );
}
