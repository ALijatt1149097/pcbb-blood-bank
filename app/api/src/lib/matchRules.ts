// The numbers behind emergency alerts, the family circle and thalassaemia
// care plans, in one place. Change them here and every screen, check and
// test follows.

// ---------------------------------------------------------- Emergency alerts

/** How far from the hospital's city a donor may live and still count as "nearby". */
export const NEARBY_KM = 50;
/** The most donors one alert goes to. The best matches are taken first. */
export const ALERT_MAX_DONORS = 40;
/**
 * A donor who was alerted is left in peace for this long, whatever happens.
 * Without it, a busy day (or a misused account) could fill a donor's phone,
 * and people who are pestered switch alerts off for good.
 */
export const ALERT_QUIET_HOURS = 24;
/** How long an alert keeps asking, by urgency. After that it closes by itself. */
export const ALERT_OPEN_HOURS = { EMERGENCY: 12, URGENT: 24 } as const;
export type AlertUrgency = keyof typeof ALERT_OPEN_HOURS;
export const ALERT_URGENCIES = Object.keys(ALERT_OPEN_HOURS) as AlertUrgency[];

// ------------------------------------------------------------- Family circle

export const MAX_FAMILY_MEMBERS = 12;
export const FAMILY_RELATIONS = ['PARENT', 'SPOUSE', 'CHILD', 'SIBLING', 'GRANDPARENT', 'RELATIVE', 'FRIEND'] as const;
export type FamilyRelation = (typeof FAMILY_RELATIONS)[number];
/**
 * A count of people smaller than this is never shown as a number to someone
 * outside the blood bank. "2 donors with AB- in Quetta" points at two people;
 * "fewer than 5" does not.
 */
export const SMALL_COUNT = 5;

// ------------------------------------------------ Thalassaemia care plans
//
// A person with thalassaemia major is transfused every two to five weeks for
// life. Four weeks is the usual gap.
export const CARE_INTERVAL_DAYS = { min: 14, max: 42, usual: 28 };
export const CARE_MAX_UNITS_PER_VISIT = 3;
/** One donor more than the sums need, for the day someone is ill or away. */
export const PANEL_RESERVE = 1;
/**
 * When a panel donor should give for a transfusion: at the earliest this
 * many days before it (thalassaemia patients do best with fresh blood), and
 * at the latest this many days before (the lab needs time to test the bag).
 */
export const DONATE_WINDOW_DAYS = { earliest: 7, latest: 2 };
/** A donor gives for one patient at a time. */
export const MAX_PANELS_PER_DONOR = 1;
/** How many transfusions ahead the plan screen shows. */
export const VISITS_AHEAD = 6;
/** How many suggested donors the blood bank is shown at a time. */
export const MAX_CANDIDATES = 20;
