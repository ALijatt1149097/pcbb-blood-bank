// The form a ward fills in to ask the blood bank for blood for one patient.
import { rich, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  api, ApiError, BLOOD_GROUPS, errorMessage, REQUEST_REASONS, URGENCY_HINTS, URGENCY_LABELS, type RequestDetail, type StockSummary, type Urgency,
} from '../api';
import { useAuth } from '../auth';
import { Alert, Button, ButtonLink, Card, Field, PageTitle, Select } from '../components/ui';
import { addDays } from '../lib/eligibility';
import { bags, today } from '../lib/format';
import { useLoad } from '../lib/hooks';

const MAX_BAGS = 10;
const MAX_DAYS_AHEAD = 30;
const PATIENT_NUMBER = /^[A-Za-z0-9][A-Za-z0-9/-]{2,29}$/;
const URGENCIES: Urgency[] = ['ROUTINE', 'URGENT', 'EMERGENCY'];

export function RequestNew() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const stock = useLoad<StockSummary>('/stock/summary');
  // A thalassaemia care plan opens this form with its patient already filled in.
  const [asked] = useSearchParams();
  const [form, setForm] = useState(() => {
    const group = asked.get('group') ?? '';
    const reason = asked.get('reason') ?? '';
    return {
      patientRef: (asked.get('patient') ?? '').slice(0, 30),
      bloodGroup: (BLOOD_GROUPS as readonly string[]).includes(group) ? group : '',
      unitsRequested: /^([1-9]|10)$/.test(asked.get('bags') ?? '') ? asked.get('bags')! : '1',
      urgency: 'ROUTINE' as Urgency,
      reason: reason in REQUEST_REASONS ? reason : '',
      neededBy: today(),
      ward: '',
      notes: '',
    };
  });
  const [problems, setProblems] = useState<Partial<Record<keyof typeof form, string>>>({});
  const [error, setError] = useState('');
  const [existing, setExisting] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (name: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value });

  const wanted = Number(form.unitsRequested);
  const inStock = stock.data?.groups.find((g) => g.bloodGroup === form.bloodGroup);

  /** The same checks the server makes, so mistakes show up next to the box they are in. */
  function check() {
    const found: typeof problems = {};
    if (!PATIENT_NUMBER.test(form.patientRef.trim())) found.patientRef = t('3 to 30 letters, digits, dashes or slashes, for example {example}', { example: ltr('MR-2026-00123') });
    if (!form.bloodGroup) found.bloodGroup = t("Choose the patient's blood group");
    if (!Number.isInteger(wanted) || wanted < 1 || wanted > MAX_BAGS) found.unitsRequested = t('Enter a whole number from 1 to {n}', { n: MAX_BAGS });
    if (!form.reason) found.reason = t('Choose what the blood is needed for');
    if (!form.neededBy || form.neededBy < today() || form.neededBy > addDays(today(), MAX_DAYS_AHEAD)) {
      found.neededBy = t('Choose a date from today up to {n} days ahead', { n: MAX_DAYS_AHEAD });
    }
    return found;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setExisting('');
    const found = check();
    setProblems(found);
    const first = Object.keys(found)[0];
    if (first) {
      // Put the keyboard on the first box that needs attention.
      document.getElementById(first)?.focus();
      return;
    }
    setBusy(true);
    try {
      const created = await api<RequestDetail>('/requests', {
        method: 'POST',
        body: { ...form, patientRef: form.patientRef.trim(), unitsRequested: wanted, ward: form.ward.trim() || null, notes: form.notes.trim() || null },
      });
      navigate(`/requests/${created.id}`, { state: { justSent: true } });
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && typeof e.data.requestId === 'string') setExisting(e.data.requestId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/requests" className="font-medium text-blue-800 underline">
          <span aria-hidden="true" className="rtl:hidden">← </span>
          <span aria-hidden="true" className="ltr:hidden">→ </span>
          {t('Blood requests')}
        </Link>
      </p>
      <PageTitle title={t('Request blood')} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <form onSubmit={submit} className="space-y-5" noValidate>
            {error && (
              <Alert>
                {error}
                {existing && '. '}
                {existing && (
                  <Link to={`/requests/${existing}`} className="font-semibold underline">
                    {t('Open that request')}
                  </Link>
                )}
              </Alert>
            )}
            <p className="text-sm text-slate-700">
              {rich('For {hospital}. One request is for one patient.', { hospital: <strong><bdi>{user?.hospital ?? t('your hospital')}</bdi></strong> })}
            </p>

            <Field
              id="patientRef"
              label={t('Patient\'s hospital number')}
              hint={t('Your hospital\'s own number for the patient, for example MR-2026-00123. Do not type the patient\'s name: the blood bank does not need it.')}
              autoComplete="off"
              maxLength={30}
              value={form.patientRef}
              onChange={set('patientRef')}
              error={problems.patientRef}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <Select id="bloodGroup" label={t('Patient\'s blood group')} value={form.bloodGroup} onChange={set('bloodGroup')} error={problems.bloodGroup}>
                <option value="">{t('Choose…')}</option>
                {BLOOD_GROUPS.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </Select>
              <Field
                id="unitsRequested"
                label={t('Number of bags')}
                hint={t('1 to {n}. One bag is about 450 ml.', { n: MAX_BAGS })}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_BAGS}
                value={form.unitsRequested}
                onChange={set('unitsRequested')}
                error={problems.unitsRequested}
              />
            </div>

            {/* Said while the form is being filled in, so a shortage is no surprise later. */}
            <div role="status">
              {inStock && wanted > 0 && inStock.available < wanted && (
                <Alert kind="info">
                  {inStock.available === 0
                    ? t('The blood bank has no bags of {group} in stock.', { group: ltr(form.bloodGroup) })
                    : inStock.available === 1
                      ? t('The blood bank has only 1 bag of {group} in stock.', { group: ltr(form.bloodGroup) })
                      : t('The blood bank has only {n} bags of {group} in stock.', { n: inStock.available, group: ltr(form.bloodGroup) })}{' '}
                  {t('You can still send the request: the blood bank may send fewer bags, or a group that is safe for the patient.')}
                </Alert>
              )}
            </div>

            <fieldset>
              <legend className="block text-sm font-medium text-slate-800">{t('How urgent is it?')}</legend>
              <div className="mt-1 grid gap-2 sm:grid-cols-3">
                {URGENCIES.map((urgency) => (
                  <label
                    key={urgency}
                    className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                      form.urgency === urgency ? 'border-brand-700 bg-brand-50' : 'border-slate-300 bg-white'
                    }`}
                  >
                    <input type="radio" className="mt-0.5 h-5 w-5" name="urgency" checked={form.urgency === urgency} onChange={() => setForm({ ...form, urgency })} />
                    <span>
                      <span className="block font-semibold">{t(URGENCY_LABELS[urgency])}</span>
                      <span className="block text-sm text-slate-700">{t(URGENCY_HINTS[urgency])}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {form.urgency === 'EMERGENCY' && (
              <Alert kind="info">{t('For an emergency, send this request and also phone the blood bank, so nobody waits for a screen to be checked.')}</Alert>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Select id="reason" label={t('What is the blood needed for?')} value={form.reason} onChange={set('reason')} error={problems.reason}>
                <option value="">{t('Choose…')}</option>
                {Object.entries(REQUEST_REASONS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </Select>
              <Field
                id="neededBy"
                label={t('Needed by')}
                type="date"
                min={today()}
                max={addDays(today(), MAX_DAYS_AHEAD)}
                value={form.neededBy}
                onChange={set('neededBy')}
                error={problems.neededBy}
              />
            </div>

            <Field id="ward" label={t('Ward or department (optional)')} hint={t('Where the blood should be delivered.')} maxLength={80} value={form.ward} onChange={set('ward')} />
            <Field id="notes" label={t('Notes for the blood bank (optional)')} hint={t('No names or other personal details.')} maxLength={500} value={form.notes} onChange={set('notes')} />

            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={busy}>
                {busy ? t('Sending…') : t('Send request')}
              </Button>
              <ButtonLink to="/requests" variant="secondary">
                {t('Cancel')}
              </ButtonLink>
            </div>
          </form>
        </Card>

        <Card title={t('In stock at the blood bank')}>
          {stock.error && <p className="text-sm text-slate-600">{t('The stock levels cannot be loaded right now. You can still send a request.')}</p>}
          {stock.data && (
            <>
              <ul className="divide-y divide-slate-200 text-sm">
                {stock.data.groups.map((group) => (
                  <li key={group.bloodGroup} className={`flex items-center justify-between gap-3 py-2 ${group.bloodGroup === form.bloodGroup ? 'font-bold' : ''}`}>
                    <bdi dir="ltr" className="w-12 font-bold text-brand-700 rtl:text-end">{group.bloodGroup}</bdi>
                    <span className="flex-1 tabular-nums">{bags(group.available)}</span>
                    <span className={group.level === 'OK' ? 'text-slate-600' : 'font-semibold text-amber-900'}>
                      {group.level === 'OK' ? '' : group.level === 'LOW' ? t('Running low') : t('None')}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-slate-600">{t('Tested bags that are in date and not promised to another patient.')}</p>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
