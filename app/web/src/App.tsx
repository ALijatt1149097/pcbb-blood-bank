// The map of the app: which address shows which screen, and who may see it.
import { Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import type { Role } from './api';
import { canReadDonors, canRegisterDonors, useAuth } from './auth';
import { Layout } from './components/Layout';
import { useScrollOnNavigate } from './lib/hooks';
import { lazyPage } from './lib/lazyPage';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { NotFound } from './pages/NotFound';

// The home page and sign-in are what most visits start with, so they are part
// of the first download. Every other screen is fetched when it is first
// opened (see lib/lazyPage.ts).
const Account = lazyPage(() => import('./pages/Account').then((m) => m.Account));
const Dashboard = lazyPage(() => import('./pages/Dashboard').then((m) => m.Dashboard));
const DonorGuide = lazyPage(() => import('./pages/DonorGuide').then((m) => m.DonorGuide));
const DonorDetail = lazyPage(() => import('./pages/DonorDetail').then((m) => m.DonorDetail));
const DonorNew = lazyPage(() => import('./pages/DonorNew').then((m) => m.DonorNew));
const Donors = lazyPage(() => import('./pages/Donors').then((m) => m.Donors));
const Recover = lazyPage(() => import('./pages/Recover').then((m) => m.Recover));
const Register = lazyPage(() => import('./pages/Register').then((m) => m.Register));

const Loading = () => <p className="p-8 text-center text-slate-600">Loading…</p>;

// Sends visitors to the sign-in screen, and signed-in users without the
// right role back to the dashboard.
function Protected({ allow }: { allow?: (role: Role) => boolean }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  // Remember where the person was going, so sign-in can take them there.
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (allow && !allow(user.role)) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}

export function App() {
  useScrollOnNavigate();
  return (
    // Shown for the moment it takes to fetch a screen that is opened for the first time.
    <Suspense fallback={<Loading />}>
      <Routes>
        {/* Open to everyone: the home page, the donor guide, sign in, create an account, get back into one. */}
        <Route path="/" element={<Home />} />
        <Route path="/donate" element={<DonorGuide />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/recover" element={<Recover />} />
        {/* Everything below needs a signed-in person. */}
        <Route element={<Protected />}>
          <Route element={<Layout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/account" element={<Account />} />
            <Route element={<Protected allow={canRegisterDonors} />}>
              <Route path="/donors/new" element={<DonorNew />} />
            </Route>
            <Route element={<Protected allow={canReadDonors} />}>
              <Route path="/donors" element={<Donors />} />
              <Route path="/donors/:id" element={<DonorDetail />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
