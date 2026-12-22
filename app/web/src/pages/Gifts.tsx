// Thank-you gifts. A donor sees their own, with the code that collects each
// one and the shops to collect it at. The blood bank sees every donor's
// gifts and whether they were collected, and never a code.
import { rich, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Gift as GiftIcon, Store } from 'lucide-react';
import { useAuth } from '../auth';
import { GiftChip, SimulatedShops } from '../components/care';
import { FilterLinks, Pager } from '../components/supply';
import { Alert, Button, PageTitle } from '../components/ui';
import { days, rupees, type Gift, type GiftCounts, type GiftList } from '../lib/care';
import { formatDate, formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';

// ----------------------------------------------------------------- A donor

/**
 * One gift that is waiting. The code stays hidden until it is asked for: it
 * works like cash, and the screen may be seen by someone standing nearby.
 */
function ReadyGift({ gift }: { gift: Gift }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(gift.code ?? '');
      setCopied(true);
    } catch {
      // Browsers only allow copying on secure (https) pages. The code can still be read out.
      setCopied(false);
    }
  }

  return (
    <li className="overflow-hidden rounded-2xl border border-slate-200 bg-white sm:flex">
      <div className="on-dark flex items-center gap-4 bg-brand-700 px-6 py-5 text-white sm:w-64 sm:flex-col sm:items-start sm:justify-center">
        <GiftIcon className="h-9 w-9 shrink-0" aria-hidden="true" />
        <div>
          <p className="text-xl font-bold leading-tight">{t(gift.label)}</p>
          <p className="text-brand-100">{t('Worth {amount}', { amount: ltr(rupees(gift.valueRupees)) })}</p>
        </div>
      </div>
      <div className="flex-1 p-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <GiftChip state={gift.state} />
          <span className="text-sm text-slate-700">
            {rich('Collect by {date}', { date: <strong>{formatDate(gift.expiresOn)}</strong> })}
            {gift.daysLeft !== null && ` (${gift.daysLeft === 0 ? t('last day today') : t('{days} left', { days: days(gift.daysLeft) })})`}
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {t('Gift {number}, issued on {date}.', { number: ltr(gift.number), date: formatDate(gift.issuedAt) })}
        </p>

        {shown && gift.code ? (
          <div className="mt-4 rounded-xl border-2 border-dashed border-slate-400 bg-slate-50 p-4">
            <p className="text-sm font-medium text-slate-700">{t('Your gift code')}</p>
            {/* The code breaks only at its dashes, so a narrow phone never splits a group in two. */}
            <p className="my-1 select-all font-mono text-xl font-bold tracking-wider sm:text-2xl" data-testid="gift-code">
              {gift.code.split('-').map((part, index, all) => (
                <span key={index} className="inline-block">
                  {part}
                  {index < all.length - 1 ? '-' : ''}
                </span>
              ))}
            </p>
            <p className="text-sm text-slate-700">{t('Show or read this code to the shop. It works once.')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={copy}>
                {copied ? t('Copied ✓') : t('Copy code')}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setShown(false)}>
                {t('Hide code')}
              </Button>
            </div>
            <p className="sr-only" role="status">
              {copied ? t('Gift code copied') : ''}
            </p>
          </div>
        ) : (
          <div className="mt-4">
            <Button type="button" onClick={() => setShown(true)} aria-label={t('Show my code for gift {number}', { number: gift.number })}>
              {t('Show my code')}
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

function MyGifts() {
  const { data, error } = useLoad<GiftList>('/gifts?pageSize=50');
  if (error) return <Alert>{error}</Alert>;
  if (!data) return <p className="text-slate-600">{t('Loading your gifts…')}</p>;
  const ready = data.items.filter((gift) => gift.state === 'READY');
  const earlier = data.items.filter((gift) => gift.state !== 'READY');

  return (
    <div className="space-y-10">
      {ready.length > 0 ? (
        <ul className="space-y-4" aria-label={t('Gifts ready to collect')}>
          {ready.map((gift) => (
            <ReadyGift key={gift.id} gift={gift} />
          ))}
        </ul>
      ) : (
        <section aria-labelledby="no-gift" className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 id="no-gift" className="text-xl font-bold">
            {t('No gift waiting right now')}
          </h2>
          <p className="mt-1 max-w-2xl text-slate-700">
            {t('Each time you donate, a {gift} worth {amount} is put aside for you. You collect it at a partner fruit shop within {n} days.', {
              gift: t(data.gift.label).toLowerCase(),
              amount: ltr(rupees(data.gift.valueRupees)),
              n: data.gift.validDays,
            })}
          </p>
        </section>
      )}

      {data.shops.length > 0 && (
        <section aria-labelledby="where">
          <h2 id="where" className="text-lg font-semibold">
            {t('Where to collect')}
          </h2>
          <p className="mb-3 text-sm text-slate-700">{t('Any of these shops. Bring your code. The shop is not told who you are.')}</p>
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {data.shops.map((shop) => (
              <li key={shop.id} className="flex items-start gap-3 py-3">
                <Store className="mt-0.5 h-5 w-5 shrink-0 text-slate-600" aria-hidden="true" />
                <div>
                  <p className="font-medium"><bdi>{shop.name}</bdi></p>
                  <p className="text-sm text-slate-700"><bdi>{shop.address}</bdi></p>
                </div>
              </li>
            ))}
          </ul>
          <SimulatedShops className="mt-3" />
        </section>
      )}

      {earlier.length > 0 && (
        <section aria-labelledby="earlier-gifts">
          <h2 id="earlier-gifts" className="mb-3 text-lg font-semibold">
            {t('Earlier gifts')}
          </h2>
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {earlier.map((gift) => (
              <li key={gift.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
                <div>
                  <p className="font-medium">{t(gift.label)}</p>
                  <p className="text-sm text-slate-700">
                    {gift.state === 'COLLECTED'
                      ? gift.collectedAtShop
                        ? t('Collected on {date} at {shop}', { date: formatDate(gift.collectedAt), shop: ltr(gift.collectedAtShop) })
                        : t('Collected on {date}', { date: formatDate(gift.collectedAt) })
                      : t('Not collected. It ran out on {date}', { date: formatDate(gift.expiresOn) })}
                  </p>
                </div>
                <GiftChip state={gift.state} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// ---------------------------------------------------------- The blood bank

const VIEWS = ['all', 'ready', 'collected', 'expired'] as const;
type View = (typeof VIEWS)[number];

function AllGifts() {
  const [params, setParams] = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'all';
  const page = Number(params.get('page') ?? 1);
  const list = useLoad<GiftList>(`/gifts?view=${view}&page=${page}`);
  const counts = useLoad<GiftCounts>('/gifts/summary');
  const empty: Record<View, string> = {
    all: t('No gifts have been issued yet. One is issued with each donation.'),
    ready: t('No gift is waiting to be collected.'),
    collected: t('No gift has been collected yet.'),
    expired: t('No gift has run out uncollected.'),
  };

  return (
    <>
      {counts.data && (
        <dl className="mb-6 flex flex-wrap gap-x-12 gap-y-4">
          {(
            [
              [t('Waiting to be collected'), String(counts.data.ready)],
              [t('Collected this month'), String(counts.data.collectedThisMonth)],
              [t('Worth, this month'), rupees(counts.data.valueThisMonthRupees)],
              [t('Partner shops'), String(counts.data.shops)],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-slate-600">{label}</dt>
              <dd className="text-3xl font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <FilterLinks
        label={t('Which gifts to show')}
        options={[
          { value: 'all', label: t('All') },
          { value: 'ready', label: t('Waiting'), count: counts.data?.ready },
          { value: 'collected', label: t('Collected'), count: counts.data?.collected },
          { value: 'expired', label: t('Expired'), count: counts.data?.expired },
        ]}
        current={view}
        onChange={(value) => setParams(value === 'all' ? {} : { view: value })}
      />
      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total === 1 ? t('1 gift.') : t('{n} gifts.', { n: list.data.total })}
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">{t('Gift')}</th>
                    <th scope="col" className="px-4 py-3">{t('Donor')}</th>
                    <th scope="col" className="px-4 py-3">{t('Issued')}</th>
                    <th scope="col" className="px-4 py-3">{t('Collect by')}</th>
                    <th scope="col" className="px-4 py-3">{t('Status')}</th>
                    <th scope="col" className="px-4 py-3">{t('Collected')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((gift) => (
                    <tr key={gift.id} className="border-t border-slate-200 align-top">
                      <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums">{gift.number}</td>
                      <td className="px-4 py-3">
                        {gift.donor ? (
                          <Link to={`/donors/${gift.donor.id}`} className="text-blue-800 underline">
                            {gift.donor.fullName}
                          </Link>
                        ) : (
                          '–'
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{formatDate(gift.issuedAt)}</td>
                      <td className="whitespace-nowrap px-4 py-3">{formatDate(gift.expiresOn)}</td>
                      <td className="px-4 py-3">
                        <GiftChip state={gift.state} />
                      </td>
                      <td className="px-4 py-3">
                        {gift.collectedAt ? (
                          <>
                            {formatDateTime(gift.collectedAt)}
                            <span className="block text-xs text-slate-600">{gift.collectedAtShop}</span>
                          </>
                        ) : (
                          '–'
                        )}
                      </td>
                    </tr>
                  ))}
                  {list.data.items.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-600">
                        {empty[view]}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pager
              page={page}
              total={list.data.total}
              pageSize={list.data.pageSize}
              onChange={(next) => setParams({ ...(view === 'all' ? {} : { view }), page: String(next) })}
            />
            <SimulatedShops className="mt-4" />
          </>
        )}
      </div>
    </>
  );
}

export function Gifts() {
  const { user } = useAuth();
  if (!user) return null;
  const isDonor = user.role === 'DONOR';
  return (
    <>
      <PageTitle title={t('Thank-you gifts')} />
      <p className="-mt-3 mb-6 max-w-3xl text-slate-700">
        {isDonor
          ? t('A small thank-you after every donation, to collect at a partner fruit shop.')
          : t('One gift is issued with each donation. The donor collects it at a partner fruit shop with a code that only the donor and the shop ever see.')}
      </p>
      {isDonor ? <MyGifts /> : <AllGifts />}
    </>
  );
}
