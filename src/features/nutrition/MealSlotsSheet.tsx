import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Modal } from '@/components/Modal';
import { IconChevronDown, IconChevronUp, IconPlus, IconTrash } from '@/components/Icon';
import { InlineConfirm } from '@/components/InlineConfirm';
import { toast } from '@/store/toast';
import { db } from '@/db/db';
import type { MealSlot } from '@/types';
import { bySlotOrder, isLiveSlot } from './nutrition';
import { addMealSlot, moveMealSlot, removeMealSlot, updateMealSlot } from './mealStore';

const MAX_NAME = 30;

/**
 * The user's own list of meals. Edits are written as they are typed (a name is
 * only refused when empty); removing a meal with history archives it, so past
 * days keep showing what was eaten.
 */
export function MealSlotsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const slots = useLiveQuery(async () => (await db.mealSlots.toArray()).filter(isLiveSlot).sort(bySlotOrder), []);
  const [newName, setNewName] = useState('');
  const [newTime, setNewTime] = useState('');
  // A second tap while the first add is still writing (or right after, before the
  // list refreshed) used to show "already exists" / "give it a name" over a meal
  // that had just been added. Ignore taps until the add settles.
  const adding = useRef(false);
  const added = useRef({ name: '', at: 0 });

  const onAdd = async () => {
    if (adding.current) return;
    const name = newName.trim();
    // Second tap of a double tap: the form is already cleared, or still shows the
    // name that was just added.
    const justAdded = Date.now() - added.current.at < 1000;
    if (justAdded && (!name || name === added.current.name)) return;
    if (!name) {
      toast.error('תנו שם לארוחה');
      return;
    }
    if ((slots ?? []).some((s) => s.name.trim() === name)) {
      toast.error('כבר יש ארוחה בשם הזה');
      return;
    }
    adding.current = true;
    try {
      await addMealSlot(name, newTime || undefined);
      setNewName('');
      setNewTime('');
      toast.success('הארוחה נוספה');
      added.current = { name, at: Date.now() };
    } finally {
      adding.current = false;
    }
  };

  const onRemove = async (s: MealSlot) => {
    const res = await removeMealSlot(s.id);
    toast.info(res === 'archived' ? 'הוסרה מהרשימה · ההיסטוריה נשמרה' : 'הארוחה הוסרה');
  };

  const list = slots ?? [];

  return (
    <Modal open={open} onClose={onClose} title="ניהול ארוחות">
      <div className="space-y-4">
        {list.length === 0 ? (
          <p className="text-sm text-fg-muted">אין ארוחות ברשימה. הוסיפו את הראשונה למטה.</p>
        ) : (
          <ul className="card divide-y divide-line-muted overflow-hidden">
            {list.map((s, i) => (
              <SlotRow
                key={s.id}
                slot={s}
                first={i === 0}
                last={i === list.length - 1}
                taken={list.filter((o) => o.id !== s.id).map((o) => o.name.trim())}
                onRemove={() => onRemove(s)}
              />
            ))}
          </ul>
        )}

        <div className="card-flat space-y-2 p-3">
          <p className="eyebrow">ארוחה חדשה</p>
          <div className="flex gap-2">
            <input
              className="input min-w-0 flex-1 text-sm"
              placeholder="למשל: נשנוש, אחרי אימון"
              value={newName}
              maxLength={MAX_NAME}
              onChange={(e) => setNewName(e.target.value)}
              aria-label="שם ארוחה חדשה"
            />
            <input
              type="time"
              className="input w-36 text-sm"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              aria-label="שעה לארוחה חדשה"
            />
          </div>
          <button type="button" className="btn-primary w-full" onClick={onAdd}>
            <IconPlus size={16} /> הוסף ארוחה
          </button>
        </div>
      </div>
    </Modal>
  );
}

function SlotRow({
  slot,
  first,
  last,
  taken,
  onRemove,
}: {
  slot: MealSlot;
  first: boolean;
  last: boolean;
  taken: string[];
  onRemove: () => void;
}) {
  const [name, setName] = useState(slot.name);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const onName = (v: string) => {
    setName(v);
    const t = v.trim();
    if (!t) {
      setError('שם לא יכול להיות ריק');
      return;
    }
    if (taken.includes(t)) {
      setError('כבר יש ארוחה בשם הזה');
      return;
    }
    setError(null);
    void updateMealSlot(slot.id, { name: t, time: slot.time });
  };

  if (asking) {
    return (
      <li className="p-3">
        <InlineConfirm
          question={`להסיר את "${slot.name}"? ימים שכבר נרשמו נשמרים.`}
          confirmLabel="הסר"
          destructive
          onConfirm={onRemove}
          onCancel={() => setAsking(false)}
        />
      </li>
    );
  }

  return (
    <li className="px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          className="input w-full text-sm"
          value={name}
          maxLength={MAX_NAME}
          onChange={(e) => onName(e.target.value)}
          aria-label={`שם הארוחה ${slot.name}`}
        />
        <input
          type="time"
          className="input me-auto w-36 text-sm"
          value={slot.time ?? ''}
          onChange={(e) => void updateMealSlot(slot.id, { name: slot.name, time: e.target.value || undefined })}
          aria-label={`שעה: ${slot.name}`}
        />
        <button
          type="button"
          className="btn-icon disabled:opacity-25"
          disabled={first}
          onClick={() => void moveMealSlot(slot.id, -1)}
          aria-label={`הזז למעלה: ${slot.name}`}
        >
          <IconChevronUp size={18} />
        </button>
        <button
          type="button"
          className="btn-icon disabled:opacity-25"
          disabled={last}
          onClick={() => void moveMealSlot(slot.id, 1)}
          aria-label={`הזז למטה: ${slot.name}`}
        >
          <IconChevronDown size={18} />
        </button>
        <button
          type="button"
          className="btn-icon text-fg-ghost hover:text-bad"
          onClick={() => setAsking(true)}
          aria-label={`הסר: ${slot.name}`}
        >
          <IconTrash size={16} />
        </button>
      </div>
      {error && <p className="mt-1 text-2xs text-bad">{error}</p>}
    </li>
  );
}
