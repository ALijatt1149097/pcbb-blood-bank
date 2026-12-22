// The form for posting a public appeal for blood donors. It is split the
// way the appeal itself is: what everyone will see, and what only a donor
// who offers will see. The patient's name is not asked for at all.
import { rich, t } from '../lib/i18n';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, Lock } from 'lucide-react';
import { api, ApiError, BLOOD_GROUPS, errorMessage, REQUEST_REASONS, URGENCY_HINTS, URGENCY_LABELS, type Urgency } from '../api';
import { Alert, Button, ButtonLink, Card, Field, PageTitle, Select } from '../components/ui';
import type { AppealDetail, AppealOptions } from '../lib/appeals';
import { ltr } from '../lib/compatibility';
import { addDays } from '../lib/eligibility';
import { today } from '../lib/format';
import { useLoad } from '../lib/hooks';

const URGENCIES: Urgency[] = ['ROUTINE', 'URGENT', 'EMERGENCY'];
const OTHER = 'other';
const PHONE = /^03\d{2}-?\d{7}$/;

export function AppealNew() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const options = useLoad<AppealOptions>('/appeals/options');
  const [form, setForm] = useState({
    requestId: params.get('request') ?? '', bloodGroup: '', unitsNeeded: '1', urgency: 'URGENT' as Urgency, reason: '', neededBy: today(),
    hospitalId: '', hospitalName: '', city: '', contactName: '', contactPhone: '', contactNote: '', confirm: false,
  });
  type Name = keyof typeof form;
  const [problems, setProblems] = useState<Partial<Record<Name, string>>>({});
  const [error, setError] = useState('');
  const [existing, setExisting] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (name: Name) => (e: { target: { value: string } }) => setForm((now) => ({ ...now, [name]: e.target.value }));

  const data = options.data;
  const isHospital = data?.kind === 'HOSPITAL';
  const limits = data?.limits ?? { maxUnits: 10, maxDaysAhead: 14, maxOpen: 2, daysShownAfter: 2 };

  // Once the API has said who is posting, fill in what it already knows:
  // the person's own number, the staff member's name, and (for a hospital)
  // the details of the request the appeal is for.
  useEffect(() => {
    if (!data) return;
    setForm((now) => {
      const request = data.requests.find((r) => r.id === now.requestId);
      return {
        ...now,
        contactPhone: now.contactPhone || data.phone || '',
        contactName: now.contactName || (data.kind === 'HOSPITAL' ? (data.name ?? '') : ''),
        requestId: request ? request.id : '',
        ...(request ? { bloodGroup: request.bloodGroup, unitsNeeded: String(request.unitsRequested), urgency: request.urgency, reason: request.reason } : {}),
        ...(request && request.neededBy >= today() ? { neededBy: request.neededBy } : {}),
      };
    });
  }, [data]);

  function chooseRequest(id: string) {
    const request = data?.requests.find((r) => r.id === id);
    setForm((now) => ({
      ...now,
      requestId: id,
      ...(request ? { bloodGroup: request.bloodGroup, unitsNeeded: String(request.unitsRequested), urgency: request.urgency, reason: request.reason } : {}),
      ...(request && request.neededBy >= today() ? { neededBy: request.neededBy } : {}),
    }));
  }

  const wanted = Number(form.unitsNeeded);

  /** The same checks the server makes, so a mistake shows next to the box it is in. */
  function check() {
    const found: typeof problems = {};
    if (!form.bloodGroup) found.bloodGroup = t("Choose the patient's blood group");
    if (!Number.isInteger(wanted) || wanted < 1 || wanted > limits.maxUnits) found.unitsNeeded = t('Enter a whole number from 1 to {max}', { max: limits.maxUnits });
    if (!form.reason) found.reason = t('Choose what the blood is needed for');
    if (!form.neededBy || form.neededBy < today() || form.neededBy > addDays(today(), limits.maxDaysAhead)) {
      found.neededBy = t('Choose a date from today up to {days} days ahead', { days: limits.maxDaysAhead });
    }
    if (!isHospital) {
      if (!form.hospitalId) found.hospitalId = t('Choose the hospital');
      if (form.hospitalId === OTHER) {
        if (form.hospitalName.trim().length < 3) found.hospitalName = t('Enter the name of the hospital');
        else if (form.hospitalName.replace(/\D/g, '').length >= 7) found.hospitalName = t('Do not put a phone number here. Your number is shared only with donors who offer');
        if (!form.city) found.city = t('Choose the city');
      }
    }
    if (isHospital && form.contactName.trim().length < 3) found.contactName = t('Say who the donor should ask for');
    if (!PHONE.test(form.contactPhone.trim())) found.contactPhone = t('Enter a mobile number like 0300-1234567');
    if (!form.confirm) found.confirm = t('Tick the box to confirm');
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
      document.getElementById(first)?.focus();
      return;
    }
    setBusy(true);
    try {
      const other = form.hospitalId === OTHER;
      const created = await api<AppealDetail>('/appeals', {
        method: 'POST',
        body: {
          bloodGroup: form.bloodGroup, unitsNeeded: wanted, urgency: form.urgency, reason: form.reason, neededBy: form.neededBy,
          hospitalId: isHospital || other ? null : form.hospitalId,
          hospitalName: !isHospital && other ? form.hospitalName.trim() : null,
          city: !isHospital && other ? form.city : null,
          requestId: isHospital && form.requestId ? form.requestId : null,
          contactName: isHospital ? form.contactName.trim() : null,
          contactPhone: form.contactPhone.trim(),
          contactNote: form.contactNote.trim() || null,
          confirm: true,
        },
      });
      navigate(`/appeals/${created.id}`, { state: { justPosted: true } });
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && typeof e.data.appealId === 'string') setExisting(e.data.appealId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/appeals/mine" className="font-medium text-blue-800 underline">
          <span aria-hidden="true" className="rtl:hidden">← </span>
          <span aria-hidden="true" className="ltr:hidden">→ </span>
          {t('My appeals and offers')}
        </Link>
      </p>
      <PageTitle title={t('Post a blood appeal')} />
      {options.error && <Alert>{options.error}</Alert>}
      {data && !data.canPost && (
        <Alert kind="info">
          {data.whyNot}.{' '}
          {rich('You can still read the {link}.', {
            link: (
              <Link to="/appeals" className="font-semibold underline">
                {t('open appeals')}
              </Link>
            ),
          })}
        </Alert>
      )}
      {data?.canPost && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <form onSubmit={submit} className="space-y-8" noValidate>
              {error && (
                <Alert>
                  {error}
                  {existing && '. '}
                  {existing && (
                    <Link to={`/appeals/${existing}`} className="font-semibold underline">
                      {t('Open that appeal')}
                    </Link>
                  )}
                </Alert>
              )}

              <div role="group" aria-labelledby="public-part" className="space-y-5">
                <h2 id="public-part" className="flex items-center gap-2 text-lg font-semibold text-slate-950">
                  <Eye className="h-5 w-5 text-brand-700" aria-hidden="true" />
                  {t('What everyone will see')}
                </h2>

                {isHospital && data.requests.length > 0 && (
                  <Select id="requestId" label={t('Is this for one of your requests to the blood bank? (optional)')} value={form.requestId} onChange={(e) => chooseRequest(e.target.value)}>
                    <option value="">{t('No, a separate appeal')}</option>
                    {data.requests.map((r) => (
                      <option key={r.id} value={r.id}>
                        {ltr(`${r.number}: ${r.unitsRequested} × ${r.bloodGroup}`)}
                      </option>
                    ))}
                  </Select>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <Select id="bloodGroup" label={t('Patient\'s blood group')} value={form.bloodGroup} onChange={set('bloodGroup')} error={problems.bloodGroup} disabled={Boolean(form.requestId)}>
                    <option value="">{t('Choose…')}</option>
                    {BLOOD_GROUPS.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </Select>
                  <Field
                    id="unitsNeeded" label={t('Bags needed')} hint={t('1 to {max}. One donor gives one bag.', { max: limits.maxUnits })} type="number" inputMode="numeric"
                    min={1} max={limits.maxUnits} value={form.unitsNeeded} onChange={set('unitsNeeded')} error={problems.unitsNeeded}
                  />
                </div>

                <fieldset>
                  <legend className="block text-sm font-medium text-slate-800">{t('How urgent is it?')}</legend>
                  <div className="mt-1 grid gap-2 sm:grid-cols-3">
                    {URGENCIES.map((urgency) => (
                      <label
                        key={urgency}
                        className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 ${form.urgency === urgency ? 'border-brand-700 bg-brand-50' : 'border-slate-300 bg-white'}`}
                      >
                        <input type="radio" className="mt-0.5 h-5 w-5" name="urgency" checked={form.urgency === urgency} onChange={() => setForm((now) => ({ ...now, urgency }))} />
                        <span>
                          <span className="block font-semibold">{t(URGENCY_LABELS[urgency])}</span>
                          <span className="block text-sm text-slate-700">{t(URGENCY_HINTS[urgency])}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>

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
                    id="neededBy" label={t('Needed by')} type="date" min={today()} max={addDays(today(), limits.maxDaysAhead)}
                    value={form.neededBy} onChange={set('neededBy')} error={problems.neededBy}
                  />
                </div>

                {isHospital ? (
                  <p className="text-sm text-slate-700">
                    {rich('Where: {hospital}, {city}. The appeal will say it was posted by the hospital.', {
                      hospital: <strong><bdi>{data.ownHospital?.name}</bdi></strong>,
                      city: <bdi>{data.ownHospital?.city}</bdi>,
                    })}
                  </p>
                ) : (
                  <>
                    <Select id="hospitalId" label={t('Which hospital is the patient in?')} value={form.hospitalId} onChange={set('hospitalId')} error={problems.hospitalId}>
                      <option value="">{t('Choose…')}</option>
                      {data.hospitals.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}, {h.city}
                        </option>
                      ))}
                      <option value={OTHER}>{t('Another hospital…')}</option>
                    </Select>
                    {form.hospitalId === OTHER && (
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field id="hospitalName" label={t('Name of the hospital')} hint={t('The name only. No ward, no phone number.')} maxLength={80} value={form.hospitalName} onChange={set('hospitalName')} error={problems.hospitalName} />
                        <Select id="city" label={t('City')} value={form.city} onChange={set('city')} error={problems.city}>
                          <option value="">{t('Choose…')}</option>
                          {data.cities.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </Select>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div role="group" aria-labelledby="private-part" className="space-y-5 border-t border-slate-200 pt-6">
                <h2 id="private-part" className="flex items-center gap-2 text-lg font-semibold text-slate-950">
                  <Lock className="h-5 w-5 text-brand-700" aria-hidden="true" />
                  {t('Only for donors who offer')}
                </h2>
                {isHospital ? (
                  <Field id="contactName" label={t('Who should the donor ask for?')} hint={t('A person or a desk, for example: Blood desk, Ward 4.')} maxLength={60} value={form.contactName} onChange={set('contactName')} error={problems.contactName} />
                ) : (
                  <p className="text-sm text-slate-700">
                    {rich('Donors will ask for {name}, the name on your CNIC. It cannot be changed here.', { name: <strong><bdi>{data.name}</bdi></strong> })}
                  </p>
                )}
                <Field
                  id="contactPhone" label={t('Mobile number donors should phone')} hint={t('Like 0300-1234567. Kept encrypted, and shown only to a donor who offers.')} type="tel" inputMode="tel" autoComplete="tel"
                  value={form.contactPhone} onChange={set('contactPhone')} error={problems.contactPhone}
                />
                <Field id="contactNote" label={t('Where to come (optional)')} hint={t('For example: Ward 4, ask at reception. Do not name the patient.')} maxLength={200} value={form.contactNote} onChange={set('contactNote')} />
              </div>

              <div className="border-t border-slate-200 pt-6">
                <label className="flex min-h-11 items-start gap-3 text-sm">
                  <input
                    id="confirm" type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={form.confirm} aria-invalid={problems.confirm ? true : undefined}
                    aria-describedby={problems.confirm ? 'confirm-error' : undefined} onChange={(e) => setForm((now) => ({ ...now, confirm: e.target.checked }))}
                  />
                  <span className="font-medium text-slate-900">{t('These details are true, and nobody will be asked to pay for blood.')}</span>
                </label>
                {problems.confirm && (
                  <p id="confirm-error" className="mt-1 text-sm font-medium text-red-700">
                    {problems.confirm}
                  </p>
                )}
                <div className="mt-5 flex flex-wrap gap-3">
                  <Button type="submit" disabled={busy}>
                    {busy ? t('Posting…') : t('Post the appeal')}
                  </Button>
                  <ButtonLink to="/appeals/mine" variant="secondary">
                    {t('Cancel')}
                  </ButtonLink>
                </div>
              </div>
            </form>
          </Card>

          <Card title={t('Good to know')}>
            <ul className="space-y-3 text-sm text-slate-700">
              <li>{t('The appeal goes on the public board at once, most urgent first.')}</li>
              <li>{t('The patient\'s name is never asked for, so it cannot leak.')}</li>
              <li>{t('It leaves the board {days} days after the date, or when you close it.', { days: limits.daysShownAfter })}</li>
              <li>{t('You can have {n} open appeals at a time.', { n: limits.maxOpen })}</li>
              <li>{t('The blood bank can take down an appeal that breaks the rules.')}</li>
            </ul>
            {form.urgency === 'EMERGENCY' && (
              <div className="mt-4">
                <Alert kind="info">{t('For an emergency, also phone the hospital\'s blood bank. Do not wait for a screen.')}</Alert>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
