// The announcement an administrator can put at the top of every page, from
// Admin > Site settings. Nothing is drawn while there is none.
//
// The words are shown as plain text. Whatever is typed into the admin
// screen, it can never run as code in a visitor's browser.
import { Megaphone, Siren } from 'lucide-react';
import { useSite, type PublicSite } from '../lib/site';

export function AnnouncementBar({ announcement }: { announcement: NonNullable<PublicSite['announcement']> }) {
  const urgent = announcement.tone === 'URGENT';
  const Icon = urgent ? Siren : Megaphone;
  return (
    // Not role="alert": it is on every page, and a screen reader should not
    // be interrupted by it each time a page opens. It is a named region instead.
    <aside aria-label="Announcement" className={`on-dark px-4 py-2 text-sm text-white ${urgent ? 'bg-brand-700' : 'bg-blue-900'}`}>
      <p className="mx-auto flex max-w-4xl items-start justify-center gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {/* The word carries the meaning, so it does not depend on the colour. */}
          <strong className="font-semibold">{urgent ? 'Urgent' : 'Notice'}:</strong> {announcement.text}
        </span>
      </p>
    </aside>
  );
}

export function SiteNotice() {
  const site = useSite();
  return site?.announcement ? <AnnouncementBar announcement={site.announcement} /> : null;
}
