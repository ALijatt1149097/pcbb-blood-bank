// The numbers behind invites, the university leaderboard and the "reached a
// hospital" updates, in one place. Change them here.

// ------------------------------------------------------------------ Invites
//
// Points are earned when the invited friend gives blood for the first time
// after joining, never for signing up alone. A sign-up costs nothing to
// fake; a donation needs a real person at the blood bank with their CNIC.
//
// One donation is worth 100 points in the donor levels (lib/rewards.ts,
// when that is on the main branch), so an invite is worth half a donation:
// giving blood stays the main way up.
export const INVITE_POINTS_INVITER = 50;
export const INVITE_POINTS_FRIEND = 50;
/** How long after creating an account a person can still enter a friend's invite code. */
export const INVITE_WINDOW_DAYS = 14;

/**
 * The letters and digits an invite code is made of. No 0, O, 1, I or L, so
 * a code read out loud or copied by hand cannot be mistaken.
 */
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** 31 possible characters, 8 of them: about 850 billion codes. Guessing one is hopeless. */
export const INVITE_CODE_LENGTH = 8;

// -------------------------------------------------------------- Leaderboard
/** A donor can change university this often, so nobody hops to whichever is winning. */
export const CAMPUS_CHANGE_DAYS = 30;
/**
 * A university is listed once it has this many members. With one or two
 * members a row would be a count of one known person's donations, which is
 * that person's record made public. From three up, a number cannot be
 * traced to one of them.
 */
export const LEADERBOARD_MIN_MEMBERS = 3;

// ------------------------------------------------------------------- Impact
/**
 * Whether the update names the hospital ("reached City General Hospital,
 * Lahore") or only the city ("reached a hospital in Lahore"). It never says
 * which patient, ward, request or reason. Blood services that send such
 * messages usually name the hospital, and it means more to the donor. Set
 * this to false to tell the city only.
 */
export const IMPACT_NAMES_HOSPITAL = true;
