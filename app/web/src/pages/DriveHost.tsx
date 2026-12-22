// The form for offering to host a blood drive. Anyone with an account may
// send it. The blood bank then approves or declines the drive.
import { t } from '../lib/i18n';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Alert, Button, ButtonLink, Card, Field, PageTitle, Select } from '../components/ui';
import { addDays } from '../lib/eligibility';
import { useLoad } from '../lib/hooks';
import { bankToday, canRunDrives, ORGANISATION_LABELS, type DriveForHost, type OrganisationType, type PublicDrives } from '../lib/outreach';

// Used until the server's own numbers arrive. They are the same.
const FALLBACK = { minDaysAhead: 7, maxDaysAhead: 120, minDonors: 10, maxDonors: 500, earliest: '08:00', latest: '20:00', minHours: 2, maxOpenProposals: 3 };
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const PHONE = /^03\d{2}-?\d{7}$/;

export function DriveHost() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const options = useLoad<PublicDrives>('/drives/public');
  const rules = options.data?.rules ?? FALLBACK;
  // The blood bank's own staff may add a drive at a day's notice.
  const minAhead = user && canRunDrives(user.role) ? 1 : rules.minDaysAhead;
  const today = options.data?.today ?? bankToday();
  const firstDay = addDays(today, minAhead);
  const lastDay = addDays(today, rules.maxDaysAhead);

  const [form, setForm] = useState({
    organisation: '', organisationType: '' as OrganisationType | '', city: '', venue: '', day: '', startTime: '09:00', endTime: '15:00', expectedDonors: '', contactPhone: '', notes: '',
  });
  const [problems, setProblems] = useState<Partial<Record<keyof typeof form, string>>>({});
  const [error, setError] = useState('');
  const [existing, setExisting] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (name: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [name]: event.target.value });

  /** The same checks the server makes, so mistakes show up next to the box they are in. */
  function check() {
    const found: typeof problems = {};
    const donors = Number(form.expectedDonors);
    if (form.organisation.trim().length < 3) found.organisation = t('Enter the name of the organisation, at least 3 letters');
    if (!form.organisationType) found.organisationType = t('Choose what kind of organisation it is');
    if (!form.city) found.city = t('Choose the city');
    if (form.venue.trim().length < 5) found.venue = t('Say where the drive will be held, for example "Main hall, Block B"');
    if (!form.day || form.day < firstDay || form.day > lastDay) {
      found.day =
        minAhead === 1
          ? t('Choose a day at least a day ahead, and within {max} days', { max: rules.maxDaysAhead })
          : t('Choose a day at least {n} days ahead, and within {max} days', { n: minAhead, max: rules.maxDaysAhead });
    }
    const times = /^\d{2}:\d{2}$/;
    if (!times.test(form.startTime) || form.startTime < rules.earliest) found.startTime = t('Start at {time} or later', { time: rules.earliest });
    if (!times.test(form.endTime) || form.endTime > rules.latest) found.endTime = t('End by {time}', { time: rules.latest });
    else if (!found.startTime && minutes(form.endTime) - minutes(form.startTime) < rules.minHours * 60) found.endTime = t('A drive lasts at least {n} hours', { n: rules.minHours });
    if (form.expectedDonors.trim() === '' || !Number.isInteger(donors) || donors < rules.minDonors || donors > rules.maxDonors) {
      found.expectedDonors = t('Enter a whole number from {min} to {max}', { min: rules.minDonors, max: rules.maxDonors });
    }
    if (form.contactPhone.trim() && !PHONE.test(form.contactPhone.trim())) found.contactPhone = t('Enter a mobile number like 0300-1234567');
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
      const created = await api<DriveForHost>('/drives', {
        method: 'POST',
        body: {
          ...form, organisation: form.organisation.trim(), venue: form.venue.trim(), expectedDonors: Number(form.expectedDonors),
          contactPhone: form.contactPhone.trim() || null, notes: form.notes.trim() || null,
        },
      });
      navigate(`/drives/${created.id}`, { state: { justSent: true } });
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && typeof e.data.driveId === 'string') setExisting(e.data.driveId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/drives" className="font-medium text-blue-800 underline">
          <span aria-hidden="true" className="rtl:hidden">← </span>
          <span aria-hidden="true" className="ltr:hidden">→ </span>
          {t('Blood drives')}
        </Link>
      </p>
      <PageTitle title={t('Host a blood drive')} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <form onSubmit={submit} className="space-y-5" noValidate>
            {error && (
              <Alert>
                {error}
                {existing && '. '}
                {existing && (
                  <Link to={`/drives/${existing}`} className="font-semibold underline">
                    {t('Open that drive')}
                  </Link>
                )}
              </Alert>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="organisation" label={t('Organisation')} hint={t('The university, company or group hosting the drive.')} maxLength={100} value={form.organisation} onChange={set('organisation')} error={problems.organisation} />
              <Select id="organisationType" label={t('Kind of organisation')} value={form.organisationType} onChange={set('organisationType')} error={problems.organisationType}>
                <option value="">{t('Choose…')}</option>
                {Object.entries(ORGANISATION_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </Select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Select id="city" label={t('City')} value={form.city} onChange={set('city')} error={problems.city}>
                <option value="">{t('Choose…')}</option>
                {(options.data?.cities ?? []).map((city) => (
                  <option key={city}>{city}</option>
                ))}
              </Select>
              <Field id="venue" label={t('Where in the building')} hint={t('For example "Main hall, Block B".')} maxLength={160} value={form.venue} onChange={set('venue')} error={problems.venue} />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="day" label={t('Day')} type="date" min={firstDay} max={lastDay} value={form.day} onChange={set('day')} error={problems.day} />
              <Field id="startTime" label={t('From')} type="time" min={rules.earliest} max={rules.latest} value={form.startTime} onChange={set('startTime')} error={problems.startTime} />
              <Field id="endTime" label={t('Until')} type="time" min={rules.earliest} max={rules.latest} value={form.endTime} onChange={set('endTime')} error={problems.endTime} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="expectedDonors"
                label={t('Donors you expect')}
                hint={t('{min} to {max}. An honest guess helps the team bring enough beds.', { min: rules.minDonors, max: rules.maxDonors })}
                type="number"
                inputMode="numeric"
                min={rules.minDonors}
                max={rules.maxDonors}
                value={form.expectedDonors}
                onChange={set('expectedDonors')}
                error={problems.expectedDonors}
              />
              <Field
                id="contactPhone"
                label={t('Mobile number for the day (optional)')}
                hint={t('Only the blood bank staff who arrange the drive can see it.')}
                type="tel"
                autoComplete="tel"
                placeholder="0300-1234567"
                value={form.contactPhone}
                onChange={set('contactPhone')}
                error={problems.contactPhone}
              />
            </div>

            <Field id="notes" label={t('Anything the team should know (optional)')} hint={t('Parking, lifts, which gate to use.')} maxLength={500} value={form.notes} onChange={set('notes')} />

            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={busy}>
                {busy ? t('Sending…') : t('Send the proposal')}
              </Button>
              <ButtonLink to="/drives" variant="secondary">
                {t('Cancel')}
              </ButtonLink>
            </div>
          </form>
        </Card>

        <Card title={t('What happens next')}>
          <ol className="list-decimal space-y-2 ps-5 text-sm text-slate-800">
            <li>{t('The blood bank reads your proposal and answers on the drive\'s page.')}</li>
            <li>{t('Once approved, the drive is on the public list and donors take places.')}</li>
            <li>{t('On the day a PCBB team brings the beds, the staff and the supplies.')}</li>
          </ol>
          <p className="mt-4 text-sm text-slate-700">
            {minAhead === 1
              ? t('You need a room with space for beds and a rest area, and a day at least one day ahead.')
              : t('You need a room with space for beds and a rest area, and a day at least {n} days ahead.', { n: minAhead })}{' '}
            {t('You can have {n} proposals waiting at a time.', { n: rules.maxOpenProposals })}
          </p>
          <p className="mt-3 text-sm">
            <Link to="/drives/mine" className="font-medium text-blue-800 underline">
              {t('Drives you have proposed')}
            </Link>
          </p>
        </Card>
      </div>
    </>
  );
}
