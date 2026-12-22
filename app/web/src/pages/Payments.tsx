// The simulated processing fees: what is still to be paid, and the receipts.
// A hospital sees its own and pays here. The blood bank, the auditor and the
// administrator see every hospital's, and cannot pay.
import { Link, useSearchParams } from 'react-router-dom';
import { PayButton, SimulatedNote } from '../components/payments';
import { Pager } from '../components/supply';
import { Alert, BloodBadge, PageTitle } from '../components/ui';
import { rupees } from '../lib/care';
import { ltr } from '../lib/compatibility';
import { bags, formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { t } from '../lib/i18n';
import type { PaymentsOverview } from '../lib/payments';

export function Payments() {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const { data, error } = useLoad<PaymentsOverview>(`/payments?page=${page}`);

  return (
    <>
      <PageTitle title={t('Payments')} />
      <div className="space-y-8">
        <SimulatedNote />
        {error && <Alert>{error}</Alert>}
        {!data && !error && <p className="text-slate-600">{t('Loading…')}</p>}
        {data && (
          <>
            <section aria-labelledby="due-title">
              <h2 id="due-title" className="text-lg font-semibold">{t('To pay')}</h2>
              <p className="mb-3 mt-1 max-w-3xl text-sm text-slate-700">
                {t('The blood is free. After delivery a hospital pays a processing fee of {amount} for each bag, for testing, storing and moving it.', { amount: rupees(data.feePerBagRupees) })}
              </p>
              {data.dueCount === 0 ? (
                <p className="rounded-xl border border-slate-200 bg-white p-5 text-slate-700">{t('Nothing to pay. Every delivered request is settled.')}</p>
              ) : (
                <>
                  <p className="mb-2 text-sm font-medium" role="status">
                    {data.dueCount === 1
                      ? t('1 delivered request, {amount} in total.', { amount: rupees(data.dueRupees) })
                      : t('{n} delivered requests, {amount} in total.', { n: data.dueCount, amount: rupees(data.dueRupees) })}
                  </p>
                  <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                    {data.due.map((fee) => (
                      <li key={fee.requestId} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
                        <div className="min-w-0 flex-1 basis-56">
                          <Link to={`/requests/${fee.requestId}`} className="font-medium tabular-nums text-blue-800 underline">
                            <bdi dir="ltr">{fee.number}</bdi>
                          </Link>
                          {!data.canPay && <span className="block text-sm"><bdi>{`${fee.hospital}, ${fee.hospitalCity}`}</bdi></span>}
                          <span className="mt-1 flex items-center gap-2 text-sm text-slate-700">
                            <BloodBadge group={fee.bloodGroup} /> {bags(fee.bags)}
                          </span>
                        </div>
                        <span className="text-lg font-bold tabular-nums"><bdi dir="ltr">{rupees(fee.amountRupees)}</bdi></span>
                        {data.canPay && (
                          <div>
                            <PayButton requestId={fee.requestId} label={t('Pay')} name={t('Pay for request {number}', { number: ltr(fee.number) })} />
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>

            <div>
              <h2 id="receipts-title" className="text-lg font-semibold">{t('Receipts')}</h2>
              {data.receipts.total === 0 ? (
                <p className="mt-3 rounded-xl border border-slate-200 bg-white p-5 text-slate-700">{t('No receipts yet.')}</p>
              ) : (
                <>
                  <p className="mb-3 mt-1 text-sm text-slate-700">
                    {data.receipts.total === 1
                      ? t('1 payment, {amount} in total.', { amount: rupees(data.paidRupees) })
                      : t('{n} payments, {amount} in total.', { n: data.receipts.total, amount: rupees(data.paidRupees) })}
                  </p>
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white" tabIndex={0} role="region" aria-labelledby="receipts-title">
                    <table className="w-full text-start text-sm">
                      <thead className="bg-slate-100 text-slate-700">
                        <tr>
                          <th scope="col" className="px-4 py-3">{t('Receipt')}</th>
                          <th scope="col" className="px-4 py-3">{t('Request')}</th>
                          {!data.canPay && <th scope="col" className="px-4 py-3">{t('Hospital')}</th>}
                          <th scope="col" className="px-4 py-3">{t('Paid on')}</th>
                          <th scope="col" className="px-4 py-3">{t('Amount')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.receipts.items.map((payment) => (
                          <tr key={payment.id} className="border-t border-slate-200">
                            <td className="whitespace-nowrap px-4 py-3">
                              <Link to={`/payments/${payment.id}`} className="font-medium tabular-nums text-blue-800 underline">
                                <bdi dir="ltr">{payment.receiptNumber}</bdi>
                              </Link>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 tabular-nums"><bdi dir="ltr">{payment.request.number}</bdi></td>
                            {!data.canPay && <td className="px-4 py-3"><bdi>{payment.request.hospital}</bdi></td>}
                            <td className="whitespace-nowrap px-4 py-3">{formatDateTime(payment.settledAt)}</td>
                            <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums"><bdi dir="ltr">{rupees(payment.amountRupees)}</bdi></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pager page={page} total={data.receipts.total} pageSize={data.receipts.pageSize} onChange={(next) => setParams({ page: String(next) })} />
                </>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
