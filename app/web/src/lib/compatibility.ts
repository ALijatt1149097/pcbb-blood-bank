// Which blood groups can give red cells to which.
//
// The eight groups come from three markers that red cells may carry: A, B
// and Rh (the "+"). A person's body attacks a marker it does not have
// itself. So the one rule is: the donor's blood must not carry any marker
// that the recipient lacks. Everything below follows from that rule, which
// is why there is no table of 64 answers to keep correct by hand.
import { BLOOD_GROUPS } from '../api';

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
export const groupName = (group: BloodGroup): string => `${group.slice(0, -1)} ${group.endsWith('+') ? 'positive' : 'negative'}`;

/** One sentence that sums a group up. */
export function groupFact(group: BloodGroup): string {
  const gives = recipientsOf(group).length;
  const receives = donorsFor(group).length;
  if (gives === BLOOD_GROUPS.length) return `${group} is the universal donor: its red cells can be given to anyone.`;
  if (receives === BLOOD_GROUPS.length) return `${group} is the universal recipient: it can receive red cells from every group.`;
  return `${group} can give to ${gives} of the ${BLOOD_GROUPS.length} groups and receive from ${receives}.`;
}
