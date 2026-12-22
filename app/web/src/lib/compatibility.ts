// Which blood groups can give red cells to which.
//
// The eight groups come from three markers that red cells may carry: A, B
// and Rh (the "+"). A person's body attacks a marker it does not have
// itself. So the one rule is: the donor's blood must not carry any marker
// that the recipient lacks. Everything below follows from that rule, which
// is why there is no table of 64 answers to keep correct by hand.
import { BLOOD_GROUPS } from '../api';
import { screenLang, t } from './i18n';

export type BloodGroup = (typeof BLOOD_GROUPS)[number];

/** The markers on the red cells of a group: "AB+" carries all three, "O-" none. */
function markers(group: BloodGroup) {
  return { a: group.includes('A'), b: group.includes('B'), rh: group.endsWith('+') };
}

/** True when red cells from `donor` are safe for `recipient`. */
export function canGiveTo(donor: BloodGroup, recipient: BloodGroup): boolean {
  const from = markers(donor);
  const to = markers(recipient);
  return (!from.a || to.a) && (!from.b || to.b) && (!from.rh || to.rh);
}

/** The groups that can receive red cells from `group`. */
export const recipientsOf = (group: BloodGroup): BloodGroup[] => BLOOD_GROUPS.filter((g) => canGiveTo(group, g));

/** The groups whose red cells `group` can receive. */
export const donorsFor = (group: BloodGroup): BloodGroup[] => BLOOD_GROUPS.filter((g) => canGiveTo(g, group));

/** "O-" becomes "O negative", for screen readers, which would otherwise skip the sign. */
export const groupName = (group: BloodGroup): string => `${group.slice(0, -1)} ${group.endsWith('+') ? t('positive') : t('negative')}`;

/**
 * Keeps a group's sign on its right side inside an Urdu sentence. Without
 * the invisible marks a right-to-left line would draw "O+" as "+O". In
 * English it changes nothing.
 */
export const ltr = (group: string): string => (screenLang() === 'ur' ? `\u2066${group}\u2069` : group);

/** One sentence that sums a group up. */
export function groupFact(group: BloodGroup): string {
  const gives = recipientsOf(group).length;
  const receives = donorsFor(group).length;
  if (gives === BLOOD_GROUPS.length) return t('{group} is the universal donor: its red cells can be given to anyone.', { group: ltr(group) });
  if (receives === BLOOD_GROUPS.length) return t('{group} is the universal recipient: it can receive red cells from every group.', { group: ltr(group) });
  return t('{group} can give to {gives} of the {all} groups and receive from {receives}.', { group: ltr(group), gives, all: BLOOD_GROUPS.length, receives });
}
