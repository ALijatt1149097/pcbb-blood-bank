// Keeps track of who is signed in and shares it with every screen.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type Role, type User } from './api';

interface AuthState {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // When the app opens, ask the API whether we still have a valid session.
  useEffect(() => {
    api<User>('/auth/me')
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  async function signIn(email: string, password: string) {
    setUser(await api<User>('/auth/login', { method: 'POST', body: { email, password } }));
  }

  async function signOut() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setUser(null);
  }

  return <AuthContext.Provider value={{ user, loading, signIn, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

// The server enforces permissions. These helpers only decide what to show.
export const canReadDonors = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR'].includes(role);
export const canRegisterDonors = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF'].includes(role);
