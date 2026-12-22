// Pieces for showing one person's blood record. Used on the donor's own
// dashboard and on the staff view of a donor, so both look the same.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Donation, DonorDetail } from '../api';
import { formatDate } from '../lib/format';
import { t } from '../lib/i18n';
import { UnitChip } from './supply';
import { BloodBadge } from './ui';

/** Green when the person may donate today, amber with the reason when not. */
/** Whether the donor may give blood today. `plain` writes it as a line of text without a coloured box, for the donor's own first screen. */
export function EligibilityNote({ donor, plain = false }: { donor: DonorDetail; plain?: boolean }) {
  const { eligible, reason } = donor.eligibility;
  return (
    <div
      role="status"
      className={
        plain
          ? `text-base ${eligible ? 'text-green-900' : 'text-amber-950'}`
          : `rounded-lg border px-4 py-3 text-sm ${eligible ? 'border-green-300 bg-green-50 text-green-900' : 'border-amber-300 bg-amber-50 text-amber-950'}`
      }
    >
      <strong>{eligible ? t('✓ Can donate today.') : t('Cannot donate today.')}</strong>{' '}
      {eligible
        ? donor.lastDonationAt
          ? t('Last donation was on {date}.', { date: formatDate(donor.lastDonationAt) })
          : t('No donations on record yet.')
        : reasonText(reason)}
    </div>
  );
}

/**
 * The server gives the reason as an English sentence (app/api/src/lib/rules.ts).
 * Its three sentences are recognised here, so they can be shown in Urdu too.
 * Anything else is shown as it came.
 */
export function reasonText(reason: string): string {
  const soon = /^Too soon after the last donation\. Eligible again on (\d{4}-\d{2}-\d{2})$/.exec(reason);
  if (soon) return t('Too soon after the last donation. Eligible again on {date}', { date: formatDate(soon[1]) });
  const young = /^Donors must be at least (\d+) years old$/.exec(reason);
  if (young) return t('Donors must be at least {age} years old', { age: young[1] });
  const old = /^Donors must be (\d+) or younger$/.exec(reason);
  if (old) return t('Donors must be {age} or younger', { age: old[1] });
  return reason.replace(/\d{4}-\d{2}-\d{2}/, (d) => formatDate(d));
}

export function DonorFacts({ donor }: { donor: DonorDetail }) {
  const rows: [string, ReactNode][] = [
    [t('Blood group'), <BloodBadge group={donor.bloodGroup} />],
    [t('CNIC'), <bdi className="tabular-nums">{donor.cnic}</bdi>],
    [t('Identity'), donor.nadraVerified ? t('✓ Verified with NADRA') : t('Not verified')],
    [t('Gender'), donor.gender === 'M' ? t('Male') : t('Female')],
    ...(donor.dateOfBirth ? ([[t('Date of birth'), formatDate(donor.dateOfBirth)]] as [string, ReactNode][]) : []),
    ...(donor.fatherName ? ([[t('Father\'s name'), donor.fatherName]] as [string, ReactNode][]) : []),
    [t('Mobile'), <bdi className="tabular-nums">{donor.phone}</bdi>],
    [t('City'), donor.city],
    ...(donor.address ? ([[t('Address'), donor.address]] as [string, ReactNode][]) : []),
    [t('Last donation'), formatDate(donor.lastDonationAt)],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-slate-600">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A person's donations. `showStaff` adds what only staff see: who recorded
 * each donation, and where its bag is now (with a link to the bag).
 */
export function DonationTable({ donations, showStaff }: { donations: Donation[]; showStaff?: boolean }) {
  if (donations.length === 0) {
    return <p className="text-sm text-slate-600">{t('No donations on record yet.')}</p>;
  }
  return (
    // On a narrow screen the table scrolls sideways inside this frame. The frame can
    // take the keyboard, so someone without a mouse can scroll it with the arrow keys.
    <div className="overflow-x-auto rounded-lg border border-slate-200" tabIndex={0} role="region" aria-label={t('Donations')}>
      <table className="w-full text-start text-sm">
        <thead className="bg-slate-100 text-slate-700">
          <tr>
            <th scope="col" className="px-4 py-2">{t('Date')}</th>
            <th scope="col" className="px-4 py-2">{t('Bag number')}</th>
            <th scope="col" className="px-4 py-2">{t('Volume')}</th>
            <th scope="col" className="px-4 py-2">{t('Haemoglobin')}</th>
            <th scope="col" className="px-4 py-2">{t('Where')}</th>
            {showStaff && <th scope="col" className="px-4 py-2">{t('Recorded by')}</th>}
            {showStaff && <th scope="col" className="px-4 py-2">{t('The bag now')}</th>}
          </tr>
        </thead>
        <tbody>
          {donations.map((d) => (
            <tr key={d.id} className="border-t border-slate-200">
              <td className="whitespace-nowrap px-4 py-2 font-medium">{formatDate(d.donatedAt)}</td>
              <td className="whitespace-nowrap px-4 py-2 tabular-nums">
                {showStaff && d.unit ? (
                  <Link to={`/stock/${d.unit.id}`} className="text-blue-800 underline">
                    {d.bagNumber}
                  </Link>
                ) : (
                  d.bagNumber ?? <span className="text-slate-600">{t('For an appeal')}</span>
                )}
              </td>
              <td className="px-4 py-2 tabular-nums">
                <bdi>{d.volumeMl} ml</bdi>
              </td>
              <td className="px-4 py-2 tabular-nums">
                <bdi>{d.hemoglobin != null ? `${d.hemoglobin.toFixed(1)} g/dL` : '–'}</bdi>
              </td>
              <td className="px-4 py-2">
                {d.location}
                {d.notes && <span className="block text-slate-600">{d.notes}</span>}
              </td>
              {showStaff && <td className="px-4 py-2">{d.recordedBy ?? '–'}</td>}
              {showStaff && (
                <td className="px-4 py-2">
                  {/* Whether it is in date is shown on the bag's own page. Here the stage is enough. */}
                  {d.unit ? <UnitChip unit={{ status: d.unit.status, expired: false }} /> : <span className="text-slate-600">{d.forAppeal ? t('Went to the patient') : t('No bag on record')}</span>}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
