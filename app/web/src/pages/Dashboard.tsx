// The first screen after signing in. It shows each role its own work: what
// is waiting for them, and how much blood there is.
import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, BLOOD_GROUPS, errorMessage, type AccountInfo, type RequestCounts, type StockSummary } from '../api';
import { canReadDonors, canRegisterDonors, canRemoveBags, canRequestBlood, canSeeRequests, canSeeStock, canTestBags, useAuth } from '../auth';
import { MyCare } from '../components/DonorCare';
import { DonationTable, DonorFacts, EligibilityNote } from '../components/DonorRecord';
import { AppealsNote } from '../components/appeals';
import { DonorInboxNote, MatchingTiles } from '../components/matching';
import { GroupBars, StockGrid } from '../components/supply';
import { Alert, ButtonLink, Card, Figure, Figures, PageTitle } from '../components/ui';
import { isPartnerShop } from '../lib/care';
import { DonorShortcuts } from '../components/visits';
import { ForecastNotice } from '../components/ForecastNotice';
import { useLoad } from '../lib/hooks';
import { rich, t } from '../lib/i18n';
import { canSeeForecast } from '../lib/outreach';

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
  if (!info) return <p className="text-slate-600">{t('Loading your record…')}</p>;
  if (!info.donor) {
    return <Alert kind="info">{t('There is no donor record linked to this account yet.')}</Alert>;
  }
  return (
    <div className="space-y-6">
      <EligibilityNote donor={info.donor} plain />
      {/* A free ride to donate, and the thank-you gift after. */}
      <MyCare />
      <DonorShortcuts />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card title={t('Your donor record')}>
          <DonorFacts donor={info.donor} />
          <p className="mt-4 text-sm text-slate-600">
            {rich('Something wrong? Your mobile number can be changed under {link}. For anything else, ask the blood bank staff.', {
              link: (
                <Link to="/account" className="font-medium text-blue-800 underline">
                  {t('My account')}
                </Link>
              ),
            })}
          </p>
        </Card>
        <Card title={t('Your donations ({n})', { n: info.donations.length })}>
          <DonationTable donations={info.donations} />
        </Card>
      </div>
    </div>
  );
}

const sectionTitle = 'font-display text-xl font-bold tracking-tight text-slate-950';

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
      <PageTitle title={t('Welcome, {name}', { name: user.fullName })} tabTitle={role === 'DONOR' ? t('My record') : t('Dashboard')}>
        {canRegisterDonors(role) && <ButtonLink to="/donors/new">{t('Register a donor')}</ButtonLink>}
        {isHospital && <ButtonLink to="/requests/new">{t('Request blood')}</ButtonLink>}
      </PageTitle>

      {canSeeForecast(role) && <ForecastNotice />}
      {role === 'DONOR' ? (
        // Everything waiting for a donor's answer, as the lines of one panel. With nothing waiting the panel is not drawn.
        <div className="mb-6 divide-y divide-slate-200 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200 empty:hidden">
          <AppealsNote row />
          <DonorInboxNote />
        </div>
      ) : (
        <AppealsNote />
      )}
      {role === 'DONOR' && <MyRecord />}
      {error && <Alert>{error}</Alert>}

      <div className="space-y-8">
        {/* A hospital: where its own requests are. */}
        {isHospital && counts && (
          <section aria-labelledby="my-requests">
            <h2 id="my-requests" className={`mb-3 ${sectionTitle}`}>
              {t("Your hospital's requests")}
            </h2>
            <Figures wide={3}>
              <Figure to="/requests" count={counts.pending} label={t('Waiting for the blood bank')} />
              <Figure to="/requests" count={counts.approved} label={t('Approved, being prepared')} />
              <Figure to="/requests" count={counts.dispatched} label={t('On the way to you')} note={counts.dispatched > 0 ? t('Confirm when the blood arrives') : undefined} alert />
            </Figures>
          </section>
        )}

        {/* The blood bank, the lab and auditors: what is waiting to be done. */}
        {showStock && (counts || totals) && (
          <section aria-labelledby="to-do">
            <h2 id="to-do" className={`mb-3 ${sectionTitle}`}>
              {t('Needs attention')}
            </h2>
            <Figures wide={5}>
              {counts && (
                <>
                  <Figure
                    to="/requests?view=waiting"
                    count={counts.pending}
                    label={t('Requests waiting for a decision')}
                    note={counts.emergencies > 0 ? (counts.emergencies === 1 ? t('1 emergency') : t('{n} emergencies', { n: counts.emergencies })) : undefined}
                    alert={counts.emergencies > 0}
                  />
                  <Figure to="/requests" count={counts.approved} label={t('Approved requests to send out')} />
                </>
              )}
              {totals && (
                <>
                  <Figure to="/stock?view=awaiting-tests" count={totals.awaitingTests} label={t('Bags waiting for tests')} note={canTestBags(role) && totals.awaitingTests > 0 ? t('Your work') : undefined} />
                  <Figure to="/stock?view=expiring" count={totals.expiringSoon} label={t('Bags to use first')} note={t('{n} days or fewer left', { n: stock.data!.rules.expiryWarningDays })} />
                  <Figure to="/stock?view=expired" count={totals.expired} label={t('Expired bags to remove')} note={canRemoveBags(role) && totals.expired > 0 ? t('Still on the shelf') : undefined} alert />
                </>
              )}
            </Figures>
          </section>
        )}

        {/* Open donor alerts and the thalassaemia patients who need attention. */}
        {role !== 'DONOR' && <MatchingTiles role={role} />}

        {/* Stock and donors by blood group sit side by side on a large screen: two lists of bars, one panel each. */}
        <div className={`grid grid-cols-1 gap-8 ${stock.data && showDonors && stats.data ? 'lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : ''}`}>
          {stock.data && (
            <section aria-labelledby="stock-title">
              <h2 id="stock-title" className={`mb-1 ${sectionTitle}`}>
                {isHospital ? t('In stock at the blood bank') : t('Blood in stock')}{' '}
                {totals && <span className="font-sans text-base font-normal tracking-normal text-slate-600">({totals.available === 1 ? t('1 usable bag') : t('{n} usable bags', { n: totals.available })})</span>}
              </h2>
              <p className="mb-3 text-sm text-slate-600">{t('Tested bags that are in date and not promised to a patient.')}</p>
              <StockGrid
                groups={stock.data.groups}
                linkFor={
                  showStock
                    ? (group) => (
                        <Link to={`/stock?view=available&bloodGroup=${encodeURIComponent(group)}`} className="absolute inset-0 rounded-lg">
                          <span className="sr-only">{t('Show the {group} bags in stock', { group })}</span>
                        </Link>
                      )
                    : undefined
                }
              />
            </section>
          )}

          {showDonors && stats.data && (
            <section aria-labelledby="donor-stats">
              <h2 id="donor-stats" className={`mb-1 ${sectionTitle}`}>
                {t('Registered donors')} <span className="font-sans text-base font-normal tracking-normal text-slate-600">({t('{n} in total', { n: stats.data.total })})</span>
              </h2>
              <p className="mb-3 text-sm text-slate-600">{t('By blood group. Choose a group to see its donors.')}</p>
              <GroupBars
                quiet
                rows={BLOOD_GROUPS.map((group) => {
                  const count = stats.data!.byBloodGroup[group] ?? 0;
                  return {
                    group,
                    count,
                    unit: count === 1 ? t('donor') : t('donors'),
                    link: (
                      <Link to={`/donors?bloodGroup=${encodeURIComponent(group)}`} className="absolute inset-0 rounded-lg">
                        <span className="sr-only">{t('Show the {group} donors', { group })}</span>
                      </Link>
                    ),
                  };
                })}
              />
              {stats.data.notKnown > 0 && (
                <p className="mt-3 text-sm text-slate-700">
                  {stats.data.notKnown === 1
                    ? t('1 more person has no blood group on record yet.')
                    : t('{n} more people have no blood group on record yet.', { n: stats.data.notKnown })}{' '}
                  {t('It is added with their first donation.')}
                </p>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
