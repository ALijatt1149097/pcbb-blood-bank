// Writes one line to the audit log. Called for every sensitive action so we
// can later answer "who did what, and when".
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
