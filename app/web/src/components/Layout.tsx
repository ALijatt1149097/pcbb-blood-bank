// The frame around every signed-in screen: top bar, menu, footer.
import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { ROLE_LABELS } from '../api';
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
import { canSeeForecast } from '../lib/outreach';
import { InviteCarryOver, useUnseenUpdates } from './community';
import { MatchingLinks } from './matching';
import { Button } from './ui';

export function Layout() {
  const { user, signOut } = useAuth();
  // How many "your blood reached a hospital" updates a donor has not read yet.
  const unseen = useUnseenUpdates(user?.role);
  if (!user) return null;

  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-700 hover:bg-slate-100'}`;

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-white focus:p-2">
        Skip to content
      </a>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link
            to={isPartnerShop(user.role) ? '/gifts/till' : '/dashboard'}
            className="flex items-center gap-2 rounded-lg font-display text-lg font-extrabold tracking-tight text-brand-700"
            aria-label={isPartnerShop(user.role) ? 'PCBB, your till' : 'PCBB, your dashboard'}
          >
            <img src="/drop.svg" alt="" className="h-6 w-6" />
            PCBB
          </Link>
          <nav aria-label="Main" className="flex flex-wrap gap-1">
            {/* A partner shop has one screen, its till, so that is its first entry. */}
            {isPartnerShop(user.role) ? (
              <NavLink to="/gifts/till" className={link}>
                Gift till
              </NavLink>
            ) : (
              <NavLink to="/dashboard" end className={link}>
                {user.role === 'DONOR' ? 'My record' : 'Dashboard'}
              </NavLink>
            )}
            {canReadDonors(user.role) && (
              <NavLink to="/donors" className={link}>
                Donors
              </NavLink>
            )}
            {canSeeStock(user.role) && (
              <NavLink to="/stock" className={link}>
                Stock
              </NavLink>
            )}
            {canSeeRequests(user.role) && (
              <NavLink to="/requests" className={link}>
                Requests
              </NavLink>
            )}
            {canSeeForecast(user.role) && (
              <NavLink to="/forecast" className={link}>
                Forecast
              </NavLink>
            )}
            {/* A partner shop's menu stays its till and nothing else. */}
            {!isPartnerShop(user.role) && (
              <>
                <NavLink to="/drives" className={link}>
                  Drives
                </NavLink>
                <NavLink to="/map" className={link}>
                  Map
                </NavLink>
              </>
            )}
            {hasOwnAppeals(user.role) && (
              <NavLink to="/appeals/mine" className={link}>
                Appeals
              </NavLink>
            )}
            {canOverseeAppeals(user.role) && (
              <NavLink to="/appeals/manage" className={link}>
                Appeals
              </NavLink>
            )}
            {canSeeRides(user.role) && (
              <NavLink to="/rides" className={link}>
                Rides
              </NavLink>
            )}
            {canSeeGifts(user.role) && (
              <NavLink to="/gifts" className={link}>
                Gifts
              </NavLink>
            )}
            <MatchingLinks role={user.role} className={link} />
            {canSeeVisits(user.role) && (
              <NavLink to="/appointments" className={link}>
                Appointments
              </NavLink>
            )}
            {canWorkDesk(user.role) && (
              <NavLink to="/desk" className={link}>
                Desk
              </NavLink>
            )}
            {isDonor(user.role) && (
              <NavLink to="/card" className={link}>
                My card
              </NavLink>
            )}
            {isDonor(user.role) && (
              <NavLink to="/rewards" className={link}>
                Rewards
              </NavLink>
            )}
            {hasCommunity(user.role) && (
              <NavLink to="/community" className={link}>
                Community
                {unseen > 0 && (
                  <span className="ml-1.5 rounded-full bg-brand-600 px-1.5 py-0.5 text-xs font-bold text-white">
                    {unseen}
                    <span className="sr-only"> new {unseen === 1 ? 'update' : 'updates'}</span>
                  </span>
                )}
              </NavLink>
            )}
            {/* The auditor reads the activity log. The super admin finds it inside Admin. */}
            {canSeeActivity(user.role) && !isSuperAdmin(user.role) && (
              <NavLink to="/activity" className={link}>
                Activity log
              </NavLink>
            )}
            {isSuperAdmin(user.role) && (
              <NavLink to="/admin" className={link}>
                Admin
              </NavLink>
            )}
            <NavLink to="/account" className={link}>
              My account
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <div className="text-right text-sm leading-tight">
              <div className="font-semibold">{user.fullName}</div>
              <div className="text-slate-600">
                {ROLE_LABELS[user.role]}
                {user.hospital ? `, ${user.hospital}` : ''}
              </div>
            </div>
            <Button variant="secondary" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </div>
      </header>
      {/* Hands in a friend's invite code that was waiting in this browser. Draws nothing. */}
      <InviteCarryOver role={user.role} />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        {/* A screen opened for the first time is fetched first. The frame stays in place meanwhile. */}
        <Suspense fallback={<p className="text-slate-600">Loading…</p>}>
          <Outlet />
        </Suspense>
      </main>
      <footer className="border-t border-slate-200 bg-white py-3 text-center text-sm text-slate-600">
        Demo data, not real patients. University coursework project.{' '}
        <Link to="/" className="font-medium text-blue-800 underline">
          About PCBB
        </Link>
      </footer>
    </div>
  );
}
