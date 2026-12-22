// "Is the system well?" for the admin control panel: the API itself, the
// database and the ID service, each with how long it took to answer.
//
// Nothing here is secret, but it describes the inside of the system, so only
// a super admin is shown it (see routes/admin.ts). The public /api/health
// says "ok" and nothing more.
import { config } from '../config.js';
import { prisma } from './prisma.js';

const startedAt = new Date();

export interface PartHealth {
  ok: boolean;
  /** How long the part took to answer, in milliseconds. */
  ms: number | null;
  /** In plain words, what went wrong. Null when all is well. */
  problem: string | null;
}

/** Runs a check and times it. A check that throws, or takes too long, is a part that is down. */
async function timed(check: () => Promise<unknown>, timeoutMs: number, problem: string): Promise<PartHealth> {
  const began = performance.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      check(),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    return { ok: true, ms: Math.round(performance.now() - began), problem: null };
  } catch {
    return { ok: false, ms: null, problem };
  } finally {
    clearTimeout(timer);
  }
}

async function databaseSizeBytes(): Promise<number | null> {
  try {
    const rows = await prisma.$queryRaw<{ bytes: bigint }[]>`select pg_database_size(current_database()) as bytes`;
    return rows[0] ? Number(rows[0].bytes) : null;
  } catch {
    return null;
  }
}

export async function systemHealth() {
  const [database, idService, sizeBytes] = await Promise.all([
    timed(() => prisma.$queryRaw`select 1`, 3000, 'The database did not answer'),
    timed(
      async () => {
        const response = await fetch(`${config.nadraUrl}/health`, { signal: AbortSignal.timeout(3000) });
        if (!response.ok) throw new Error(`status ${response.status}`);
      },
      3000,
      'The ID service did not answer. New accounts and donor registration will not work until it does',
    ),
    databaseSizeBytes(),
  ]);
  return {
    checkedAt: new Date().toISOString(),
    api: {
      ok: true,
      version: config.version,
      startedAt: startedAt.toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      node: process.version,
      // Memory the API process holds right now. The live server gives it 512 MB.
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    },
    database: { ...database, sizeBytes },
    idService,
  };
}
