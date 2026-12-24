import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useLocation, useNavigate } from 'react-router-dom';
import { db } from '@/db/db';
import { draftHasWork } from '@/db/queries';
import { Modal } from '@/components/Modal';
import { updateSettings } from '@/hooks/useSettings';
import { isNativeApp } from '@/native/platform';
import island from '@/assets/whats-new/island.webp';
import expanded from '@/assets/whats-new/expanded.webp';
import lockScreen from '@/assets/whats-new/lock-screen.webp';
import rpe from '@/assets/whats-new/rpe.webp';
import { WHATS_NEW_ID, shouldShowWhatsNew } from './whatsNew';

/** Pictures come from the iPhone simulator (`ios/ActivityCheck`) and the app itself. */
const NEWS = [
  {
    image: island,
    alt: 'ספירת המנוחה באי הדינמי',
    title: 'המנוחה באי הדינמי',
    text: 'הספירה נשארת למעלה גם כשעוברים לאפליקציה אחרת. בעשר השניות האחרונות הטבעת מתמלאת בירוק.',
  },
  {
    image: expanded,
    alt: 'האי הדינמי פתוח, עם הסט הבא וכפתור סיימתי',
    title: 'לחיצה ארוכה על האי',
    text: 'הסט הבא, מה עשית בפעם הקודמת, שינוי חזרות או משקל, וסימון הסט בלי לפתוח את האפליקציה.',
  },
  {
    image: lockScreen,
    alt: 'האימון במסך הנעילה, בזמן מנוחה',
    title: 'גם במסך הנעילה',
    text: 'אותם כפתורים, ואפשר גם לקצר, להאריך או לדלג על המנוחה. עובד גם באייפון בלי אי דינמי.',
  },
  {
    image: rpe,
    alt: 'חלונית דירוג המאמץ',
    title: 'כמה קשה היה?',
    text: 'אחרי הסט האחרון בכל תרגיל נפתחת שאלה קצרה. התשובה עוזרת לאלגוריתם לדייק מתי להעלות או להוריד משקל וחזרות באימון הבא. אפשר תמיד לדלג.',
  },
] as const;

/** The news itself. Shown by the gate, and again from Settings → עזרה. */
function WhatsNewModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      placement="center"
      title={<span className="block pb-3">מה חדש</span>}
      footer={
        <button type="button" className="btn-primary" onClick={onClose}>
          הבנתי
        </button>
      }
    >
      <ul className="space-y-5">
        {NEWS.map((n) => (
          <li key={n.title}>
            <img src={n.image} alt={n.alt} className="w-full rounded-2xl" />
            <h3 className="mt-2 text-sm font-bold">{n.title}</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">{n.text}</p>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/** Opens the news once after an update; `/whats-new` shows it on demand. */
export function WhatsNewGate() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const settings = useLiveQuery(() => db.settings.get('singleton'), []);
  const workoutOpen = useLiveQuery(async () => (await db.workoutDrafts.toArray()).some(draftHasWork), []);
  // Closing must not wait for the database.
  const [closed, setClosed] = useState(false);
  const replay = pathname === '/whats-new';
  const due = !closed && shouldShowWhatsNew(settings, { native: isNativeApp(), pathname, workoutOpen });

  const close = () => {
    if (replay) {
      navigate('/settings', { replace: true });
      return;
    }
    setClosed(true);
    void updateSettings({ whatsNewSeen: WHATS_NEW_ID });
  };

  return <WhatsNewModal open={replay || due} onClose={close} />;
}
