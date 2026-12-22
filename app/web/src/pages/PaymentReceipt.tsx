// One payment. The payment gateway sends the browser here when it is done.
// What this page shows comes from PCBB's own record, which only the gateway's
// signed message can change, so opening this address proves nothing by itself.
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PayButton, SimulatedNote } from '../components/payments';
import { Facts } from '../components/supply';
import { Alert, BloodBadge, Button, ButtonLink, Card, PageTitle } from '../components/ui';
import { useAuth } from '../auth';
import { FULL_NAME } from '../lib/brand';
import { rupees } from '../lib/care';
import { formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { t } from '../lib/i18n';
import type { Payment } from '../lib/payments';

function Receipt({ payment }: { payment: Payment }) {
  const rows: [string, ReactNode][] = [
    [t('Receipt number'), <bdi dir="ltr" className="tabular-nums">{payment.receiptNumber}</bdi>],
    [t('Paid on'), formatDateTime(payment.settledAt)],
    [t('Paid by'), <bdi>{`${payment.request.hospital}, ${payment.request.hospitalCity}`}</bdi>],
    [t('Person'), <bdi>{payment.startedBy}</bdi>],
    [t('Card'), t('Test card ending in {digits}', { digits: payment.cardLast4 ?? '' })],
    [t('For request'), <Link to={`/requests/${payment.request.id}`} className="text-blue-800 underline"><bdi dir="ltr">{payment.request.number}</bdi></Link>],
    [t('Blood group'), <BloodBadge group={payment.request.bloodGroup} />],
    [t('Bags'), payment.request.bags],
  ];
  return (
    <>
      {/* When the page is printed, only this goes on paper (see index.css). */}
      <article aria-label={t('Receipt')} className="print-sheet fixed-colours rounded-2xl border border-slate-300 bg-white p-6 sm:p-8">
        <div className="mb-5 flex items-center gap-3 border-b border-slate-200 pb-5">
          <img src="/drop.svg" alt="" className="h-9 w-9" />
          <div>
            <p className="font-display text-lg font-bold">{t(FULL_NAME)}</p>
            <p className="text-sm text-slate-700">{t('Receipt for the processing fee')}</p>
          </div>
        </div>
        <Facts rows={rows} />
        <p className="mt-5 flex items-baseline justify-between gap-4 border-t border-slate-200 pt-5">
          <span className="font-semibold">{t('Total paid')}</span>
          <strong className="font-display text-3xl font-extrabold tabular-nums tracking-tight"><bdi dir="ltr">{rupees(payment.amountRupees)}</bdi></strong>
        </p>
        <p className="mt-4 text-sm text-slate-700">{t('Simulated payment for a university project. No real money was paid, and this is not a real receipt.')}</p>
      </article>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button type="button" onClick={() => window.print()}>{t('Print the receipt')}</Button>
        <ButtonLink to="/payments" variant="secondary">{t('All payments')}</ButtonLink>
      </div>
    </>
  );
}

const TITLES: Record<Payment['status'], () => string> = {
  PAID: () => t('Payment received'),
  FAILED: () => t('Card declined'),
  PENDING: () => t('Waiting for the payment'),
  CANCELLED: () => t('This attempt was closed'),
};

export function PaymentReceipt() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data: payment, error, reload } = useLoad<Payment>(`/payments/${id}`);

  if (error) {
    return (
      <>
        <PageTitle title={t('Payment')} />
        <Alert>{error}</Alert>
        <p className="mt-4">
          <Link to="/payments" className="font-medium text-blue-800 underline">{t('All payments')}</Link>
        </p>
      </>
    );
  }
  if (!payment) return <p className="text-slate-600">{t('Loading…')}</p>;

  const again = user?.role === 'HOSPITAL_STAFF' && (
    <PayButton requestId={payment.request.id} label={t('Pay {amount}', { amount: rupees(payment.amountRupees) })} />
  );
  return (
    <div className="max-w-2xl">
      <PageTitle title={TITLES[payment.status]()} tabTitle={t('Payment')} />
      {payment.status === 'PAID' ? (
        <Receipt payment={payment} />
      ) : (
        <div className="space-y-6">
          <SimulatedNote />
          {payment.status === 'FAILED' && (
            <Card>
              <p className="mb-4" role="status">{t('The card ending in {digits} was declined, so nothing was paid. You can try again with another test card.', { digits: payment.cardLast4 ?? '' })}</p>
              {again}
            </Card>
          )}
          {payment.status === 'PENDING' && (
            <Card>
              <p className="mb-4" role="status">{t('PCBB has not heard from the payment gateway yet. If you have just paid, check again in a moment.')}</p>
              <div className="flex flex-wrap gap-3">
                <Button type="button" onClick={reload}>{t('Check again')}</Button>
                <ButtonLink to="/payments" variant="secondary">{t('All payments')}</ButtonLink>
              </div>
            </Card>
          )}
          {payment.status === 'CANCELLED' && (
            <Card>
              <p className="mb-4" role="status">{t('Nothing was paid with it. The request shows whether the fee is still open.')}</p>
              <ButtonLink to={`/requests/${payment.request.id}`}>{t('Open the request')}</ButtonLink>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
