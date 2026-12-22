// The first screen after signing in. It shows each role its own work: what
// is waiting for them, and how much blood there is.
import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, BLOOD_GROUPS, errorMessage, type AccountInfo, type RequestCounts, type StockSummary } from '../api';
import { canReadDonors, canRegisterDonors, canRemoveBags, canRequestBlood, canSeeRequests, canSeeStock, canTestBags, useAuth } from '../auth';
import { MyCare } from '../components/DonorCare';
import { DonationTable, DonorFacts, EligibilityNote } from '../components/DonorRecord';
import { StockGrid } from '../components/supply';
import { Alert, ButtonLink, Card, PageTitle } from '../components/ui';
import { isPartnerShop } from '../lib/care';
import { useLoad } from '../lib/hooks';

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
      {/* A free ride to donate, and the thank-you gift after. */}
      <MyCare />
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

/** One number that links to the list behind it. `alert` marks work that should not wait. */
function Tile({ to, count, label, note, alert = false }: { to: string; count: number; label: string; note?: string; alert?: boolean }) {
  const urgent = alert && count > 0;
  return (
    <li>
      <Link
        to={to}
        className={`block h-full rounded-xl border bg-white p-4 hover:border-brand-600 ${urgent ? 'border-red-300 border-l-4 border-l-red-700' : 'border-slate-200'}`}
      >
        <span className={`block text-3xl font-bold tabular-nums ${urgent ? 'text-red-800' : count > 0 ? 'text-slate-900' : 'text-slate-500'}`}>{count}</span>
        <span className="mt-1 block text-sm font-medium text-slate-800">{label}</span>
        {note && <span className={`mt-0.5 block text-sm ${urgent ? 'font-semibold text-red-800' : 'text-slate-600'}`}>{note}</span>}
      </Link>
    </li>
  );
}

export function Dashboard() {
  const { user } = useAuth();
  const role = user?.role;
  const showDonors = role ? canReadDonors(role) : false;
  const showStock = role ? canSeeStock(role) : false;
  const showRequests = role ? canSeeRequests(role) : false;
  const isHospital = role ? canRequestBlood(role) : false;

  const stats = useLoad<Stats>(showDonors ? '/donors/stats' : null);
  const stock = useLoad<StockSummary>(showStock || isHospital ? '/stock/summary' : null);
  const requests = useLoad<RequestCounts>(showRequests ? '/requests/summary' : null);

  if (!user || !role) return null;
  // A partner shop has one screen: its till.
  if (isPartnerShop(role)) return <Navigate to="/gifts/till" replace />;
  const totals = stock.data?.totals;
  const counts = requests.data;
  const error = stats.error || stock.error || requests.error;

  return (
    <>
      <PageTitle title={`Welcome, ${user.fullName}`} tabTitle={role === 'DONOR' ? 'My record' : 'Dashboard'}>
        {canRegisterDonors(role) && <ButtonLink to="/donors/new">Register a donor</ButtonLink>}
        {isHospital && <ButtonLink to="/requests/new">Request blood</ButtonLink>}
      </PageTitle>

      {role === 'DONOR' && <MyRecord />}
      {error && <Alert>{error}</Alert>}

      <div className="space-y-8">
        {/* A hospital: where its own requests are. */}
        {isHospital && counts && (
          <section aria-labelledby="my-requests">
            <h2 id="my-requests" className="mb-3 text-lg font-semibold">
              Your hospital's requests
            </h2>
            <ul className="grid gap-3 sm:grid-cols-3">
              <Tile to="/requests" count={counts.pending} label="Waiting for the blood bank" />
              <Tile to="/requests" count={counts.approved} label="Approved, being prepared" />
              <Tile to="/requests" count={counts.dispatched} label="On the way to you" note={counts.dispatched > 0 ? 'Confirm when the blood arrives' : undefined} alert />
            </ul>
          </section>
        )}

        {/* The blood bank, the lab and auditors: what is waiting to be done. */}
        {showStock && (counts || totals) && (
          <section aria-labelledby="to-do">
            <h2 id="to-do" className="mb-3 text-lg font-semibold">
              Needs attention
            </h2>
            <ul className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {counts && (
                <>
                  <Tile
                    to="/requests?view=waiting"
                    count={counts.pending}
                    label="Requests waiting for a decision"
                    note={counts.emergencies > 0 ? `${counts.emergencies} ${counts.emergencies === 1 ? 'emergency' : 'emergencies'}` : undefined}
                    alert={counts.emergencies > 0}
                  />
                  <Tile to="/requests" count={counts.approved} label="Approved requests to send out" />
                </>
              )}
              {totals && (
                <>
                  <Tile to="/stock?view=awaiting-tests" count={totals.awaitingTests} label="Bags waiting for tests" note={canTestBags(role) && totals.awaitingTests > 0 ? 'Your work' : undefined} />
                  <Tile to="/stock?view=expiring" count={totals.expiringSoon} label="Bags to use first" note={`${stock.data!.rules.expiryWarningDays} days or fewer left`} />
                  <Tile to="/stock?view=expired" count={totals.expired} label="Expired bags to remove" note={canRemoveBags(role) && totals.expired > 0 ? 'Still on the shelf' : undefined} alert />
                </>
              )}
            </ul>
          </section>
        )}

        {stock.data && (
          <section aria-labelledby="stock-title">
            <h2 id="stock-title" className="mb-1 text-lg font-semibold">
              {isHospital ? 'In stock at the blood bank' : 'Blood in stock'}{' '}
              {totals && <span className="font-normal text-slate-600">({totals.available} usable bags)</span>}
            </h2>
            <p className="mb-3 text-sm text-slate-600">Tested bags that are in date and not promised to a patient.</p>
            <StockGrid
              groups={stock.data.groups}
              linkFor={
                showStock
                  ? (group) => (
                      <Link to={`/stock?view=available&bloodGroup=${encodeURIComponent(group)}`} className="absolute inset-0 rounded-xl">
                        <span className="sr-only">Show the {group} bags in stock</span>
                      </Link>
                    )
                  : undefined
              }
            />
          </section>
        )}

        {showDonors && stats.data && (
          <section aria-labelledby="donor-stats">
            <h2 id="donor-stats" className="mb-3 text-lg font-semibold">
              Registered donors by blood group <span className="font-normal text-slate-600">({stats.data.total} in total)</span>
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
                      {stats.data!.byBloodGroup[group]} {stats.data!.byBloodGroup[group] === 1 ? 'donor' : 'donors'}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            {stats.data.notKnown > 0 && (
              <p className="mt-3 text-sm text-slate-700">
                {stats.data.notKnown} more {stats.data.notKnown === 1 ? 'person has' : 'people have'} no blood group on record yet.
                It is added with their first donation.
              </p>
            )}
          </section>
        )}
      </div>
    </>
  );
}
