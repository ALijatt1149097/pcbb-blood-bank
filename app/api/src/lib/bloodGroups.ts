// The eight blood groups. In a file of its own, with nothing else in it, so
// that every part of the API (and the demo data script) can use the list
// without pulling in anything it does not need.
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];
