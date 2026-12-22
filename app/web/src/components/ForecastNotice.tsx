// One line at the top of the dashboard for the people who look after the
// stock: which blood groups are short, or about to be, with the way to the
// full forecast. It says nothing when nothing is wrong.
import { Link } from 'react-router-dom';
import { TrendingDown } from 'lucide-react';
import { useLoad } from '../lib/hooks';
import type { Forecast } from '../lib/outreach';

export function ForecastNotice() {
  const { data } = useLoad<Forecast>('/forecast');
  if (!data) return null;
  const short = data.groups.filter((group) => group.status === 'OUT' || group.status === 'LOW').map((group) => group.bloodGroup);
  const soon = data.groups.filter((group) => group.status === 'WARNING').map((group) => group.bloodGroup);
  if (short.length + soon.length === 0) return null;
  return (
    <p className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 border-l-4 border-amber-600 bg-amber-50 py-2 pl-4 pr-3 text-amber-950" role="status">
      <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        <strong className="font-semibold">Shortage forecast:</strong>
        {short.length > 0 && ` ${short.join(', ')} ${short.length === 1 ? 'is' : 'are'} low now.`}
        {soon.length > 0 && ` ${soon.join(', ')} ${soon.length === 1 ? 'is' : 'are'} expected to run low within ${data.rules.warningDays} days.`}
      </span>
      <Link to="/forecast" className="font-semibold underline">
        Open the forecast
      </Link>
    </p>
  );
}
