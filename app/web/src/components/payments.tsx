// The pieces of the simulated payment that more than one screen uses.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { rupees } from '../lib/care';
import { t } from '../lib/i18n';
import { Alert, Button, Card, type ButtonVariant } from './ui';

/** Said on every payment screen, so that nobody takes the money for real. */
export function SimulatedNote() {
  return <Alert kind="info">{t('This payment is simulated. No real money moves, and only test cards work.')}</Alert>;
}

/**
 * Asks for a payment page and takes the browser there. The card is typed on
 * the payment gateway's page: this app never sees it.
 */
export function PayButton({ requestId, label, name, variant = 'primary' }: { requestId: string; label: string; name?: string; variant?: ButtonVariant }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Coming back with the browser's Back button can bring this screen back
  // exactly as it was left, with the button still busy.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => event.persisted && setBusy(false);
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  async function pay() {
    setError('');
    setBusy(true);
    try {
      const { checkoutPath } = await api<{ checkoutPath: string }>('/payments', { method: 'POST', body: { requestId } });
      window.location.assign(checkoutPath);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" variant={variant} disabled={busy} onClick={pay} aria-label={name}>
        {busy ? t('Opening the payment page…') : label}
      </Button>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
    </>
  );
}

/** On the page of a delivered request: what it costs, and whether that is settled. */
export function FeeCard({ requestId, fee, canPay }: { requestId: string; fee: { amountRupees: number; paymentId: string | null }; canPay: boolean }) {
  return (
    <Card title={t('Processing fee')}>
      <p className="font-display text-3xl font-extrabold tabular-nums tracking-tight">
        <bdi dir="ltr">{rupees(fee.amountRupees)}</bdi>
      </p>
      <p className="mt-1 text-sm text-slate-700">{t('The blood is free. The fee stands for testing, storing and moving the bags. It is simulated: no real money moves.')}</p>
      <div className="mt-4">
        {fee.paymentId ? (
          <p className="text-sm">
            <strong>{t('Paid.')}</strong>{' '}
            <Link to={`/payments/${fee.paymentId}`} className="font-medium text-blue-800 underline">
              {t('See the receipt')}
            </Link>
          </p>
        ) : canPay ? (
          <PayButton requestId={requestId} label={t('Pay {amount}', { amount: rupees(fee.amountRupees) })} />
        ) : (
          <p className="text-sm font-medium">{t('The hospital has not paid yet.')}</p>
        )}
      </div>
    </Card>
  );
}
