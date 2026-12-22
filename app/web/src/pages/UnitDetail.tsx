// One bag of blood: where it came from, where it is, what the lab found,
// and (for those allowed) recording the test results or removing the bag.
import { rich, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  api, BLOOD_GROUPS, DISCARD_REASONS, errorMessage, SCREENING_LABELS, SCREENING_TESTS, type ScreeningTest, type TestOutcome, type UnitDetail as Unit,
} from '../api';
import { canRemoveBags, canSeeRequests, canTestBags, useAuth } from '../auth';
import { Facts, UnitChip } from '../components/supply';
import { Alert, BloodBadge, Button, Card, Field, PageTitle, Select } from '../components/ui';
import { daysLeftText, formatDate, formatDateTime } from '../lib/format';
import { useLoad } from '../lib/hooks';

type Row = [string, ReactNode];

/**
 * The lab's form. Nothing is ticked to begin with: each of the five results
 * has to be chosen by hand, because a wrong "clear" here could reach a patient.
 */
function RecordTests({ unit, onSaved }: { unit: Unit; onSaved: (unit: Unit) => void }) {
  const [group, setGroup] = useState(unit.bloodGroup);
  const [results, setResults] = useState<Partial<Record<ScreeningTest, TestOutcome>>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const groupChanged = group !== unit.bloodGroup;
  const missing = SCREENING_TESTS.filter((test) => !results[test]);
  const reactive = SCREENING_TESTS.filter((test) => results[test] === 'REACTIVE');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (missing.length > 0) return setError(t('Choose a result for every test. Still to do: {tests}', { tests: missing.map((test) => t(SCREENING_LABELS[test])).join(t(', ')) }));
    if (groupChanged && !confirmed) return setError(t('Tick the box to confirm the change of blood group'));
    setBusy(true);
    try {
      onSaved(await api<Unit>(`/stock/units/${unit.id}/test`, { method: 'POST', body: { bloodGroup: group, results, confirmGroupChange: groupChanged } }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      {error && <Alert>{error}</Alert>}
      <Select id="tested-group" label={t('Blood group found by the lab')} hint={t('On record: {group}', { group: ltr(unit.bloodGroup) })} value={group} onChange={(e) => { setGroup(e.target.value); setConfirmed(false); }}>
        {BLOOD_GROUPS.map((g) => (
          <option key={g}>{g}</option>
        ))}
      </Select>
      {groupChanged && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p>
            {rich('The record says {old} and you chose {new}. Saving will change the bag and the donor\'s record to {new}.', {
              old: <strong>{ltr(unit.bloodGroup)}</strong>,
              new: <strong>{ltr(group)}</strong>,
            })}
          </p>
          <label className="mt-2 flex min-h-11 items-center gap-3 font-medium">
            <input type="checkbox" className="h-5 w-5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            {t('I have checked the sample again. {group} is correct.', { group: ltr(group) })}
          </label>
        </div>
      )}

      <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
        {SCREENING_TESTS.map((test) => (
          <div key={test} role="radiogroup" aria-labelledby={`test-${test}-label`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2">
            <span id={`test-${test}-label`} className="font-medium">
              {t(SCREENING_LABELS[test])}
            </span>
            <div className="flex gap-6">
              {(['NON_REACTIVE', 'REACTIVE'] as const).map((outcome) => (
                <label key={outcome} className="flex min-h-11 items-center gap-2">
                  <input
                    type="radio"
                    className="h-5 w-5"
                    name={`test-${test}`}
                    checked={results[test] === outcome}
                    onChange={() => setResults({ ...results, [test]: outcome })}
                  />
                  {outcome === 'NON_REACTIVE' ? t('Clear') : t('Reactive')}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>

      {reactive.length > 0 && (
        <Alert>
          {t('{tests} marked reactive. Saving will remove this bag. It will not go into stock.', { tests: reactive.map((test) => t(SCREENING_LABELS[test])).join(t(', ')) })}
        </Alert>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? t('Saving…') : reactive.length > 0 ? t('Save results and remove the bag') : t('Save results')}
      </Button>
    </form>
  );
}

function Screening({ unit, onSaved }: { unit: Unit; onSaved: (unit: Unit) => void }) {
  const { user } = useAuth();
  const mayTest = user ? canTestBags(user.role) : false;

  if (unit.screening) {
    const { outcome, results, testedAt, testedBy } = unit.screening;
    return (
      <div className="space-y-3 text-sm">
        {outcome === 'CLEAR' ? (
          <Alert kind="success">{t('All five screening tests were clear.')}</Alert>
        ) : (
          <Alert>{t('A screening test was not clear. The bag was removed and cannot be used.')}</Alert>
        )}
        {results ? (
          <Facts rows={SCREENING_TESTS.map((test) => [t(SCREENING_LABELS[test]), results[test] === 'REACTIVE' ? <strong className="text-red-800">{t('Reactive')}</strong> : t('Clear')])} />
        ) : (
          outcome === 'REACTIVE' && <p className="text-slate-600">{t('Which test reacted is shown to the lab and the administrator only.')}</p>
        )}
        <p className="text-slate-600">
          {testedBy ? rich('Tested {when} by {name}.', { when: formatDateTime(testedAt), name: <bdi>{testedBy}</bdi> }) : t('Tested {when}.', { when: formatDateTime(testedAt) })}
        </p>
      </div>
    );
  }
  if (unit.status !== 'QUARANTINE') return <p className="text-sm text-slate-600">{t('No test results are on record for this bag.')}</p>;
  if (unit.expired) return <Alert>{t('This bag ran out of date before it was tested. It can only be removed.')}</Alert>;
  if (!mayTest) return <p className="text-sm text-slate-700">{t('Waiting for the lab. The bag cannot be used until all five tests are recorded as clear.')}</p>;
  return <RecordTests unit={unit} onSaved={onSaved} />;
}

/** Taking a bag out of stock cannot be undone, so it asks twice. */
function RemoveBag({ unit, onSaved }: { unit: Unit; onSaved: (unit: Unit) => void }) {
  const [reason, setReason] = useState(unit.expired ? 'EXPIRED' : '');
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function check(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!reason) return setError(t('Choose why the bag is being removed'));
    if (reason === 'OTHER' && note.trim().length < 5) return setError(t('Say in a few words why the bag is being removed'));
    setConfirming(true);
  }

  async function remove() {
    setBusy(true);
    try {
      onSaved(await api<Unit>(`/stock/units/${unit.id}/discard`, { method: 'POST', body: { reason, note: note.trim() || undefined } }));
    } catch (e) {
      setError(errorMessage(e));
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t('Remove this bag')}>
      <form onSubmit={check} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Select id="discard-reason" label={t('Why is it being removed?')} value={reason} onChange={(e) => { setReason(e.target.value); setConfirming(false); }}>
          <option value="">{t('Choose…')}</option>
          {unit.expired && <option value="EXPIRED">{t(DISCARD_REASONS.EXPIRED)}</option>}
          <option value="DAMAGED">{t(DISCARD_REASONS.DAMAGED)}</option>
          <option value="OTHER">{t(DISCARD_REASONS.OTHER)}</option>
        </Select>
        <Field id="discard-note" label={reason === 'OTHER' ? t('What happened?') : t('Note (optional)')} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        {confirming ? (
          <div className="rounded-lg border border-slate-300 bg-slate-50 p-4 text-sm">
            <p className="font-medium">{t('Remove bag {number} from stock?', { number: ltr(unit.bagNumber) })}</p>
            <p className="mt-1 text-slate-700">{t('This cannot be undone. Your name is recorded with it.')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" disabled={busy} onClick={remove}>
                {busy ? t('Removing…') : t('Yes, remove it')}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>
                {t('Keep it')}
              </Button>
            </div>
          </div>
        ) : (
          <Button type="submit" variant="secondary">
            {t('Remove from stock')}
          </Button>
        )}
      </form>
    </Card>
  );
}

export function UnitDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data: unit, error, put } = useLoad<Unit>(`/stock/units/${id}`);
  const [saved, setSaved] = useState('');

  if (error) {
    return (
      <>
        <Alert>{error}</Alert>
        <p className="mt-4">
          <Link to="/stock" className="font-medium text-blue-800 underline">
            {t('Back to blood stock')}
          </Link>
        </p>
      </>
    );
  }
  if (!unit || !user) return <p className="text-slate-600">{t('Loading…')}</p>;

  const onSaved = (message: string) => (next: Unit) => {
    put(next);
    setSaved(message);
  };
  const mayRemove = canRemoveBags(user.role) && (unit.status === 'QUARANTINE' || unit.status === 'AVAILABLE');
  const requestLabel = unit.status === 'ISSUED' ? t('Sent with request') : t('Reserved for');

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/stock" className="font-medium text-blue-800 underline">
          <span aria-hidden="true" className="rtl:hidden">← </span>
          <span aria-hidden="true" className="ltr:hidden">→ </span>
          {t('Blood stock')}
        </Link>
      </p>
      <PageTitle title={t('Bag {number}', { number: ltr(unit.bagNumber) })} tabTitle={t('Blood bag')}>
        <UnitChip unit={unit} />
      </PageTitle>
      <div role="status">{saved && <div className="mb-6"><Alert kind="success">{saved}</Alert></div>}</div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <Card title={t('This bag')}>
            <Facts
              rows={[
                [t('Blood group'), <BloodBadge group={unit.bloodGroup} />],
                [t('Given on'), formatDate(unit.collectedOn)],
                ...(unit.centre ? ([[t('Held at'), <bdi>{unit.centre.name}</bdi>]] as [string, ReactNode][]) : []),
                [
                  t('Use by'),
                  <>
                    {formatDate(unit.expiresOn)}
                    {unit.status !== 'ISSUED' && unit.status !== 'DISCARDED' && (
                      <span className={unit.expired ? 'font-semibold text-red-800' : 'font-normal text-slate-600'}> ({daysLeftText(unit.daysLeft).toLowerCase()})</span>
                    )}
                  </>,
                ],
                ...(unit.donor
                  ? ([[t('Donor'), <Link to={`/donors/${unit.donor.id}`} className="text-blue-800 underline"><bdi>{unit.donor.fullName}</bdi></Link>]] as Row[])
                  : []),
                ...(unit.request
                  ? ([[
                      requestLabel,
                      <>
                        {canSeeRequests(user.role) ? (
                          <Link to={`/requests/${unit.request.id}`} className="text-blue-800 underline">{unit.request.number}</Link>
                        ) : (
                          unit.request.number
                        )}
                        {unit.request.hospital ? <>{t(', ')}<bdi>{unit.request.hospital}</bdi></> : ''}
                      </>,
                    ]] as Row[])
                  : []),
                ...(unit.issuedAt ? ([[t('Sent on'), formatDateTime(unit.issuedAt)]] as Row[]) : []),
              ]}
            />
          </Card>

          {unit.status === 'DISCARDED' && (
            <Card title={t('Removed from stock')}>
              <Facts
                rows={[
                  [t('Why'), DISCARD_REASONS[unit.discardReason ?? ''] ? t(DISCARD_REASONS[unit.discardReason ?? '']) : t('Not recorded')],
                  ...(unit.discardNote ? ([[t('Note'), <bdi className="block">{unit.discardNote}</bdi>]] as Row[]) : []),
                  [t('When'), formatDateTime(unit.discardedAt)],
                  [t('By'), <bdi>{unit.discardedBy ?? '–'}</bdi>],
                ]}
              />
            </Card>
          )}
          {mayRemove && <RemoveBag unit={unit} onSaved={onSaved(t('The bag was removed from stock.'))} />}
          {unit.status === 'RESERVED' && canRemoveBags(user.role) && (
            <p className="text-sm text-slate-600">
              {t('This bag is reserved. To remove it, first take back the approval of its request.')}
            </p>
          )}
        </div>

        <Card title={t('Screening tests')}>
          <Screening
            unit={unit}
            onSaved={(next) => onSaved(next.status === 'AVAILABLE' ? t('Results saved. The bag is now in stock.') : t('Results saved. The bag was removed and will not be used.'))(next)}
          />
        </Card>
      </div>
    </>
  );
}
