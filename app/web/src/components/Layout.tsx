// The frame around every signed-in screen: top bar, menu, footer.
//
// The menu is one list, sorted into a few named groups so that a person
// reads four short headings instead of fourteen links in a row. On a wide
// screen it stands down the left side. On a phone or tablet it stays
// folded away behind a "Menu" button, so the page itself comes first.
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Menu as MenuIcon, X } from 'lucide-react';
import { ROLE_LABELS, type Role } from '../api';
import {
  canOverseeAppeals,
  canReadDonors,
  canSeeActivity,
  canSeeRequests,
  canSeeStock,
  canSeeVisits,
  canWorkDesk,
  hasCommunity,
  hasOwnAppeals,
  isDonor,
  isSuperAdmin,
  useAuth,
} from '../auth';
import { canSeeGifts, canSeeRides, isPartnerShop } from '../lib/care';
import { canSeeAlerts, canSeeCarePlans } from '../lib/matching';
import { canSeeForecast } from '../lib/outreach';
import { InviteCarryOver, useUnseenUpdates } from './community';
import { MatchingLinks, useInbox } from './matching';
import { ThemeSwitch } from './ThemeSwitch';
import { Button } from './ui';

// How one menu link looks. The page a person is on gets the red tint.
const link = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-10 items-center rounded-lg px-3 py-2 text-sm font-medium ${
    isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-700 hover:bg-slate-100'
  }`;

/** One named group of menu links. A group with nothing in it for this role is left out by the caller. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = `menu-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <div role="group" aria-labelledby={id} className="break-inside-avoid pb-5">
      <p id={id} className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
        {title}
      </p>
      {children}
    </div>
  );
}

/** The small red number beside a link, for things waiting on the person. */
function Count({ count, what }: { count: number; what: string }) {
  if (count === 0) return null;
  return (
    <span className="ml-1.5 rounded-full bg-brand-600 px-1.5 py-0.5 text-xs font-bold tabular-nums text-white">
      {count}
      <span className="sr-only"> {what}</span>
    </span>
  );
}

/** The grouped links for one role. Every link shows only to a role that may open it. */
function MenuLinks({ role, unseen, inbox }: { role: Role; unseen: number; inbox: { alerts: number; invitations: number } }) {
  // A partner shop has one screen, its till, so its menu stays that short.
  if (isPartnerShop(role)) {
    return (
      <Group title="Your shop">
        <NavLink to="/gifts/till" className={link}>
          Gift till
        </NavLink>
        <NavLink to="/account" className={link}>
          My account
        </NavLink>
      </Group>
    );
  }

  const donor = isDonor(role);
  const urgent = donor || canSeeAlerts(role) || canSeeCarePlans(role) || hasOwnAppeals(role) || canOverseeAppeals(role);
  const bloodWork = canReadDonors(role) || canSeeStock(role) || canSeeRequests(role) || canSeeForecast(role);
  const oversight = (canSeeActivity(role) && !isSuperAdmin(role)) || isSuperAdmin(role);

  return (
    <>
      <div className="break-inside-avoid pb-5">
        <NavLink to="/dashboard" end className={link}>
          {donor ? 'My record' : 'Dashboard'}
        </NavLink>
      </div>

      {/* Staff: the blood itself. A donor has none of these. */}
      {bloodWork && (
        <Group title="Blood">
          {canReadDonors(role) && (
            <NavLink to="/donors" className={link}>
              Donors
            </NavLink>
          )}
          {canSeeStock(role) && (
            <NavLink to="/stock" className={link}>
              Stock
            </NavLink>
          )}
          {canSeeRequests(role) && (
            <NavLink to="/requests" className={link}>
              Requests
            </NavLink>
          )}
          {canSeeForecast(role) && (
            <NavLink to="/forecast" className={link}>
              Forecast
            </NavLink>
          )}
        </Group>
      )}

      {/* Everything about coming in to give blood. */}
      <Group title={donor ? 'Give blood' : 'Donor visits'}>
        {canSeeVisits(role) && (
          <NavLink to="/appointments" className={link}>
            Appointments
          </NavLink>
        )}
        {canWorkDesk(role) && (
          <NavLink to="/desk" className={link}>
            Desk
          </NavLink>
        )}
        <NavLink to="/drives" className={link}>
          Drives
        </NavLink>
        {canSeeRides(role) && (
          <NavLink to="/rides" className={link}>
            Rides
          </NavLink>
        )}
        {!donor && canSeeGifts(role) && (
          <NavLink to="/gifts" className={link}>
            Gifts
          </NavLink>
        )}
        <NavLink to="/map" className={link}>
          Map
        </NavLink>
      </Group>

      {/* Someone needs blood now, or needs it every few weeks. */}
      {urgent && (
        <Group title={donor ? 'Help someone' : 'Urgent needs'}>
          <MatchingLinks role={role} inbox={inbox} className={link} />
          {hasOwnAppeals(role) && (
            <NavLink to="/appeals/mine" className={link}>
              Appeals
            </NavLink>
          )}
          {canOverseeAppeals(role) && (
            <NavLink to="/appeals/manage" className={link}>
              Appeals
            </NavLink>
          )}
        </Group>
      )}

      {/* A donor's own things. */}
      {donor && (
        <Group title="Yours">
          <NavLink to="/card" className={link}>
            My card
          </NavLink>
          <NavLink to="/rewards" className={link}>
            Rewards
          </NavLink>
          {canSeeGifts(role) && (
            <NavLink to="/gifts" className={link}>
              Gifts
            </NavLink>
          )}
          {hasCommunity(role) && (
            <NavLink to="/community" className={link}>
              Community
              <Count count={unseen} what={unseen === 1 ? 'new update' : 'new updates'} />
            </NavLink>
          )}
        </Group>
      )}

      {/* The auditor reads the activity log. The super admin finds it inside Admin. */}
      {oversight && (
        <Group title="Oversight">
          {canSeeActivity(role) && !isSuperAdmin(role) && (
            <NavLink to="/activity" className={link}>
              Activity log
            </NavLink>
          )}
          {isSuperAdmin(role) && (
            <NavLink to="/admin" className={link}>
              Admin
            </NavLink>
          )}
        </Group>
      )}

      <div className="break-inside-avoid pb-5">
        <NavLink to="/account" className={link}>
          My account
        </NavLink>
      </div>
    </>
  );
}

export function Layout() {
  const { user, signOut } = useAuth();
  const { pathname } = useLocation();
  // Whether the folded menu is open. Only matters below the wide-screen size.
  const [open, setOpen] = useState(false);
  // How many "your blood reached a hospital" updates a donor has not read yet.
  const unseen = useUnseenUpdates(user?.role);
  // How many alerts and invitations are waiting for a donor's answer.
  const inbox = useInbox(user?.role);

  // Choosing a link moves to another screen, so the folded menu closes again.
  useEffect(() => setOpen(false), [pathname]);

  // The Escape key closes the folded menu, as people expect of anything that opens.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!user) return null;

  // With the menu folded, the Menu button carries the count, so nothing waiting goes unseen.
  const waiting = unseen + inbox.alerts + inbox.invitations;
  const who = `${ROLE_LABELS[user.role]}${user.hospital ? `, ${user.hospital}` : ''}`;

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-20 focus:rounded focus:bg-white focus:p-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[88rem] items-center gap-3 px-4 py-2.5">
          <Link
            to={isPartnerShop(user.role) ? '/gifts/till' : '/dashboard'}
            className="flex items-center gap-2 rounded-lg font-display text-lg font-extrabold tracking-tight text-brand-700"
            aria-label={isPartnerShop(user.role) ? 'PCBB, your till' : 'PCBB, your dashboard'}
          >
            <img src="/drop.svg" alt="" className="h-6 w-6" />
            PCBB
          </Link>
          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right text-sm leading-tight sm:block">
              <div className="font-semibold">{user.fullName}</div>
              <div className="text-slate-600">{who}</div>
            </div>
            <ThemeSwitch />
            <Button variant="secondary" onClick={signOut}>
              Sign out
            </Button>
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              aria-controls="main-menu"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 xl:hidden"
            >
              {open ? <X aria-hidden className="h-5 w-5" /> : <MenuIcon aria-hidden className="h-5 w-5" />}
              Menu
              {!open && <Count count={waiting} what="waiting for you" />}
            </button>
          </div>
        </div>
      </header>
      {/* Hands in a friend's invite code that was waiting in this browser. Draws nothing. */}
      <InviteCarryOver role={user.role} />
      <div className="mx-auto flex w-full max-w-[88rem] flex-1 flex-col xl:flex-row">
        <nav
          id="main-menu"
          aria-label="Main"
          className={`${open ? 'block' : 'hidden'} border-b border-slate-200 bg-white px-2 pt-4 xl:block xl:w-56 xl:shrink-0 xl:border-b-0 xl:bg-transparent xl:px-3 xl:pt-8`}
        >
          {/* Side by side in columns on a phone or tablet, one column down the side on a wide screen. */}
          <div className="columns-2 gap-2 sm:columns-3 xl:sticky xl:top-20 xl:columns-1">
            <MenuLinks role={user.role} unseen={unseen} inbox={inbox} />
          </div>
        </nav>
        <main id="main" className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-8">
          {/* A screen opened for the first time is fetched first. The frame stays in place meanwhile. */}
          <Suspense fallback={<p className="text-slate-600">Loading…</p>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <footer className="border-t border-slate-200 bg-white py-3 text-center text-sm text-slate-600">
        Demo data, not real patients. University coursework project.{' '}
        <Link to="/" className="font-medium text-blue-800 underline">
          About PCBB
        </Link>
      </footer>
    </div>
  );
}
