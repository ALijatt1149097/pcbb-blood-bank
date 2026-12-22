// Keeps track of who is signed in and shares it with every screen.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type Role, type User } from './api';

interface AuthState {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Asks the API again who is signed in, for example after creating an account. */
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    // "Nobody" is a normal answer here (a visitor on the home page), so the
    // API replies 200 with user: null instead of an error.
    await api<{ user: User | null }>('/auth/session')
      .then((session) => setUser(session.user))
      .catch(() => setUser(null));
  }, []);

  // When the app opens, ask the API whether we still have a valid session.
  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  async function signIn(email: string, password: string) {
    setUser(await api<User>('/auth/login', { method: 'POST', body: { email, password } }));
  }

  async function signOut() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setUser(null);
  }

  return <AuthContext.Provider value={{ user, loading, signIn, signOut, refresh }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

// The server enforces permissions. These helpers only decide what to show.
export const canReadDonors = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR'].includes(role);
export const canRegisterDonors = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF'].includes(role);
/** May open the stock screens and look at bags one by one. */
export const canSeeStock = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR'].includes(role);
export const canTestBags = (role: Role) => ['SUPER_ADMIN', 'LAB_TECH'].includes(role);
export const canRemoveBags = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF'].includes(role);
export const canSeeRequests = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR', 'HOSPITAL_STAFF'].includes(role);
export const canRequestBlood = (role: Role) => role === 'HOSPITAL_STAFF';
/** Has a "my appeals" corner: people post appeals and offer to donate, hospital staff post for their hospital. */
export const hasOwnAppeals = (role: Role) => ['DONOR', 'HOSPITAL_STAFF'].includes(role);
/** Sees every public appeal and its reports. Only the blood bank can take one down; the server decides that. */
export const canOverseeAppeals = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR'].includes(role);
/** Has a place on the appointment screens: donors for their own visits, staff for the day's list. */
export const canSeeVisits = (role: Role) => ['DONOR', 'SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR'].includes(role);
export const canBookVisits = (role: Role) => ['DONOR', 'SUPER_ADMIN', 'BANK_STAFF'].includes(role);
/** Works at the donation desk: scans donor cards and checks people in. */
export const canWorkDesk = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF'].includes(role);
export const isDonor = (role: Role) => role === 'DONOR';
/** May open the admin control panel. */
export const isSuperAdmin = (role: Role) => role === 'SUPER_ADMIN';
/** May read the activity log. */
export const canSeeActivity = (role: Role) => ['SUPER_ADMIN', 'AUDITOR'].includes(role);
/** Invites, the donor's university and "reached a hospital" updates belong to donors. */
export const hasCommunity = (role: Role) => role === 'DONOR';
