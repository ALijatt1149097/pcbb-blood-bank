// Sending an alert. The blood bank says what is needed (or opens this from
// an urgent hospital request, which fills it in), sees how many donors it
// would reach and the exact words they would get, and only then sends.
import { rich, t } from '../lib/i18n';
import { serverText } from '../lib/serverWords';
import { ltr } from '../lib/compatibility';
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
        {rich(preview.donors === 1 ? '{n} donor would be asked.' : '{n} donors would be asked.', { n: <strong className="text-2xl tabular-nums">{preview.donors}</strong> })}
      </p>
      {preview.donors > 0 && (
        <>
          <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label={t('By blood group')}>
            {preview.byGroup.map((group) => (
              <li key={group.bloodGroup} className="flex items-center gap-1.5" dir="ltr">
                <BloodBadge group={group.bloodGroup} /> <span className="tabular-nums">{group.donors}</span>
              </li>
            ))}
          </ul>
          <p className="text-slate-700">
            <bdi>{preview.cities.map((city) => `${city.city}: ${city.donors}`).join(', ')}</bdi>{t('.')}{' '}
            {preview.withAccount === preview.donors
              ? t('All of them have an account and will see the alert when they sign in.')
              : preview.withAccount === 1
                ? t('1 of them has an account and will see it when they sign in. The others are reached by phone.')
                : t('{n} of them have an account and will see it when they sign in. The others are reached by phone.', { n: preview.withAccount })}
          </p>
        </>
      )}
      <ul className="list-disc space-y-1 ps-5 text-slate-700">
        <li>
          {nearby.length > 0
            ? t('Safe blood group for the patient, free to donate today, living in {city} or within {km} km ({cities}).', { city: ltr(preview.need.city), km: rules.nearbyKm, cities: ltr(nearby.map((city) => city.city).join(', ')) })
            : t('Safe blood group for the patient, free to donate today, living in {city}.', { city: ltr(preview.need.city) })}
        </li>
        {preview.resting > 0 && (
          <li>
            {preview.resting === 1
              ? t('{donors} more would match but was alerted in the last {hours} hours, and is left in peace.', { donors: donors(preview.resting), hours: rules.quietHours })
              : t('{donors} more would match but were alerted in the last {hours} hours, and are left in peace.', { donors: donors(preview.resting), hours: rules.quietHours })}
          </li>
        )}
        {preview.overLimit > 0 && (
          <li>
            {t('{donors} more would match. An alert goes to the best {n} matches.', { donors: donors(preview.overLimit), n: rules.maxDonors })}
          </li>
        )}
        <li>{t('The alert stops asking after {n} hours, or as soon as the blood is found.', { n: preview.openHours })}</li>
      </ul>
      <div>
        <h3 className="font-semibold">{t('The words each donor gets')}</h3>
        <p className="mt-1 rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-800">{serverText(preview.message) === preview.message ? <bdi className="block">{preview.message}</bdi> : serverText(preview.message)}</p>
        <p className="mt-1 text-slate-600">{t('Nothing about the patient is in it.')}</p>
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
    if (!body) return setError(t('Fill in the blood group, the city, the place and the number of bags'));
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
          <span aria-hidden="true" className="rtl:hidden">← </span>
          <span aria-hidden="true" className="ltr:hidden">→ </span>
          {requestId ? t('Back to the request') : t('Donor alerts')}
        </Link>
      </p>
      <PageTitle title={t('Alert donors')} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title={t('What is needed')}>
          <form onSubmit={submit} className="space-y-5" noValidate>
            {error && <Alert>{error}</Alert>}
            {requestId ? (
              <>
                {previewError && <Alert>{previewError}</Alert>}
                {need && (
                  <>
                    <p className="text-sm text-slate-700">{t('Taken from the hospital\'s request. Donors are told the blood group and the hospital, not the patient.')}</p>
                    <Facts
                      rows={[
                        [t('Blood group'), <BloodBadge group={need.bloodGroup} />],
                        [t('Bags'), need.unitsNeeded],
                        [t('Urgency'), <UrgencyChip urgency={need.urgency} />],
                        [t('Where'), <bdi>{`${need.place}, ${need.city}`}</bdi>],
                      ]}
                    />
                  </>
                )}
              </>
            ) : (
              <>
                <p className="text-sm text-slate-700">{t('For a need that is not tied to one request, for example a blood group that is running out.')}</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select id="bloodGroup" label={t('Blood group needed')} value={form.bloodGroup} onChange={set('bloodGroup')}>
                    <option value="">{t('Choose…')}</option>
                    {BLOOD_GROUPS.map((group) => (
                      <option key={group}>{group}</option>
                    ))}
                  </Select>
                  <Field id="unitsNeeded" label={t('Number of bags')} type="number" inputMode="numeric" min={1} max={50} value={form.unitsNeeded} onChange={set('unitsNeeded')} />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select id="city" label={t('City')} value={form.city} onChange={set('city')}>
                    <option value="">{t('Choose…')}</option>
                    {(options.data?.cities ?? []).map((city) => (
                      <option key={city}>{city}</option>
                    ))}
                  </Select>
                  <Field id="place" label={t('Where donors should come')} hint={t('For example the hospital\'s name.')} maxLength={120} value={form.place} onChange={set('place')} />
                </div>
                <fieldset>
                  <legend className="block text-sm font-medium text-slate-800">{t('How urgent is it?')}</legend>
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
                          <span className="block font-semibold">{t(URGENCY_LABELS[urgency])}</span>
                          <span className="block text-sm text-slate-700">{t(URGENCY_HINTS[urgency])}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </>
            )}

            {preview?.existingAlert && (
              <Alert kind="info">
                {t('Donors were already alerted for this request.')}{' '}
                <Link to={`/alerts/${preview.existingAlert.id}`} className="font-semibold underline">
                  {t('Open alert {number}', { number: ltr(preview.existingAlert.number) })}
                </Link>
              </Alert>
            )}

            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={busy || !canSend}>
                {busy ? t('Sending…') : preview && preview.donors > 0 ? t('Send the alert to {donors}', { donors: donors(preview.donors) }) : t('Send the alert')}
              </Button>
              <ButtonLink to={requestId ? `/requests/${requestId}` : '/alerts'} variant="secondary">
                {t('Cancel')}
              </ButtonLink>
            </div>
          </form>
        </Card>

        <Card title={t('Who this reaches')}>
          <div role="status">
            {!requestId && previewError && <Alert>{previewError}</Alert>}
            {!preview && !previewError && <p className="text-sm text-slate-600">{requestId ? t('Counting…') : t('Fill in the need to see how many donors it reaches.')}</p>}
            {preview && <Reach preview={preview} />}
            {preview && preview.donors === 0 && (
              <p className="mt-3 text-sm font-medium text-amber-900">
                {t('Nobody can be alerted right now. Check the stock of the other safe groups, or ask a neighbouring blood bank. {bags} needed.', { bags: bags(preview.need.unitsNeeded) })}
              </p>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
