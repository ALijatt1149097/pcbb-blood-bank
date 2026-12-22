// The sun and moon button: switches the whole site between its light and
// its dark look. The rule for which look shows is in lib/theme.ts.
import { Moon, Sun } from 'lucide-react';
import { tc } from '../lib/i18n';
import { chooseTheme, useTheme } from '../lib/theme';

/** `withWords` shows the name beside the picture, for a row in a menu. Without it the button is the picture alone. */
export function ThemeSwitch({ className = '', withWords = false }: { className?: string; withWords?: boolean }) {
  const theme = useTheme();
  const other = theme === 'dark' ? 'light' : 'dark';
  // The picture shows what you get, and the name says it in words for
  // screen readers and as a tip under the mouse.
  const name = other === 'dark' ? tc('Switch to dark mode') : tc('Switch to light mode');
  const Icon = other === 'dark' ? Moon : Sun;
  return (
    <button
      type="button"
      onClick={() => chooseTheme(other)}
      title={withWords ? undefined : name}
      className={`theme-switch relative inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 text-sm font-semibold text-slate-800 hover:bg-slate-100 ${withWords ? 'px-3' : 'w-11'} ${className}`}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
      <span className={withWords ? '' : 'sr-only'}>{name}</span>
    </button>
  );
}
