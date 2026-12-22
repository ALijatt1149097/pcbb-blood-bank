// The boxes that describe how often a patient needs blood. Used when a
// hospital registers a patient and again when it changes the schedule.
import { addDays } from '../lib/eligibility';
import { today } from '../lib/format';
import { Field, Select } from './ui';

// The same limits the server applies (app/api/src/lib/matchRules.ts).
export const INTERVAL_DAYS = { min: 14, max: 42, usual: 28 };
export const MAX_BAGS_PER_VISIT = 3;
const MAX_DAYS_AHEAD = 2 * INTERVAL_DAYS.max;
const DAYS_BETWEEN_DONATIONS = 84;

export interface ScheduleForm {
  unitsPerVisit: string;
  intervalDays: string;
  nextVisitOn: string;
  notes: string;
}

export type ScheduleProblems = Partial<Record<keyof ScheduleForm, string>>;

export const blankSchedule = (): ScheduleForm => ({ unitsPerVisit: '1', intervalDays: String(INTERVAL_DAYS.usual), nextVisitOn: '', notes: '' });

/** The same checks the server makes, so a mistake shows next to the box it is in. */
export function checkSchedule(form: ScheduleForm): ScheduleProblems {
  const found: ScheduleProblems = {};
  const units = Number(form.unitsPerVisit);
  const interval = Number(form.intervalDays);
  if (!Number.isInteger(units) || units < 1 || units > MAX_BAGS_PER_VISIT) found.unitsPerVisit = `Choose 1 to ${MAX_BAGS_PER_VISIT} bags`;
  if (!Number.isInteger(interval) || interval < INTERVAL_DAYS.min || interval > INTERVAL_DAYS.max) {
    found.intervalDays = `Enter a whole number of days from ${INTERVAL_DAYS.min} to ${INTERVAL_DAYS.max}`;
  }
  if (!form.nextVisitOn || form.nextVisitOn < today() || form.nextVisitOn > addDays(today(), MAX_DAYS_AHEAD)) {
    found.nextVisitOn = `Choose a date from today up to ${MAX_DAYS_AHEAD} days ahead`;
  }
  return found;
}

/** What the API expects for the schedule part of a plan. */
export const scheduleBody = (form: ScheduleForm) => ({
  unitsPerVisit: Number(form.unitsPerVisit),
  intervalDays: Number(form.intervalDays),
  nextVisitOn: form.nextVisitOn,
  notes: form.notes.trim() || null,
});

/** How many regular donors a schedule needs. The same sum as the server's. Null while the boxes are not filled in properly. */
export function donorsNeeded(form: ScheduleForm): number | null {
  const units = Number(form.unitsPerVisit);
  const interval = Number(form.intervalDays);
  if (!Number.isInteger(units) || units < 1 || !Number.isInteger(interval) || interval < INTERVAL_DAYS.min || interval > INTERVAL_DAYS.max) return null;
  return Math.ceil(DAYS_BETWEEN_DONATIONS / interval) * units + 1;
}

export function ScheduleFields({
  form, problems, onChange,
}: {
  form: ScheduleForm;
  problems: ScheduleProblems;
  onChange: (form: ScheduleForm) => void;
}) {
  const set = (name: keyof ScheduleForm) => (e: { target: { value: string } }) => onChange({ ...form, [name]: e.target.value });
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select id="unitsPerVisit" label="Bags at each transfusion" value={form.unitsPerVisit} onChange={set('unitsPerVisit')} error={problems.unitsPerVisit}>
          {Array.from({ length: MAX_BAGS_PER_VISIT }, (_, index) => (
            <option key={index + 1} value={index + 1}>
              {index + 1}
            </option>
          ))}
        </Select>
        <Field
          id="intervalDays"
          label="Days between transfusions"
          hint={`${INTERVAL_DAYS.min} to ${INTERVAL_DAYS.max}. Most patients come every ${INTERVAL_DAYS.usual} days.`}
          type="number"
          inputMode="numeric"
          min={INTERVAL_DAYS.min}
          max={INTERVAL_DAYS.max}
          value={form.intervalDays}
          onChange={set('intervalDays')}
          error={problems.intervalDays}
        />
      </div>
      <Field
        id="nextVisitOn"
        label="Date of the next transfusion"
        type="date"
        min={today()}
        max={addDays(today(), MAX_DAYS_AHEAD)}
        value={form.nextVisitOn}
        onChange={set('nextVisitOn')}
        error={problems.nextVisitOn}
      />
      <Field
        id="notes"
        label="Notes for the blood bank (optional)"
        hint="For example the usual ward. No names or other personal details."
        maxLength={300}
        value={form.notes}
        onChange={set('notes')}
        error={problems.notes}
      />
    </>
  );
}
