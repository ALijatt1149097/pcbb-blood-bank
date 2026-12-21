import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, BLOOD_GROUPS, ROLE_LABELS } from '../api';
import { canReadDonors, canRegisterDonors, useAuth } from '../auth';
import { Alert, PageTitle } from '../components/ui';

interface Stats {
  total: number;
  byBloodGroup: Record<string, number>;
}

export function Dashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const showDonors = user ? canReadDonors(user.role) : false;

  useEffect(() => {
    if (!showDonors) return;
    api<Stats>('/donors/stats')
      .then(setStats)
      .catch((e) => setError(e.message));
  }, [showDonors]);

  if (!user) return null;

  return (
    <>
      <PageTitle title={`Welcome, ${user.fullName}`}>
        {canRegisterDonors(user.role) && (
          <Link
            to="/donors/new"
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Register a donor
          </Link>
        )}
      </PageTitle>

      {!showDonors && (
        <Alert kind="info">
          You are signed in as {ROLE_LABELS[user.role]}. Your screens (blood requests, appointments) are being built
          next.
        </Alert>
      )}
      {error && <Alert>{error}</Alert>}

      {showDonors && stats && (
        <section aria-labelledby="donor-stats">
          <h2 id="donor-stats" className="mb-3 text-lg font-semibold">
            Registered donors by blood group <span className="font-normal text-slate-600">({stats.total} in total)</span>
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {BLOOD_GROUPS.map((group) => (
              <li key={group}>
                <Link
                  to={`/donors?bloodGroup=${encodeURIComponent(group)}`}
                  className="block rounded-xl border border-slate-200 bg-white p-4 hover:border-brand-600"
                >
                  <div className="text-2xl font-bold text-brand-700">{group}</div>
                  <div className="mt-1 text-sm text-slate-700">
                    {stats.byBloodGroup[group]} {stats.byBloodGroup[group] === 1 ? 'donor' : 'donors'}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
