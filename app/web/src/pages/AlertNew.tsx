// Sending an alert. The blood bank says what is needed (or opens this from
// an urgent hospital request, which fills it in), sees how many donors it
// would reach and the exact words they would get, and only then sends.
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, BLOOD_GROUPS, errorMessage, URGENCY_HINTS, URGENCY_LABELS } from '../api';
import { Facts, UrgencyChip } from '../components/supply';
import { Alert, BloodBadge, Button, ButtonLink, Card, Field, PageTitle, Select } from '../components/ui';
import { bags } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { donors, type AlertDetail, type AlertOptions, type AlertPreview, type AlertUrgency } from '../lib/matching';

/** Who the alert would reach, in numbers, and the words they would get. */
function Reach({ preview }: { preview: AlertPreview }) {
  const { rules } = preview;
  const nearby = preview.cities.filter((city) => city.km > 0);
  return (
    <div className="space-y-4 text-sm">
      <p className="text-base">
        <strong className="text-2xl tabular-nums">{preview.donors}</strong> {preview.donors === 1 ? 'donor' : 'donors'} would be asked.
      </p>
      {preview.donors > 0 && (
        <>
          <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="By blood group">
            {preview.byGroup.map((group) => (
              <li key={group.bloodGroup} className="flex items-center gap-1.5">
                <BloodBadge group={group.bloodGroup} /> <span className="tabular-nums">{group.donors}</span>
              </li>
            ))}
          </ul>
          <p className="text-slate-700">
            {preview.cities.map((city) => `${city.city}: ${city.donors}`).join(', ')}.{' '}
            {preview.withAccount === preview.donors
              ? 'All of them have an account and will see the alert when they sign in.'
              : `${preview.withAccount} of them ${preview.withAccount === 1 ? 'has' : 'have'} an account and will see it when they sign in. The others are reached by phone.`}
          </p>
        </>
      )}
      <ul className="list-disc space-y-1 pl-5 text-slate-700">
        <li>
          Safe blood group for the patient, free to donate today, living in {preview.need.city}
          {nearby.length > 0 ? ` or within ${rules.nearbyKm} km (${nearby.map((city) => city.city).join(', ')})` : ''}.
        </li>
        {preview.resting > 0 && (
          <li>
            {donors(preview.resting)} more would match but {preview.resting === 1 ? 'was' : 'were'} alerted in the last {rules.quietHours} hours, and{' '}
            {preview.resting === 1 ? 'is' : 'are'} left in peace.
          </li>
        )}
        {preview.overLimit > 0 && (
          <li>
            {donors(preview.overLimit)} more would match. An alert goes to the best {rules.maxDonors} matches.
          </li>
        )}
        <li>The alert stops asking after {preview.openHours} hours, or as soon as the blood is found.</li>
      </ul>
      <div>
        <h3 className="font-semibold">The words each donor gets</h3>
        <p className="mt-1 rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-800">{preview.message}</p>
        <p className="mt-1 text-slate-600">Nothing about the patient is in it.</p>
      </div>
    </div>
  );
}

export function AlertNew() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requestId = params.get('request');
  const options = useLoad<AlertOptions>('/alerts/options');
  const [form, setForm] = useState({ bloodGroup: '', city: '', place: '', urgency: 'URGENT' as AlertUrgency, unitsNeeded: '1' });
  const [preview, setPreview] = useState<AlertPreview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (name: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value });

  const units = Number(form.unitsNeeded);
  const complete = Boolean(form.bloodGroup && form.city && form.place.trim().length >= 3 && Number.isInteger(units) && units >= 1 && units <= 50);
  // What is sent to the API: the request alone, or the need as typed.
  const body = requestId ? { requestId } : complete ? { ...form, place: form.place.trim(), unitsNeeded: units } : null;
  const key = body ? JSON.stringify(body) : '';

  // The numbers follow the form: ask again a moment after it last changed.
  useEffect(() => {
    if (!key) {
      setPreview(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      setPreviewError('');
      api<AlertPreview>('/alerts/preview', { method: 'POST', body: JSON.parse(key) })
        .then((answer) => current && setPreview(answer))
        .catch((e) => {
          if (!current) return;
          setPreview(null);
          setPreviewError(errorMessage(e));
        });
    }, requestId ? 0 : 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, requestId]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!body) return setError('Fill in the blood group, the city, the place and the number of bags');
    setError('');
    setBusy(true);
    try {
      const sent = await api<AlertDetail>('/alerts', { method: 'POST', body });
      navigate(`/alerts/${sent.id}`, { state: { justSent: true } });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const need = preview?.need;
  const canSend = preview !== null && preview.donors > 0 && !preview.existingAlert;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to={requestId ? `/requests/${requestId}` : '/alerts'} className="font-medium text-blue-800 underline">
          ← {requestId ? 'Back to the request' : 'Donor alerts'}
        </Link>
      </p>
      <PageTitle title="Alert donors" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="What is needed">
          <form onSubmit={submit} className="space-y-5" noValidate>
            {error && <Alert>{error}</Alert>}
            {requestId ? (
              <>
                {previewError && <Alert>{previewError}</Alert>}
                {need && (
                  <>
                    <p className="text-sm text-slate-700">Taken from the hospital's request. Donors are told the blood group and the hospital, not the patient.</p>
                    <Facts
                      rows={[
                        ['Blood group', <BloodBadge group={need.bloodGroup} />],
                        ['Bags', need.unitsNeeded],
                        ['Urgency', <UrgencyChip urgency={need.urgency} />],
                        ['Where', `${need.place}, ${need.city}`],
                      ]}
                    />
                  </>
                )}
              </>
            ) : (
              <>
                <p className="text-sm text-slate-700">For a need that is not tied to one request, for example a blood group that is running out.</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select id="bloodGroup" label="Blood group needed" value={form.bloodGroup} onChange={set('bloodGroup')}>
                    <option value="">Choose…</option>
                    {BLOOD_GROUPS.map((group) => (
                      <option key={group}>{group}</option>
                    ))}
                  </Select>
                  <Field id="unitsNeeded" label="Number of bags" type="number" inputMode="numeric" min={1} max={50} value={form.unitsNeeded} onChange={set('unitsNeeded')} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select id="city" label="City" value={form.city} onChange={set('city')}>
                    <option value="">Choose…</option>
                    {(options.data?.cities ?? []).map((city) => (
                      <option key={city}>{city}</option>
                    ))}
                  </Select>
                  <Field id="place" label="Where donors should come" hint="For example the hospital's name." maxLength={120} value={form.place} onChange={set('place')} />
                </div>
                <fieldset>
                  <legend className="block text-sm font-medium text-slate-800">How urgent is it?</legend>
                  <div className="mt-1 grid gap-2 sm:grid-cols-2">
                    {(['URGENT', 'EMERGENCY'] as AlertUrgency[]).map((urgency) => (
                      <label
                        key={urgency}
                        className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                          form.urgency === urgency ? 'border-brand-700 bg-brand-50' : 'border-slate-300 bg-white'
                        }`}
                      >
                        <input type="radio" className="mt-0.5 h-5 w-5" name="urgency" checked={form.urgency === urgency} onChange={() => setForm({ ...form, urgency })} />
                        <span>
                          <span className="block font-semibold">{URGENCY_LABELS[urgency]}</span>
                          <span className="block text-sm text-slate-700">{URGENCY_HINTS[urgency]}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </>
            )}

            {preview?.existingAlert && (
              <Alert kind="info">
                Donors were already alerted for this request.{' '}
                <Link to={`/alerts/${preview.existingAlert.id}`} className="font-semibold underline">
                  Open alert {preview.existingAlert.number}
                </Link>
              </Alert>
            )}

            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={busy || !canSend}>
                {busy ? 'Sending…' : preview && preview.donors > 0 ? `Send the alert to ${donors(preview.donors)}` : 'Send the alert'}
              </Button>
              <ButtonLink to={requestId ? `/requests/${requestId}` : '/alerts'} variant="secondary">
                Cancel
              </ButtonLink>
            </div>
          </form>
        </Card>

        <Card title="Who this reaches">
          <div role="status">
            {!requestId && previewError && <Alert>{previewError}</Alert>}
            {!preview && !previewError && <p className="text-sm text-slate-600">{requestId ? 'Counting…' : 'Fill in the need to see how many donors it reaches.'}</p>}
            {preview && <Reach preview={preview} />}
            {preview && preview.donors === 0 && (
              <p className="mt-3 text-sm font-medium text-amber-900">
                Nobody can be alerted right now. Check the stock of the other safe groups, or ask a neighbouring blood bank. {bags(preview.need.unitsNeeded)} needed.
              </p>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
