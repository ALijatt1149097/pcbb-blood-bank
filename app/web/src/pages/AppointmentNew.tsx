// Booking a visit, in three choices: where, which day, what time.
//
// The same screen changes an existing visit (opened with ?move=...), and is
// used by blood bank staff to book for a donor (opened with ?donor=..., or
// after finding the donor here).
//
// How it is meant to feel: everything that can be chosen is on the screen,
// and nothing that cannot. A full or closed day cannot be picked, and says
// why. Free places are shown before the choice, so "sorry, that is full"
// is a rare answer and not the normal one.
import { msg, rich, t } from '../lib/i18n';
import { reasonText } from '../components/DonorRecord';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  api, ApiError, errorMessage, type Availability, type BookingState, type Centre, type DayAvailability, type DonorSummary, type DonorVisits,
  type MyVisits, type Page, type SlotAvailability, type Visit,
} from '../api';
import { canWorkDesk, useAuth } from '../auth';
import { Alert, BloodBadge, Button, ButtonLink, Card, Field, PageTitle, Select } from '../components/ui';
import { BeforeYouCome } from '../components/visits';
import { formatDate } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { bookingReason, dayLong, dayName, dayNumber, monthName, timeText, weekColumn } from '../lib/visits';

const WEEKDAYS = [msg('Mon'), msg('Tue'), msg('Wed'), msg('Thu'), msg('Fri'), msg('Sat'), msg('Sun')];

// A choice drawn as a tile. The real radio button is still there for the
// keyboard and for screen readers. It is only moved out of sight.
const tile =
  'relative flex cursor-pointer flex-col items-center justify-center rounded-lg border border-slate-300 bg-white text-center ' +
  'hover:border-brand-600 has-[:checked]:border-brand-700 has-[:checked]:bg-brand-700 has-[:checked]:text-white ' +
  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-blue-700';
const tileOff = 'relative flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-center text-slate-600';

/** Why a day cannot be picked, or how many places it has. */
function dayState(day: DayAvailability, earliest: string | null): { pickable: boolean; note: string } {
  if (!day.open) return { pickable: false, note: t('Closed') };
  if (earliest && day.day < earliest) return { pickable: false, note: t('Too soon') };
  if (day.slots.every((slot) => slot.tooLate)) return { pickable: false, note: t('Over') };
  if (day.free === 0) return { pickable: false, note: t('Full') };
  return { pickable: true, note: t('{n} free', { n: day.free }) };
}

/** A month calendar with the days that can be booked. Weeks start on Monday. */
function DayPicker({ days, earliest, value, onChange, error }: { days: DayAvailability[]; earliest: string | null; value: string; onChange: (day: string) => void; error?: string }) {
  const months = useMemo(() => {
    const grouped = new Map<string, DayAvailability[]>();
    for (const day of days) grouped.set(monthName(day.day), [...(grouped.get(monthName(day.day)) ?? []), day]);
    return [...grouped];
  }, [days]);

  return (
    <fieldset aria-describedby={error ? 'day-error' : 'day-hint'}>
      <legend className="text-lg font-semibold">{t('2. Which day?')}</legend>
      <p id="day-hint" className="mt-1 text-sm text-slate-700">
        {t('Open Monday to Saturday. The number is how many places are still free that day.')}
      </p>
      {months.map(([month, list]) => (
        <div key={month} className="mt-4">
          <h3 className="text-sm font-semibold text-slate-800">{month}</h3>
          <div className="mt-2 grid grid-cols-7 gap-1 sm:gap-2" aria-hidden="true">
            {WEEKDAYS.map((name) => (
              <span key={name} className="text-center text-xs font-medium text-slate-600">
                {t(name)}
              </span>
            ))}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1 sm:gap-2">
            {/* Empty squares, so the first day sits under its weekday. */}
            {Array.from({ length: weekColumn(list[0]!.day) }, (_, n) => (
              <span key={n} />
            ))}
            {list.map((day) => {
              const { pickable, note } = dayState(day, earliest);
              return (
                <label key={day.day} className={`min-h-14 px-0.5 py-1 ${pickable ? tile : tileOff}`}>
                  <input
                    type="radio"
                    name="day"
                    className="sr-only"
                    value={day.day}
                    checked={value === day.day}
                    disabled={!pickable}
                    onChange={() => onChange(day.day)}
                    aria-label={`${dayName(day.day)}, ${note}`}
                  />
                  <span className="text-base font-bold tabular-nums" aria-hidden="true">
                    {dayNumber(day.day)}
                  </span>
                  <span className="text-xs leading-tight" aria-hidden="true">
                    {note}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ))}
      {earliest && days.some((day) => day.open && day.day < earliest) && (
        <p className="mt-3 text-sm text-slate-700">
          {t('"Too soon" days come before the next possible donation, which is on {date}. The body needs 12 weeks between donations.', { date: formatDate(earliest) })}
        </p>
      )}
      {error && (
        <p id="day-error" className="mt-2 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function SlotPicker({ day, value, onChange, error }: { day: DayAvailability | undefined; value: string; onChange: (slot: string) => void; error?: string }) {
  const parts: [string, SlotAvailability[]][] = day
    ? [
        [t('Morning'), day.slots.filter((slot) => slot.time < '12:00')],
        [t('Afternoon'), day.slots.filter((slot) => slot.time >= '12:00')],
      ]
    : [];
  return (
    <fieldset aria-describedby={error ? 'slot-error' : undefined}>
      <legend className="text-lg font-semibold">{t('3. What time?')}</legend>
      {!day ? (
        <p className="mt-1 text-sm text-slate-700">{t('Choose a day first. The free times of that day appear here.')}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-slate-700">
            {dayName(day.day)}. Each visit is half an hour. Giving blood itself takes about ten minutes.
          </p>
          {parts.map(
            ([name, slots]) =>
              slots.length > 0 && (
                <div key={name} className="mt-4">
                  <h3 className="text-sm font-semibold text-slate-800">{name}</h3>
                  <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {slots.map((slot) => {
                      const pickable = slot.left > 0 && !slot.tooLate;
                      const note = slot.tooLate ? t('Too late') : slot.left === 0 ? t('Full') : t('{n} left', { n: slot.left });
                      return (
                        <label key={slot.time} className={`min-h-14 px-1 py-1.5 ${pickable ? tile : tileOff}`}>
                          <input
                            type="radio"
                            name="slot"
                            className="sr-only"
                            value={slot.time}
                            checked={value === slot.time}
                            disabled={!pickable}
                            onChange={() => onChange(slot.time)}
                            aria-label={`${timeText(slot.time)}, ${note}`}
                          />
                          <span className="font-semibold tabular-nums" aria-hidden="true">
                            {timeText(slot.time)}
                          </span>
                          <span className="text-xs" aria-hidden="true">
                            {note}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ),
          )}
        </>
      )}
      {error && (
        <p id="slot-error" className="mt-2 text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** For staff: find the donor the visit is for, by CNIC or name. */
function FindDonor({ onPick }: { onPick: (donorId: string) => void }) {
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<DonorSummary[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (search.trim().length < 3) return setError(t('Type a complete CNIC, or at least three letters of the name'));
    setBusy(true);
    try {
      setFound((await api<Page<DonorSummary>>(`/donors?pageSize=8&search=${encodeURIComponent(search.trim())}`)).items);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t('Who is the visit for?')}>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3" noValidate>
        <div className="min-w-64 flex-1">
          <Field id="donorSearch" label={t('Donor\'s CNIC or name')} hint={t('A complete CNIC finds one person. A name finds everyone with that name.')} autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} error={error || undefined} />
        </div>
        <div className={error ? 'mb-12' : 'mb-6'}>
          <Button type="submit" disabled={busy}>
            {busy ? t('Searching…') : t('Find donor')}
          </Button>
        </div>
      </form>
      <div role="status">
        {found && found.length === 0 && (
          <p className="mt-4 text-sm text-slate-700">
            {rich('Nobody found. A person must be registered as a donor first: {link}.', {
              link: (
                <Link to="/donors/new" className="font-medium text-blue-800 underline">
                  {t('register a donor')}
                </Link>
              ),
            })}
          </p>
        )}
      </div>
      {found && found.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200">
          {found.map((donor) => (
            <li key={donor.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span>
                <bdi className="font-semibold">{donor.fullName}</bdi> <BloodBadge group={donor.bloodGroup} />
                <span className="block text-sm text-slate-600 tabular-nums">
                  <bdi>{donor.cnic}, {donor.city}</bdi>
                </span>
              </span>
              <Button type="button" variant="secondary" onClick={() => onPick(donor.id)} aria-label={t('Book for {name}, CNIC {cnic}', { name: donor.fullName, cnic: donor.cnic })}>
                {t('Book for this donor')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function AppointmentNew() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const desk = user ? canWorkDesk(user.role) : false;
  const moveId = params.get('move');
  const donorId = params.get('donor');

  // Who the visit is for, and whether they may book: a donor asks about
  // themselves, staff about the donor they picked.
  const mine = useLoad<MyVisits>(!desk ? '/appointments/mine' : null);
  const moving = useLoad<Visit>(moveId ? `/appointments/${moveId}` : null);
  // When staff change a visit, the donor is the one that visit belongs to.
  const whoId = donorId ?? moving.data?.donor?.id ?? null;
  const theirs = useLoad<DonorVisits>(desk && whoId ? `/appointments/for/${whoId}` : null);
  const centres = useLoad<{ centres: Centre[] }>('/appointments/centres');

  const booking: BookingState | undefined = desk ? theirs.data?.booking : mine.data?.booking;
  const forDonor = theirs.data?.donor;

  const [centreId, setCentreId] = useState('');
  const [day, setDay] = useState('');
  const [slot, setSlot] = useState('');
  const [problems, setProblems] = useState<{ centre?: string; day?: string; slot?: string }>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const errorBox = useRef<HTMLDivElement>(null);

  // Start at the centre of the visit being changed, or else the one in the donor's own city.
  const startCentre = moving.data?.centre.id ?? booking?.suggestedCentre ?? '';
  useEffect(() => {
    if (!centreId && startCentre) setCentreId(startCentre);
  }, [centreId, startCentre]);

  const availability = useLoad<Availability>(centreId ? `/appointments/availability?centre=${centreId}` : null);
  const days = availability.data?.centre.id === centreId ? availability.data.days : undefined;
  const chosenDay = days?.find((d) => d.day === day);
  const centre = centres.data?.centres.find((c) => c.id === centreId);

  if (!user) return null;

  const loadError = mine.error || theirs.error || moving.error || centres.error;
  const back = (
    <p className="mb-2 text-sm">
      <Link to="/appointments" className="font-medium text-blue-800 underline">
        <span aria-hidden="true" className="rtl:hidden">← </span>
        <span aria-hidden="true" className="ltr:hidden">→ </span>
        {t('Appointments')}
      </Link>
    </p>
  );

  // Staff first say whom the visit is for.
  if (desk && !donorId && !moveId) {
    return (
      <>
        {back}
        <PageTitle title={t('Book a visit for a donor')} />
        <FindDonor onPick={(id) => setParams({ donor: id })} />
      </>
    );
  }

  const title = moveId ? t('Change a visit') : forDonor ? t('Book a visit for {name}', { name: forDonor.fullName }) : t('Book a visit');
  const refused = !moveId && booking && !booking.allowed;
  const waiting = !loadError && ((!moveId && !booking) || (moveId && !moving.data));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const found: typeof problems = {};
    if (!centreId) found.centre = t('Choose a donation centre');
    if (!day) found.day = t('Choose a day');
    if (!slot) found.slot = day ? t('Choose a time') : t('Choose a day, then a time');
    setProblems(found);
    if (Object.keys(found).length > 0) {
      // Put the keyboard on the first choice that is still open.
      const first = found.centre ? 'centre' : found.day ? 'input[name="day"]:not(:disabled)' : 'input[name="slot"]:not(:disabled)';
      (first === 'centre' ? document.getElementById('centre') : document.querySelector<HTMLElement>(first))?.focus();
      return;
    }
    setBusy(true);
    try {
      const saved = moveId
        ? await api<Visit>(`/appointments/${moveId}/move`, { method: 'POST', body: { centreId, day, slot } })
        : await api<Visit>('/appointments', { method: 'POST', body: { centreId, day, slot, ...(desk && donorId ? { donorId } : {}) } });
      if (desk) navigate(`/appointments?centre=${saved.centre.id}&day=${saved.day}`);
      else navigate('/appointments', { state: moveId ? { moved: saved.id } : { booked: saved.id } });
    } catch (e) {
      setError(errorMessage(e));
      // Someone else took the last place meanwhile: show the places as they are now.
      if (e instanceof ApiError && e.status === 409) {
        setSlot('');
        availability.reload();
      }
      setBusy(false);
      errorBox.current?.focus();
    }
  }

  return (
    <>
      {back}
      <PageTitle title={title} tabTitle={moveId ? t('Change a visit') : t('Book a visit')} />
      {loadError && <Alert>{loadError}</Alert>}
      {waiting && <p className="text-slate-600">{t('Loading…')}</p>}

      {refused && (
        <Card>
          <h2 className="text-lg font-semibold">{t('A visit cannot be booked right now')}</h2>
          <p className="mt-1 text-slate-700">{bookingReason(booking.reason, reasonText)}.</p>
          <div className="mt-4">
            <ButtonLink to="/appointments" variant="secondary">
              {t('Back to appointments')}
            </ButtonLink>
          </div>
        </Card>
      )}

      {!refused && !waiting && !loadError && (
        <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card className="space-y-8">
            <div ref={errorBox} tabIndex={-1} className="empty:hidden">
              {error && <Alert>{error}</Alert>}
            </div>
            {moving.data && (
              <p className="text-slate-700">
                {rich('Now booked: {day} at {time}, {centre}. Choose the new centre, day or time. The appointment keeps its number.', {
                  day: <strong>{dayLong(moving.data.day)}</strong>,
                  time: <strong>{timeText(moving.data.slot)}</strong>,
                  centre: <bdi>{moving.data.centre.name}</bdi>,
                })}
              </p>
            )}

            <div>
              <h2 className="text-lg font-semibold">{t('1. Where?')}</h2>
              <div className="mt-2 max-w-md">
                <Select
                  id="centre"
                  label={t('Donation centre')}
                  hint={centre ? centre.address : undefined}
                  value={centreId}
                  error={problems.centre}
                  onChange={(e) => {
                    setCentreId(e.target.value);
                    setSlot('');
                  }}
                >
                  {!centreId && <option value="">{t('Choose…')}</option>}
                  {(centres.data?.centres ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {availability.error && <Alert>{availability.error}</Alert>}
            {centreId && !days && !availability.error && <p className="text-slate-600">{t('Loading the free places…')}</p>}
            {days && (
              <>
                <DayPicker
                  days={days}
                  earliest={booking?.earliestDay ?? null}
                  value={day}
                  error={problems.day}
                  onChange={(value) => {
                    setDay(value);
                    setSlot('');
                    setProblems({});
                  }}
                />
                <SlotPicker
                  day={chosenDay}
                  value={slot}
                  error={problems.slot}
                  onChange={(value) => {
                    setSlot(value);
                    setProblems({});
                  }}
                />
              </>
            )}
          </Card>

          <div className="space-y-6">
            <Card title={forDonor ? t('The visit') : t('Your visit')}>
              {/* Read out as it fills in, so the choice can be checked before it is sent. */}
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm" aria-live="polite">
                {forDonor && (
                  <>
                    <dt className="text-slate-600">{t('For')}</dt>
                    <dd className="font-medium">
                      {forDonor.fullName} <BloodBadge group={forDonor.bloodGroup} />
                    </dd>
                  </>
                )}
                <dt className="text-slate-600">{t('Where')}</dt>
                <dd className="font-medium">{centre ? <bdi>{centre.name}</bdi> : t('Not chosen yet')}</dd>
                <dt className="text-slate-600">{t('Day')}</dt>
                <dd className="font-medium">{day ? dayLong(day) : t('Not chosen yet')}</dd>
                <dt className="text-slate-600">{t('Time')}</dt>
                <dd className="font-medium">{slot ? t('{from} to {to}', { from: timeText(slot), to: timeText(chosenDay?.slots.find((s) => s.time === slot)?.ends ?? slot) }) : t('Not chosen yet')}</dd>
              </dl>
              <div className="mt-5 flex flex-wrap gap-3">
                <Button type="submit" disabled={busy}>
                  {busy ? t('Saving…') : moveId ? t('Change the visit') : t('Book this visit')}
                </Button>
                <ButtonLink to="/appointments" variant="secondary">
                  {moveId ? t('Keep it as it is') : t('Cancel')}
                </ButtonLink>
              </div>
              <p className="mt-3 text-sm text-slate-600">{t('Free of charge. It can be changed or cancelled at any time before the visit.')}</p>
            </Card>
            <Card title={t('Before the visit')}>
              <BeforeYouCome />
            </Card>
          </div>
        </form>
      )}
    </>
  );
}
