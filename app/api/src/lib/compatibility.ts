// Which blood groups can give red cells to which. The server uses it to
// choose bags for a hospital request.
//
// The eight groups come from three markers that red cells may carry: A, B
// and Rh (the "+"). A person's body attacks a marker it does not have
// itself. So the one rule is: the donor's blood must not carry any marker
// that the patient lacks. The home page explains the same rule to visitors
// (app/web/src/lib/compatibility.ts). This copy is the one that decides.
import { BLOOD_GROUPS, type BloodGroup } from './bloodGroups.js';

export type { BloodGroup };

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

/**
 * The groups a patient can be given, in the order the blood bank should use
 * them: the patient's own group first, then the other safe groups, starting
 * with the one that is of use to the fewest other patients. O negative can
 * help everyone, so it always comes last and is kept for those who can take
 * nothing else.
 */
export function supplyOrder(patient: BloodGroup): BloodGroup[] {
  const others = BLOOD_GROUPS.filter((g) => g !== patient && canGiveTo(g, patient));
  // sort() keeps the order of BLOOD_GROUPS for groups that tie.
  others.sort((x, y) => recipientsOf(x).length - recipientsOf(y).length);
  return [patient, ...others];
}

export const isBloodGroup = (value: string): value is BloodGroup => (BLOOD_GROUPS as readonly string[]).includes(value);
