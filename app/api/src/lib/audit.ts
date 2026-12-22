// Writes one line to the audit log. Called for every sensitive action so we
// can later answer "who did what, and when".
//
// Never put a full CNIC, a password or a code in `detail`. The log is read
// by auditors, and it must not become a second copy of the personal data.
import type { Request } from 'express';
import { prisma } from './prisma.js';

export async function audit(
  req: Request,
  action: string,
  entity: string,
  entityId?: string,
  detail?: string,
): Promise<void> {
  await prisma.auditLog.create({
    data: { userId: req.user?.id, action, entity, entityId, detail, ip: req.ip },
  });
}
