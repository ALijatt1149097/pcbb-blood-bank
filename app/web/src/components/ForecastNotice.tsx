// One line at the top of the dashboard for the people who look after the
// stock: which blood groups are short, or about to be, with the way to the
// full forecast. It says nothing when nothing is wrong.
import { Link } from 'react-router-dom';
import { TrendingDown } from 'lucide-react';
import { useLoad } from '../lib/hooks';
import { ltr } from '../lib/compatibility';
import { t } from '../lib/i18n';
import type { Forecast } from '../lib/outreach';

export function ForecastNotice() {
  const { data } = useLoad<Forecast>('/forecast');
  if (!data) return null;
  const short = data.groups.filter((group) => group.status === 'OUT' || group.status === 'LOW').map((group) => group.bloodGroup);
  const soon = data.groups.filter((group) => group.status === 'WARNING').map((group) => group.bloodGroup);
  if (short.length + soon.length === 0) return null;
  return (
    <p className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 border-s-4 border-amber-600 bg-amber-50 py-2 ps-4 pe-3 text-amber-950" role="status">
      <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        <strong className="font-semibold">{t('Shortage forecast:')}</strong>
        {short.length > 0 && ` ${short.length === 1 ? t('{groups} is low now.', { groups: ltr(short.join(', ')) }) : t('{groups} are low now.', { groups: ltr(short.join(', ')) })}`}
        {soon.length > 0 &&
          ` ${
            soon.length === 1
              ? t('{groups} is expected to run low within {n} days.', { groups: ltr(soon.join(', ')), n: data.rules.warningDays })
              : t('{groups} are expected to run low within {n} days.', { groups: ltr(soon.join(', ')), n: data.rules.warningDays })
          }`}
      </span>
      <Link to="/forecast" className="font-semibold underline">
        {t('Open the forecast')}
      </Link>
    </p>
  );
}
