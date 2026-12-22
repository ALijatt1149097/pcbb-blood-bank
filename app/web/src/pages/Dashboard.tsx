import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, BLOOD_GROUPS, errorMessage, ROLE_LABELS, type AccountInfo } from '../api';
import { canReadDonors, canRegisterDonors, useAuth } from '../auth';
import { DonationTable, DonorFacts, EligibilityNote } from '../components/DonorRecord';
import { Alert, ButtonLink, Card, PageTitle } from '../components/ui';

interface Stats {
  total: number;
  byBloodGroup: Record<string, number>;
  notKnown: number;
}

/** What a donor sees: their own record, taken from their CNIC, and their donations. */
function MyRecord() {
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<AccountInfo>('/account')
      .then(setInfo)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!info) return <p className="text-slate-600">Loading your record…</p>;
  if (!info.donor) {
    return <Alert kind="info">There is no donor record linked to this account yet.</Alert>;
  }
  return (
    <div className="space-y-6">
      <EligibilityNote donor={info.donor} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card title="Your donor record">
          <DonorFacts donor={info.donor} />
          <p className="mt-4 text-sm text-slate-600">
            Something wrong? Your mobile number can be changed under{' '}
            <Link to="/account" className="font-medium text-blue-800 underline">
              My account
            </Link>
            . For anything else, ask the blood bank staff.
          </p>
        </Card>
        <Card title={`Your donations (${info.donations.length})`}>
          <DonationTable donations={info.donations} />
        </Card>
      </div>
    </div>
  );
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
      <PageTitle title={`Welcome, ${user.fullName}`} tabTitle={user.role === 'DONOR' ? 'My record' : 'Dashboard'}>
        {canRegisterDonors(user.role) && <ButtonLink to="/donors/new">Register a donor</ButtonLink>}
      </PageTitle>

      {user.role === 'DONOR' && <MyRecord />}

      {!showDonors && user.role !== 'DONOR' && (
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
          {stats.notKnown > 0 && (
            <p className="mt-3 text-sm text-slate-700">
              {stats.notKnown} more {stats.notKnown === 1 ? 'person has' : 'people have'} no blood group on record yet.
              It is added with their first donation.
            </p>
          )}
        </section>
      )}
    </>
  );
}
