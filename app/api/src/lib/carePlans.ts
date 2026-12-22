// Thalassaemia care plans: a patient who needs blood every few weeks, and
// the small panel of regular donors matched to them.
//
// The idea in numbers. A donor may give once in 12 weeks. A patient who is
// transfused every 4 weeks therefore needs three donors per bag, taking
// turns, plus one in reserve. This file works out how many donors a plan
// needs, whose turn it is for each coming transfusion, and how a plan is
// described to the hospital, to the blood bank and to a donor.
//
// Who sees what is the heart of it. The hospital knows its patient and sees
// only how many donors stand behind them. The donor knows the hospital and
// the blood group and nothing else. Only the blood bank sees both sides.
import type { CarePlan, CarePlanDonor, PanelStatus, Prisma, Role } from '@prisma/client';
import { addDays, bankToday, dayString } from './dates.js';
import { DONATE_WINDOW_DAYS, PANEL_RESERVE, VISITS_AHEAD } from './matchRules.js';
import { MIN_DAYS_BETWEEN_DONATIONS, nextEligibleDate } from './rules.js';

export const planNumberOf = (plan: { serial: number; createdAt: Date }): string =>
  `PLAN-${plan.createdAt.getUTCFullYear()}-${String(plan.serial).padStart(6, '0')}`;

/** Statuses in which a donor holds a place on a panel. */
export const ON_PANEL: PanelStatus[] = ['INVITED', 'ACTIVE'];

/** The invitations a donor still has to answer. */
export const openInvitations = (donorId: string): Prisma.CarePlanDonorWhereInput => ({ donorId, status: 'INVITED', plan: { status: 'ACTIVE' } });

/**
 * How many donors a plan needs so that someone is always free to give:
 * the number of turns it takes one donor to come round again, times the
 * bags per transfusion, plus the reserve.
 */
export const panelNeeded = (plan: { intervalDays: number; unitsPerVisit: number }): number =>
  Math.ceil(MIN_DAYS_BETWEEN_DONATIONS / plan.intervalDays) * plan.unitsPerVisit + PANEL_RESERVE;

// ----------------------------------------------------------------- Rotation

export interface PanelDonor {
  /** The id of the panel membership. */
  id: string;
  donorId: string;
  fullName: string;
  /** The first day the donor may give again. Null for someone who has never given. */
  nextEligibleOn: Date | null;
}

export interface Turn {
  memberId: string;
  donorId: string;
  fullName: string;
  /** The days between which this donor should give. */
  giveFrom: Date;
  giveTo: Date;
}

export interface Visit {
  date: Date;
  /**
   * COVERED     enough panel donors are free to give in time.
   * SHORT       some or all of the bags have no donor yet.
   * FROM_STOCK  too close (or already past) for a donation to be tested in
   *             time: this one is met from the blood bank's shelf.
   */
  state: 'COVERED' | 'SHORT' | 'FROM_STOCK';
  turns: Turn[];
  /** Bags that nobody on the panel can give in time. */
  missing: number;
}

/**
 * Whose turn it is for each of the coming transfusions.
 *
 * For every transfusion there is a window in which the blood should be
 * given (DONATE_WINDOW_DAYS). The donors who are free in that window and
 * have waited longest take the turn, and are then set aside for 12 weeks.
 * It is a plan, not a promise: it is worked out afresh from each donor's
 * real last donation every time the screen is opened.
 */
export function rotation(
  plan: { nextVisitOn: Date; intervalDays: number; unitsPerVisit: number },
  panel: PanelDonor[],
  today: Date = bankToday(),
  visits: number = VISITS_AHEAD,
): Visit[] {
  const freeFrom = new Map(panel.map((donor) => [donor.id, donor.nextEligibleOn && donor.nextEligibleOn > today ? donor.nextEligibleOn : today]));
  const schedule: Visit[] = [];
  for (let k = 0; k < visits; k++) {
    const date = addDays(plan.nextVisitOn, k * plan.intervalDays);
    const opens = addDays(date, -DONATE_WINDOW_DAYS.earliest);
    const closes = addDays(date, -DONATE_WINDOW_DAYS.latest);
    if (closes < today) {
      schedule.push({ date, state: 'FROM_STOCK', turns: [], missing: plan.unitsPerVisit });
      continue;
    }
    const free = panel
      .filter((donor) => freeFrom.get(donor.id)! <= closes)
      .sort((x, y) => freeFrom.get(x.id)!.getTime() - freeFrom.get(y.id)!.getTime() || x.id.localeCompare(y.id))
      .slice(0, plan.unitsPerVisit);
    const turns = free.map((donor) => {
      const earliest = freeFrom.get(donor.id)!;
      const giveFrom = earliest > opens ? earliest : opens;
      freeFrom.set(donor.id, addDays(giveFrom, MIN_DAYS_BETWEEN_DONATIONS));
      return { memberId: donor.id, donorId: donor.donorId, fullName: donor.fullName, giveFrom, giveTo: closes };
    });
    schedule.push({ date, state: turns.length === plan.unitsPerVisit ? 'COVERED' : 'SHORT', turns, missing: plan.unitsPerVisit - turns.length });
  }
  return schedule;
}

// ------------------------------------------------------------ What goes out

export const planInclude = {
  hospital: { select: { name: true, city: true } },
  createdBy: { select: { fullName: true } },
  panel: {
    include: { donor: { select: { id: true, fullName: true, bloodGroup: true, city: true, lastDonationAt: true, userId: true } } },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.CarePlanInclude;

type PlanRow = Prisma.CarePlanGetPayload<{ include: typeof planInclude }>;
type MemberRow = PlanRow['panel'][number];

const isBank = (role: Role): boolean => role === 'SUPER_ADMIN' || role === 'BANK_STAFF';
/** Who may see which donors stand behind a patient. Never the hospital. */
const seesDonors = (role: Role): boolean => isBank(role) || role === 'AUDITOR';

const activeDonors = (row: PlanRow): PanelDonor[] =>
  row.panel
    .filter((member) => member.status === 'ACTIVE')
    .map((member) => ({ id: member.id, donorId: member.donor.id, fullName: member.donor.fullName, nextEligibleOn: nextEligibleDate(member.donor.lastDonationAt) }));

/** The schedule of a plan as it stands today. A plan that is paused or ended has none. */
const scheduleOf = (row: PlanRow, today: Date): Visit[] => (row.status === 'ACTIVE' ? rotation(row, activeDonors(row), today) : []);

function panelCounts(row: PlanRow) {
  const count = (status: PanelStatus) => row.panel.filter((member) => member.status === status).length;
  const needed = panelNeeded(row);
  const active = count('ACTIVE');
  return { needed, active, invited: count('INVITED'), short: Math.max(0, needed - active) };
}

/** One line of a list of plans. Safe for the hospital: numbers only about the panel. */
export function planSummary(row: PlanRow, today: Date = bankToday()) {
  const schedule = scheduleOf(row, today);
  return {
    id: row.id,
    number: planNumberOf(row),
    hospital: row.hospital.name,
    hospitalCity: row.hospital.city,
    patientRef: row.patientRef,
    bloodGroup: row.bloodGroup,
    unitsPerVisit: row.unitsPerVisit,
    intervalDays: row.intervalDays,
    nextVisitOn: dayString(row.nextVisitOn),
    lastVisitOn: dayString(row.lastVisitOn),
    visitsDone: row.visitsDone,
    status: row.status,
    // The date has gone by and nobody recorded the transfusion or moved it.
    overdue: row.status === 'ACTIVE' && row.nextVisitOn < today,
    panel: panelCounts(row),
    nextVisitState: schedule[0]?.state ?? null,
    createdAt: row.createdAt,
  };
}

function memberView(row: PlanRow, member: MemberRow) {
  return {
    id: member.id,
    donorId: member.donor.id,
    fullName: member.donor.fullName,
    bloodGroup: member.donor.bloodGroup,
    sameGroup: member.donor.bloodGroup === row.bloodGroup,
    city: member.donor.city,
    hasAccount: member.donor.userId !== null,
    status: member.status,
    invitedAt: member.createdAt,
    respondedAt: member.respondedAt,
    byStaff: member.byStaff,
    nextEligibleOn: dayString(nextEligibleDate(member.donor.lastDonationAt)),
  };
}

/**
 * One plan in full, for the person asking. The hospital gets the schedule
 * with "covered" or "short" for each transfusion. The blood bank also gets
 * the names: who is on the panel and whose turn it is.
 */
export function planDetail(row: PlanRow, viewer: { role: Role; hospitalId: string | null }, today: Date = bankToday()) {
  const named = seesDonors(viewer.role);
  const ownHospital = viewer.role === 'HOSPITAL_STAFF' && viewer.hospitalId === row.hospitalId;
  const bank = isBank(viewer.role);
  const live = row.status !== 'ENDED';
  return {
    ...planSummary(row, today),
    notes: row.notes,
    createdBy: row.createdBy.fullName,
    schedule: scheduleOf(row, today).map((visit) => ({
      date: dayString(visit.date),
      state: visit.state,
      missing: visit.missing,
      donors: visit.turns.length,
      turns: named
        ? visit.turns.map((turn) => ({ donorId: turn.donorId, fullName: turn.fullName, giveFrom: dayString(turn.giveFrom), giveTo: dayString(turn.giveTo) }))
        : null,
    })),
    members: named ? row.panel.map((member) => memberView(row, member)) : null,
    can: {
      edit: ownHospital && live,
      recordVisit: ownHospital && row.status === 'ACTIVE',
      pause: ownHospital && row.status === 'ACTIVE',
      resume: ownHospital && row.status !== 'ACTIVE',
      end: ownHospital && live,
      invite: bank && row.status === 'ACTIVE',
    },
  };
}

type OwnMembership = CarePlanDonor & { plan: CarePlan & { hospital: { name: string; city: string }; panel: MemberRow[] } };

/**
 * A donor's place on a panel, as the donor sees it: the hospital, the blood
 * group, how often, and when their own next turn is. Nothing that could
 * name the patient, and nothing about the other donors.
 */
export function ownMembershipView(row: OwnMembership, today: Date = bankToday()) {
  const plan = { ...row.plan, createdBy: { fullName: '' } } as PlanRow;
  const turn =
    row.status === 'ACTIVE'
      ? scheduleOf(plan, today)
          .flatMap((visit) => visit.turns.map((entry) => ({ ...entry, date: visit.date })))
          .find((entry) => entry.memberId === row.id)
      : undefined;
  return {
    id: row.id,
    status: row.status,
    hospital: row.plan.hospital.name,
    city: row.plan.hospital.city,
    patientGroup: row.plan.bloodGroup,
    intervalDays: row.plan.intervalDays,
    paused: row.plan.status === 'PAUSED',
    invitedAt: row.createdAt,
    respondedAt: row.respondedAt,
    nextTurn: turn ? { giveFrom: dayString(turn.giveFrom), giveTo: dayString(turn.giveTo), transfusionOn: dayString(turn.date) } : null,
  };
}
