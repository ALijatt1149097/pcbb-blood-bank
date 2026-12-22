// Hospital blood requests: what the routes share. How a request is
// described to the web app, and how bags are chosen for it.
import type { Appeal, BloodRequest, BloodUnit, Prisma, RequestEvent, RequestStatus, Role } from '@prisma/client';
import { appealNumberOf, stateOf } from './appeals.js';
import { supplyOrder, type BloodGroup } from './compatibility.js';
import { bankToday, dayString } from './dates.js';
import { feeFor } from './payments.js';
import { requestNumberOf } from './stock.js';

/** Requests that are still on their way. The rest are finished, one way or another. */
export const OPEN_STATUSES: RequestStatus[] = ['PENDING', 'APPROVED', 'DISPATCHED'];

const isBank = (role: Role): boolean => role === 'SUPER_ADMIN' || role === 'BANK_STAFF';

type RequestRow = BloodRequest & { hospital: { name: string; city: string } };

/** One line of a list of requests. */
export function requestSummary(row: RequestRow) {
  return {
    id: row.id,
    number: requestNumberOf(row),
    hospital: row.hospital.name,
    hospitalCity: row.hospital.city,
    patientRef: row.patientRef,
    bloodGroup: row.bloodGroup,
    unitsRequested: row.unitsRequested,
    unitsApproved: row.unitsApproved,
    urgency: row.urgency,
    reason: row.reason,
    neededBy: dayString(row.neededBy),
    status: row.status,
    createdAt: row.createdAt,
  };
}

type RequestForDetail = RequestRow & {
  requestedBy: { fullName: string };
  events: (RequestEvent & { by: { fullName: string; role: Role } | null })[];
  units: BloodUnit[];
  appeal: Pick<Appeal, 'id' | 'serial' | 'createdAt' | 'status' | 'neededBy'> | null;
  /** The successful payment, when there is one. */
  payments: { id: string; amountRupees: number }[];
};

/**
 * One request in full, for the person asking. `can` lists what that person
 * may do with it right now, so the screen shows exactly the buttons that
 * will work. The routes check again when a button is pressed.
 */
export function requestDetail(row: RequestForDetail, viewer: { role: Role; hospitalId: string | null }) {
  const bank = isBank(viewer.role);
  const ownHospital = viewer.role === 'HOSPITAL_STAFF' && viewer.hospitalId === row.hospitalId;
  // Hospitals see the bags they are getting, by number. Opening a bag's own
  // page (with its donor) is for the blood bank, so they get no link to it.
  const linksToStock = viewer.role !== 'HOSPITAL_STAFF';
  return {
    ...requestSummary(row),
    ward: row.ward,
    notes: row.notes,
    decisionNote: row.decisionNote,
    requestedBy: row.requestedBy.fullName,
    events: row.events.map((event) => ({
      kind: event.kind,
      at: event.createdAt,
      by: event.by?.fullName ?? null,
      byRole: event.by?.role ?? null,
      note: event.note,
    })),
    units: row.units.map((unit) => ({
      id: linksToStock ? unit.id : null,
      bagNumber: unit.bagNumber,
      bloodGroup: unit.bloodGroup,
      expiresOn: dayString(unit.expiresOn),
      status: unit.status,
    })),
    // The public appeal for donors that the hospital posted for this request, if it did.
    appeal: row.appeal ? { id: row.appeal.id, number: appealNumberOf(row.appeal), state: stateOf(row.appeal) } : null,
    // The simulated processing fee. It is due once the blood has arrived, never before.
    fee:
      row.status === 'DELIVERED'
        ? { amountRupees: row.payments[0]?.amountRupees ?? feeFor(row), paymentId: row.payments[0]?.id ?? null }
        : null,
    can: {
      pay: ownHospital && row.status === 'DELIVERED' && row.payments.length === 0,
      approve: bank && row.status === 'PENDING',
      reject: bank && row.status === 'PENDING',
      release: bank && row.status === 'APPROVED',
      dispatch: bank && row.status === 'APPROVED',
      cancel: ownHospital && (row.status === 'PENDING' || row.status === 'APPROVED'),
      deliver: ownHospital && row.status === 'DISPATCHED',
      // While the blood has not left the blood bank, the hospital may also ask the public for donors.
      appeal: ownHospital && !row.appeal && (row.status === 'PENDING' || row.status === 'APPROVED'),
    },
  };
}

export const requestInclude = {
  hospital: { select: { name: true, city: true } },
  requestedBy: { select: { fullName: true } },
  events: { orderBy: { createdAt: 'asc' }, include: { by: { select: { fullName: true, role: true } } } },
  units: { orderBy: [{ expiresOn: 'asc' }, { bagNumber: 'asc' }] },
  appeal: { select: { id: true, serial: true, createdAt: true, status: true, neededBy: true } },
  payments: { where: { status: 'PAID' }, select: { id: true, amountRupees: true } },
} satisfies Prisma.BloodRequestInclude;

// ------------------------------------------------------------ Choosing bags

type Db = Prisma.TransactionClient;

/**
 * A bag is of use to a request when it is tested, not promised to anyone
 * else, and still in date on the day the patient needs it.
 */
function usableFor(request: { neededBy: Date }, today: Date): Prisma.BloodUnitWhereInput {
  const lastDayNeeded = request.neededBy > today ? request.neededBy : today;
  return { status: 'AVAILABLE', expiresOn: { gte: lastDayNeeded } };
}

/** How many usable bags there are for this request: of the patient's own group, and of each other safe group. */
export async function stockFor(db: Db, request: { bloodGroup: string; neededBy: Date }, today: Date = bankToday()) {
  const [own, ...others] = supplyOrder(request.bloodGroup as BloodGroup);
  const rows = await db.bloodUnit.groupBy({
    by: ['bloodGroup'],
    where: { ...usableFor(request, today), bloodGroup: { in: [own!, ...others] } },
    _count: { _all: true },
  });
  const counts = new Map(rows.map((row) => [row.bloodGroup, row._count._all]));
  const compatible = others.map((bloodGroup) => ({ bloodGroup, available: counts.get(bloodGroup) ?? 0 })).filter((g) => g.available > 0);
  return {
    sameGroup: counts.get(own!) ?? 0,
    compatible: compatible.reduce((sum, g) => sum + g.available, 0),
    compatibleGroups: compatible,
  };
}

/**
 * Chooses `count` bags for a request and returns them. Two rules:
 *
 *   1. First expiring, first out. Within a group the bag closest to its
 *      expiry date goes first, so as little blood as possible is wasted.
 *   2. Own group first. Other safe groups are used only when asked for
 *      (`allowCompatible`), and then in the order supplyOrder() gives,
 *      which keeps O negative for last.
 *
 * It may return fewer bags than asked for. The caller decides what to do then.
 */
export async function pickUnits(
  db: Db,
  request: { bloodGroup: string; neededBy: Date },
  count: number,
  allowCompatible: boolean,
  today: Date = bankToday(),
): Promise<{ id: string; bloodGroup: string }[]> {
  const groups = supplyOrder(request.bloodGroup as BloodGroup);
  const picked: { id: string; bloodGroup: string }[] = [];
  for (const bloodGroup of allowCompatible ? groups : groups.slice(0, 1)) {
    if (picked.length >= count) break;
    picked.push(
      ...(await db.bloodUnit.findMany({
        where: { ...usableFor(request, today), bloodGroup },
        orderBy: [{ expiresOn: 'asc' }, { bagNumber: 'asc' }],
        take: count - picked.length,
        select: { id: true, bloodGroup: true },
      })),
    );
  }
  return picked;
}
