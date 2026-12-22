// Pieces for showing one person's blood record. Used on the donor's own
// dashboard and on the staff view of a donor, so both look the same.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Donation, DonorDetail } from '../api';
import { formatDate } from '../lib/format';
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
      <strong>{eligible ? '✓ Can donate today.' : 'Cannot donate today.'}</strong>{' '}
      {eligible
        ? donor.lastDonationAt
          ? `Last donation was on ${formatDate(donor.lastDonationAt)}.`
          : 'No donations on record yet.'
        : reason.replace(/\d{4}-\d{2}-\d{2}/, (d) => formatDate(d))}
    </div>
  );
}

export function DonorFacts({ donor }: { donor: DonorDetail }) {
  const rows: [string, ReactNode][] = [
    ['Blood group', <BloodBadge group={donor.bloodGroup} />],
    ['CNIC', <span className="tabular-nums">{donor.cnic}</span>],
    ['Identity', donor.nadraVerified ? '✓ Verified with NADRA' : 'Not verified'],
    ['Gender', donor.gender === 'M' ? 'Male' : 'Female'],
    ...(donor.dateOfBirth ? ([['Date of birth', formatDate(donor.dateOfBirth)]] as [string, ReactNode][]) : []),
    ...(donor.fatherName ? ([["Father's name", donor.fatherName]] as [string, ReactNode][]) : []),
    ['Mobile', <span className="tabular-nums">{donor.phone}</span>],
    ['City', donor.city],
    ...(donor.address ? ([['Address', donor.address]] as [string, ReactNode][]) : []),
    ['Last donation', formatDate(donor.lastDonationAt)],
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
    return <p className="text-sm text-slate-600">No donations on record yet.</p>;
  }
  return (
    // On a narrow screen the table scrolls sideways inside this frame. The frame can
    // take the keyboard, so someone without a mouse can scroll it with the arrow keys.
    <div className="overflow-x-auto rounded-lg border border-slate-200" tabIndex={0} role="region" aria-label="Donations">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-100 text-slate-700">
          <tr>
            <th scope="col" className="px-4 py-2">Date</th>
            <th scope="col" className="px-4 py-2">Bag number</th>
            <th scope="col" className="px-4 py-2">Volume</th>
            <th scope="col" className="px-4 py-2">Haemoglobin</th>
            <th scope="col" className="px-4 py-2">Where</th>
            {showStaff && <th scope="col" className="px-4 py-2">Recorded by</th>}
            {showStaff && <th scope="col" className="px-4 py-2">The bag now</th>}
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
                  d.bagNumber ?? <span className="text-slate-600">For an appeal</span>
                )}
              </td>
              <td className="px-4 py-2 tabular-nums">{d.volumeMl} ml</td>
              <td className="px-4 py-2 tabular-nums">{d.hemoglobin != null ? `${d.hemoglobin.toFixed(1)} g/dL` : '–'}</td>
              <td className="px-4 py-2">
                {d.location}
                {d.notes && <span className="block text-slate-600">{d.notes}</span>}
              </td>
              {showStaff && <td className="px-4 py-2">{d.recordedBy ?? '–'}</td>}
              {showStaff && (
                <td className="px-4 py-2">
                  {/* Whether it is in date is shown on the bag's own page. Here the stage is enough. */}
                  {d.unit ? <UnitChip unit={{ status: d.unit.status, expired: false }} /> : <span className="text-slate-600">{d.forAppeal ? 'Went to the patient' : 'No bag on record'}</span>}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
