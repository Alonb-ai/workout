import { NavLink } from 'react-router-dom';
import { cn } from '@/utils/cn';

/**
 * Meals and supplements share the "תזונה" tab. This recessed switch sits at
 * the top of both screens; it is a pair of links (not state) so the back
 * button and a reload both land where the user was.
 */
export function DailyTabs() {
  const tabs = [
    { to: '/nutrition', label: 'ארוחות' },
    { to: '/supplements', label: 'תוספים' },
  ];
  return (
    <nav aria-label="ארוחות או תוספים" className="field mb-3 grid grid-cols-2 gap-1 p-1">
      {tabs.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          replace
          className={({ isActive }) =>
            cn(
              'flex min-h-10 items-center justify-center rounded-xl text-sm font-semibold transition-colors duration-150',
              isActive ? 'card-flat text-fg' : 'text-fg-dim hover:text-fg',
            )
          }
        >
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
