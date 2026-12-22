// Pick a blood group and see who can receive its red cells, and whose it can
// receive. The answers come from one rule (lib/compatibility.ts), not from a
// table typed in by hand.
import { useState } from 'react';
import { Check } from 'lucide-react';
import { BLOOD_GROUPS } from '../../api';
import { donorsFor, groupFact, groupName, ltr, recipientsOf, type BloodGroup } from '../../lib/compatibility';
import { t } from '../../lib/i18n';

export function CompatibilityExplorer() {
  // O+ is the most common group among PCBB's donors, so the tool opens on it.
  const [group, setGroup] = useState<BloodGroup>('O+');
  const givesTo = recipientsOf(group);
  const receivesFrom = donorsFor(group);

  return (
    <div className="flex flex-col rounded-3xl bg-slate-100 p-6 sm:p-10">
      <h3 className="font-display text-3xl font-extrabold tracking-tight text-slate-950">{t('Who can your blood help?')}</h3>

      <fieldset className="mt-6">
        <legend className="text-sm font-semibold text-slate-900">{t('Your blood group')}</legend>
        {/* The eight groups keep their usual order, left to right, in both languages. */}
        <div dir="ltr" className="mt-2 grid grid-cols-4 gap-2">
          {BLOOD_GROUPS.map((g) => (
            <label key={g} className="cursor-pointer">
              <input
                type="radio"
                name="compatibility-group"
                value={g}
                checked={g === group}
                onChange={() => setGroup(g)}
                className="peer sr-only"
              />
              <span className="flex min-h-12 items-center justify-center rounded-xl border border-slate-500 bg-white font-display text-lg font-bold text-slate-800 transition-colors hover:border-brand-600 peer-checked:border-brand-600 peer-checked:bg-brand-600 peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-700">
                {/* Screen readers often skip the "+" or "-", so they get the group in words. */}
                <span aria-hidden="true">{g}</span>
                <span className="sr-only">{groupName(g)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* Read out when the choice changes, so the answer is not only visual. */}
      <div className="mt-6 space-y-5" aria-live="polite">
        <GroupRow title={t('{group} can give to', { group: ltr(group) })} chosen={givesTo} />
        <GroupRow title={t('{group} can receive from', { group: ltr(group) })} chosen={receivesFrom} />
        <p className="rounded-xl bg-brand-50 px-4 py-3 text-sm font-medium text-brand-900">{groupFact(group)}</p>
      </div>

      <p className="mt-auto pt-6 text-sm text-slate-600">
        {t('For red cells. Hospitals always test the two bloods together before a transfusion.')}
      </p>
    </div>
  );
}

/** All eight groups in a row, with the ones that match filled in and ticked. */
function GroupRow({ title, chosen }: { title: string; chosen: BloodGroup[] }) {
  return (
    <div>
      <p className="text-sm font-semibold text-slate-900">
        {title} <span className="font-normal text-slate-600">({t('{n} of {all}', { n: chosen.length, all: BLOOD_GROUPS.length })})</span>
      </p>
      <p className="sr-only">{chosen.map(groupName).join(', ')}.</p>
      <ul dir="ltr" className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-8" aria-hidden="true">
        {BLOOD_GROUPS.map((g) => {
          const match = chosen.includes(g);
          return (
            <li
              key={g}
              className={`flex h-10 items-center justify-center gap-0.5 rounded-lg text-sm font-bold ${
                match ? 'bg-green-100 text-green-900 ring-1 ring-green-300' : 'bg-white text-slate-600 line-through decoration-slate-400'
              }`}
            >
              {match && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
              {g}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
