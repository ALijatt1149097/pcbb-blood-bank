// A quick "can I donate?" check. It runs in the visitor's browser with the
// rules the server sends: nothing typed here leaves the device.
import { useState, type FormEvent } from 'react';
import { CalendarClock, CircleCheck } from 'lucide-react';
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
    <div className="flex flex-col rounded-3xl bg-slate-100 p-6 sm:p-10">
      <h3 className="font-display text-3xl font-extrabold tracking-tight text-slate-950">Can I donate today?</h3>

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

      <p className="mt-auto pt-6 text-sm text-slate-600">
        Staff still measure your haemoglobin on the day: it must be {rules.minHemoglobin} g/dL or more.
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
