// The till of a partner fruit shop: type a donor's gift code, see that it is
// good, hand the gift over, confirm.
//
// Two steps on purpose. Checking a code changes nothing, so a typing mistake
// costs nothing. Only "Gift handed over" uses the code up.
import { useState, type FormEvent } from 'react';
import { CircleCheck, Gift as GiftIcon } from 'lucide-react';
import { api, errorMessage } from '../api';
import { SimulatedShops } from '../components/care';
import { Alert, Button, Card, Field, PageTitle } from '../components/ui';
import { rupees, type CheckedGift, type Till } from '../lib/care';
import { formatDate, formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';

export function GiftTill() {
  const till = useLoad<Till>('/gifts/till');
  const [code, setCode] = useState('');
  const [checked, setChecked] = useState<CheckedGift | null>(null);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(step: 'check' | 'redeem') {
    setError('');
    setDone('');
    if (!code.trim()) {
      setError('Enter the gift code the customer shows you');
      document.getElementById('code')?.focus();
      return;
    }
    setBusy(true);
    try {
      const answer = await api<CheckedGift>(`/gifts/${step}`, { method: 'POST', body: { code: code.trim() } });
      if (step === 'check') {
        setChecked(answer);
      } else {
        setChecked(null);
        setCode('');
        setDone(`Done. Gift ${answer.number} is marked as collected.`);
        till.reload();
      }
    } catch (e) {
      setChecked(null);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function check(event: FormEvent) {
    event.preventDefault();
    void send('check');
  }

  if (till.error && !till.data) {
    return (
      <>
        <PageTitle title="Gift till" />
        <Alert>{till.error}</Alert>
      </>
    );
  }
  if (!till.data) return <p className="text-slate-600">Loading…</p>;
  const { shop, gift, handedOverToday, recent } = till.data;

  return (
    <>
      <PageTitle title="Gift till" />
      <p className="-mt-3 mb-6 text-slate-700">
        <strong className="font-semibold text-slate-900">{shop.name}</strong>, {shop.area}, {shop.city}. Gifts handed over today:{' '}
        <strong className="font-semibold tabular-nums text-slate-900">{handedOverToday}</strong>
      </p>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Hand over a gift">
          <div className="space-y-4">
            {error && <Alert>{error}</Alert>}
            {done && <Alert kind="success">{done}</Alert>}

            {checked ? (
              <div className="rounded-xl border border-green-300 bg-green-50 p-5" role="status">
                <p className="flex items-center gap-2 text-lg font-bold text-green-900">
                  <CircleCheck className="h-6 w-6 shrink-0" aria-hidden="true" />
                  This code is good
                </p>
                <p className="mt-2 flex items-center gap-2 text-slate-900">
                  <GiftIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span>
                    <strong>{checked.label}</strong>, worth {rupees(checked.valueRupees)}
                  </span>
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  Gift {checked.number}. Valid until {formatDate(checked.expiresOn)}.
                </p>
                <p className="mt-3 text-sm text-slate-800">Give the customer the gift, then confirm. The code cannot be used again after that.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" disabled={busy} onClick={() => send('redeem')}>
                    {busy ? 'Saving…' : 'Gift handed over'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setChecked(null);
                      setCode('');
                    }}
                  >
                    Not now
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={check} className="space-y-4" noValidate>
                <Field
                  id="code"
                  label="Gift code"
                  hint="As the customer shows it, for example FRUIT-7KQ2-M9XD-P4TB. Capitals and dashes do not matter."
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={40}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
                <Button type="submit" disabled={busy}>
                  {busy ? 'Checking…' : 'Check code'}
                </Button>
              </form>
            )}
            <p className="text-sm text-slate-600">
              Every gift is a {gift.label.toLowerCase()} worth {rupees(gift.valueRupees)}. You are not told who the customer is: the code is
              all you need.
            </p>
          </div>
        </Card>

        <Card title="Handed over lately">
          {recent.length === 0 ? (
            <p className="text-sm text-slate-600">Nothing yet. Gifts you hand over are listed here.</p>
          ) : (
            <ul className="divide-y divide-slate-200 text-sm">
              {recent.map((row) => (
                <li key={row.number} className="flex items-center justify-between gap-3 py-2">
                  <span className="font-medium tabular-nums">{row.number}</span>
                  <span className="text-slate-700">{formatDateTime(row.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <SimulatedShops className="mt-6" />
    </>
  );
}
