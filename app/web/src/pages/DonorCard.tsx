// A donor's digital card: a QR code to show at the donation desk.
//
// The card is meant to be held up in a waiting room, so it shows only what
// the donor would not mind a stranger reading: name, blood group, city and
// level. The code itself holds no personal data at all (see
// app/api/src/lib/donorCard.ts).
import { rich, t } from '../lib/i18n';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Printer, RefreshCw } from 'lucide-react';
import { api, errorMessage, type DonorCardInfo } from '../api';
import { QrCode } from '../components/QrCode';
import { Alert, Button, Card, PageTitle } from '../components/ui';
import { FULL_NAME } from '../lib/brand';
import { formatDate, formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';

export function DonorCard() {
  const card = useLoad<DonorCardInfo>('/card');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [replaced, setReplaced] = useState(false);

  async function replace() {
    setBusy(true);
    setError('');
    try {
      card.put(await api<DonorCardInfo>('/card/replace', { method: 'POST' }));
      setReplaced(true);
      setConfirming(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const data = card.data;
  return (
    <>
      <PageTitle title={t('My donor card')} />
      {card.error && <Alert>{card.error}</Alert>}
      {!data && !card.error && <p className="text-slate-600">{t('Loading your card…')}</p>}
      {data && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <div>
            {/* The card itself. When the page is printed, only this goes on paper (see index.css). */}
            <article className="print-sheet fixed-colours overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm" aria-label={t('Donor card')}>
              <header className="flex items-center gap-3 bg-brand-700 px-5 py-4 text-white">
                <img src="/drop.svg" alt="" className="h-9 w-9 rounded-full bg-white p-1" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-white">{FULL_NAME}</p>
                  <p className="font-display text-xl font-bold">{t('Donor card')}</p>
                </div>
              </header>
              <div className="px-5 py-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm text-slate-600">{t('Name')}</p>
                    <p className="break-words font-display text-2xl font-bold leading-tight"><bdi>{data.holder.fullName}</bdi></p>
                  </div>
                  <div className="shrink-0 text-end">
                    <p className="text-sm text-slate-600">{t('Blood group')}</p>
                    <p className="font-display text-4xl font-extrabold leading-none text-brand-700" dir="ltr">{data.holder.bloodGroup ?? '–'}</p>
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-slate-600">{t('City')}</dt>
                    <dd className="font-semibold"><bdi>{data.holder.city}</bdi></dd>
                  </div>
                  <div>
                    <dt className="text-slate-600">{t('Donor since')}</dt>
                    <dd className="font-semibold tabular-nums">{data.holder.donorSince}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-600">{t('Level')}</dt>
                    <dd className="font-semibold">{data.holder.level ? t(data.holder.level) : '–'}</dd>
                  </div>
                </dl>
                {/* Large, black on white, with a white edge: what a scanner needs, also on a dim phone. */}
                <div className="mt-5 rounded-xl border border-slate-200 bg-white p-2">
                  <QrCode value={data.code} label={t('The code of your donor card, for the staff at the donation desk to scan')} className="mx-auto block h-auto w-full max-w-72" />
                </div>
                <p className="mt-3 text-center text-sm text-slate-600">
                  {rich('Card {number}, issued {date}', { number: <bdi className="font-medium tabular-nums text-slate-800">{data.reference}</bdi>, date: formatDate(data.issuedAt) })}
                </p>
              </div>
            </article>
            <p className="mt-3 text-sm text-slate-700">
              {data.lastScannedAt ? t('Last scanned at a desk: {when}.', { when: formatDateTime(data.lastScannedAt) }) : t('This card has not been scanned yet.')}
            </p>
          </div>

          <div className="space-y-6">
            <div role="status">{replaced && <Alert kind="success">{t('This is your new card. The old one no longer works.')}</Alert>}</div>
            <Card title={t('How to use it')}>
              <ol className="list-decimal space-y-1 ps-5 text-slate-700">
                <li>{t('Open this page on your phone when you arrive, and turn the screen brightness up.')}</li>
                <li>{t('Hold the code up to the scanner at the desk.')}</li>
                <li>{t('The staff see your record and check you in. Keep your CNIC card with you: they may ask for it.')}</li>
              </ol>
              <div className="mt-4 flex flex-wrap gap-3">
                <Button type="button" variant="secondary" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  {t('Print the card')}
                </Button>
                <Link to="/appointments" className="inline-flex min-h-11 items-center font-medium text-blue-800 underline">
                  {t('My appointments')}
                </Link>
              </div>
            </Card>

            <Card title={t('What is in the code')}>
              <p className="text-slate-700">
                {rich('A card number and a signature, and nothing else. Your name, CNIC and blood group are {not} inside it. Someone who photographs the code, or scans it with their own phone, learns nothing about you. Only signed-in blood bank staff can look the card up, and every look-up is written to a log.', {
                  not: <strong>{t('not')}</strong>,
                })}
              </p>
            </Card>

            <Card title={t('Lost your phone, or shared a picture of the card?')}>
              <p className="text-slate-700">{t('Get a new card. The old code stops working straight away.')}</p>
              {error && (
                <div className="mt-3">
                  <Alert>{error}</Alert>
                </div>
              )}
              {confirming ? (
                <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4" role="group" aria-label={t('Replace your card?')}>
                  <p className="font-semibold text-amber-950">{t('Replace your card?')}</p>
                  <p className="mt-1 text-sm text-amber-950">{t('A printed copy or a screenshot of the card you have now will be refused at the desk.')}</p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <Button type="button" onClick={replace} disabled={busy}>
                      {busy ? t('Making your new card…') : t('Yes, give me a new card')}
                    </Button>
                    <Button type="button" variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>
                      {t('Keep this card')}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-4">
                  <Button type="button" variant="secondary" onClick={() => setConfirming(true)}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    {t('Get a new card')}
                  </Button>
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
