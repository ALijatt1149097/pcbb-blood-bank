// Site settings: the few things an administrator can change while the site
// is running, from the admin control panel, without deploying a new version.
//
//   announcement   a short message shown at the top of every page
//   registration   whether visitors may create new accounts
//
// They live in the database (the Setting table), one row each, so they
// survive a restart and a new deploy. Every page of the site asks for them,
// so the answer is kept in memory for a short while and thrown away the
// moment an administrator changes something.
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from './prisma.js';
import { remember } from './remember.js';

export const ANNOUNCEMENT_MAX_LENGTH = 240;
export const ANNOUNCEMENT_TONES = ['INFO', 'URGENT'] as const;

// Plain text only. The web app shows it as text, never as HTML, so even an
// administrator's account in the wrong hands cannot plant a script here.
const announcementSchema = z.object({
  enabled: z.boolean(),
  text: z.string().trim().max(ANNOUNCEMENT_MAX_LENGTH, `Keep the announcement under ${ANNOUNCEMENT_MAX_LENGTH} characters`),
  tone: z.enum(ANNOUNCEMENT_TONES, { message: 'Choose how the announcement should look' }),
});

const registrationSchema = z.object({
  open: z.boolean(),
  // What a visitor is told while sign-up is paused.
  message: z.string().trim().max(ANNOUNCEMENT_MAX_LENGTH, `Keep the message under ${ANNOUNCEMENT_MAX_LENGTH} characters`),
});

export const settingSchemas = { announcement: announcementSchema, registration: registrationSchema };
export type SettingKey = keyof typeof settingSchemas;
export type Announcement = z.infer<typeof announcementSchema>;
export type Registration = z.infer<typeof registrationSchema>;
export interface SiteSettings {
  announcement: Announcement;
  registration: Registration;
}

export const DEFAULT_PAUSED_MESSAGE = 'Creating new accounts is paused for the moment. Please try again later.';

/** What applies until an administrator changes something. */
const DEFAULTS: SiteSettings = {
  announcement: { enabled: false, text: '', tone: 'INFO' },
  registration: { open: true, message: DEFAULT_PAUSED_MESSAGE },
};

/** Reads one stored value. Anything unreadable falls back to the default, so a bad row can never take the site down. */
function read<K extends SettingKey>(key: K, stored: string | undefined): SiteSettings[K] {
  if (stored === undefined) return DEFAULTS[key];
  try {
    const parsed = settingSchemas[key].safeParse(JSON.parse(stored));
    return parsed.success ? (parsed.data as SiteSettings[K]) : DEFAULTS[key];
  } catch {
    return DEFAULTS[key];
  }
}

/** How long the settings are reused before the database is asked again. */
const SETTINGS_SECONDS = 30;

export const siteSettings = remember(SETTINGS_SECONDS, async (): Promise<SiteSettings> => {
  const rows = await prisma.setting.findMany();
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  return {
    announcement: read('announcement', stored.get('announcement')),
    registration: read('registration', stored.get('registration')),
  };
});

/** Saves one setting and makes every page see it at once. */
export async function saveSetting<K extends SettingKey>(key: K, value: SiteSettings[K], userId: string): Promise<void> {
  const data = { value: JSON.stringify(value), updatedById: userId };
  await prisma.setting.upsert({ where: { key }, update: data, create: { key, ...data } });
  siteSettings.forget();
}

/** When each setting was last changed, and by whom. For the admin screen. */
export async function settingHistory(): Promise<Record<SettingKey, { updatedAt: Date; updatedBy: string | null } | null>> {
  const rows = await prisma.setting.findMany();
  const people = await prisma.user.findMany({
    where: { id: { in: rows.map((row) => row.updatedById).filter((id): id is string => id !== null) } },
    select: { id: true, fullName: true },
  });
  const nameOf = new Map(people.map((person) => [person.id, person.fullName]));
  const find = (key: SettingKey) => {
    const row = rows.find((r) => r.key === key);
    return row ? { updatedAt: row.updatedAt, updatedBy: row.updatedById ? (nameOf.get(row.updatedById) ?? null) : null } : null;
  };
  return { announcement: find('announcement'), registration: find('registration') };
}

/** The part of the settings every visitor may know. */
export function publicSite(settings: SiteSettings) {
  const { announcement, registration } = settings;
  return {
    announcement: announcement.enabled && announcement.text ? { text: announcement.text, tone: announcement.tone } : null,
    registrationOpen: registration.open,
    registrationMessage: registration.open ? null : registration.message || DEFAULT_PAUSED_MESSAGE,
    // 'open': the sign-up forms also ask for name, gender and city (see lib/identity.ts).
    idCheck: config.idCheck,
  };
}
