// The map of the app: which address shows which screen, and who may see it.
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import type { Role } from './api';
import { canReadDonors, canRegisterDonors, useAuth } from './auth';
import { Layout } from './components/Layout';
import { Dashboard } from './pages/Dashboard';
import { DonorNew } from './pages/DonorNew';
import { Donors } from './pages/Donors';
import { Login } from './pages/Login';

// Sends visitors to the sign-in screen, and signed-in users without the
// right role back to the dashboard.
function Protected({ allow }: { allow?: (role: Role) => boolean }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-8 text-center text-slate-600">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (allow && !allow(user.role)) return <Navigate to="/" replace />;
  return <Outlet />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Protected />}>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route element={<Protected allow={canReadDonors} />}>
            <Route path="/donors" element={<Donors />} />
          </Route>
          <Route element={<Protected allow={canRegisterDonors} />}>
            <Route path="/donors/new" element={<DonorNew />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
