// A quick "can I donate?" check. It runs in the visitor's browser with the
// rules the server sends: nothing typed here leaves the device.
import { useState, type FormEvent } from 'react';
import { CalendarClock, CircleCheck, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../auth';
import { asWeeks, quickCheck, type DonationRules, type QuickCheck } from '../../lib/eligibility';
import { formatDate, today } from '../../lib/format';
import { Button, Field } from '../ui';

export function EligibilityCheck({ rules }: { rules: DonationRules }) {
  const { user } = useAuth();
  const [age, setAge] = useState('');
  const [lastDonation, setLastDonation] = useState('');
  const [ageError, setAgeError] = useState('');
  const [dateError, setDateError] = useState('');
  const [result, setResult] = useState<QuickCheck | null>(null);

  const wait = asWeeks(rules.daysBetweenDonations);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setResult(null);
    const years = Number(age.trim());
    const ageProblem = !/^\d{1,3}$/.test(age.trim()) || years < 1 || years > 120 ? 'Enter your age in whole years, for example 32' : '';
    const dateProblem = lastDonation && lastDonation > today() ? 'The date of your last donation cannot be in the future' : '';
    setAgeError(ageProblem);
    setDateError(dateProblem);
    if (ageProblem || dateProblem) {
      // Put the keyboard on the first box that needs fixing.
      document.getElementById(ageProblem ? 'check-age' : 'check-last')?.focus();
      return;
    }
    setResult(quickCheck({ age: years, lastDonation: lastDonation || null, today: today() }, rules));
  }

  return (
    <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <h3 className="font-display text-2xl font-bold tracking-tight text-slate-950">Can I donate today?</h3>
      <p className="mt-2 text-slate-700">Two questions tell you whether your age and timing are right, before you make the trip.</p>

      <form onSubmit={onSubmit} noValidate className="mt-6 grid gap-4 sm:grid-cols-2">
        <Field
          id="check-age"
          label="Your age"
          hint="In whole years."
          inputMode="numeric"
          autoComplete="off"
          maxLength={3}
          value={age}
          error={ageError}
          onChange={(e) => {
            setAge(e.target.value);
            setResult(null);
          }}
        />
        <Field
          id="check-last"
          label="Your last blood donation"
          hint="Leave empty if you have never given blood."
          type="date"
          max={today()}
          value={lastDonation}
          error={dateError}
          onChange={(e) => {
            setLastDonation(e.target.value);
            setResult(null);
          }}
        />
        <div className="sm:col-span-2">
          <Button type="submit" className="w-full sm:w-auto">
            Check
          </Button>
        </div>
      </form>

      {/* The answer is read out by screen readers when it appears. */}
      <div role="status" className="mt-4 empty:mt-0">
        {result && <Answer result={result} rules={rules} signedIn={user !== null} />}
      </div>

      <div className="mt-6 border-t border-slate-200 pt-5">
        <p className="text-sm font-semibold text-slate-900">The rules PCBB applies</p>
        <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
          <li>
            Aged {rules.minAge} to {rules.maxAge - 1}. You can give until the day you turn {rules.maxAge}.
          </li>
          <li>
            At least {wait} ({rules.daysBetweenDonations} days) since your last whole blood donation.
          </li>
          <li>Haemoglobin of {rules.minHemoglobin} g/dL or more, measured by staff on the day.</li>
        </ul>
      </div>

      <p className="mt-auto flex items-start gap-2 pt-5 text-sm text-slate-600">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        This check runs on your own device. Nothing you type here is sent or saved.
      </p>
    </div>
  );
}

function Answer({ result, rules, signedIn }: { result: QuickCheck; rules: DonationRules; signedIn: boolean }) {
  if (result.outcome === 'eligible') {
    return (
      <div className="rounded-xl border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-950">
        <p className="flex items-center gap-2 font-semibold">
          <CircleCheck className="h-5 w-5 shrink-0 text-green-700" aria-hidden="true" />
          Yes, your age and timing are right to donate today.
        </p>
        <p className="mt-1">
          At the blood bank, staff will measure your haemoglobin (it must be {rules.minHemoglobin} g/dL or more) and
          ask about your health before you give.
          {!signedIn && ' Create an account first and your donation goes straight onto your record.'}
        </p>
      </div>
    );
  }
  const message =
    result.outcome === 'too-young'
      ? { title: `Not yet. Donors must be at least ${rules.minAge}.`, text: `You can give blood once you are ${rules.minAge}.` }
      : result.outcome === 'too-old'
        ? {
            title: `PCBB accepts donors until they turn ${rules.maxAge}.`,
            text: 'Thank you for wanting to help. You can still encourage family and friends to give.',
          }
        : {
            title: `Not yet. You can give again from ${formatDate(result.nextDate)}.`,
            text: `That is ${result.daysLeft} ${result.daysLeft === 1 ? 'day' : 'days'} from today. PCBB asks for ${asWeeks(rules.daysBetweenDonations)} between whole blood donations, so your body has time to recover.`,
          };
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <p className="flex items-center gap-2 font-semibold">
        <CalendarClock className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        {message.title}
      </p>
      <p className="mt-1">{message.text}</p>
    </div>
  );
}
