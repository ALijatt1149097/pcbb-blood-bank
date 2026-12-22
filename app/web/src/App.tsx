// The map of the app: which address shows which screen, and who may see it.
import { Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import type { Role } from './api';
import { canReadDonors, canRegisterDonors, canRequestBlood, canSeeRequests, canSeeStock, hasCommunity, useAuth } from './auth';
import { Layout } from './components/Layout';
import { useScrollOnNavigate } from './lib/hooks';
import { lazyPage } from './lib/lazyPage';
import { canRegisterPatients, canSeeAlerts, canSeeCarePlans, canSendAlerts, isDonorAccount } from './lib/matching';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { NotFound } from './pages/NotFound';

// The home page and sign-in are what most visits start with, so they are part
// of the first download. Every other screen is fetched when it is first
// opened (see lib/lazyPage.ts).
const Account = lazyPage(() => import('./pages/Account').then((m) => m.Account));
const AlertDetail = lazyPage(() => import('./pages/AlertDetail').then((m) => m.AlertDetail));
const AlertNew = lazyPage(() => import('./pages/AlertNew').then((m) => m.AlertNew));
const Alerts = lazyPage(() => import('./pages/Alerts').then((m) => m.Alerts));
const CarePlanDetail = lazyPage(() => import('./pages/CarePlanDetail').then((m) => m.CarePlanDetail));
const CarePlanNew = lazyPage(() => import('./pages/CarePlanNew').then((m) => m.CarePlanNew));
const CarePlans = lazyPage(() => import('./pages/CarePlans').then((m) => m.CarePlans));
const Community = lazyPage(() => import('./pages/Community').then((m) => m.Community));
const Dashboard = lazyPage(() => import('./pages/Dashboard').then((m) => m.Dashboard));
const DonorGuide = lazyPage(() => import('./pages/DonorGuide').then((m) => m.DonorGuide));
const DonorDetail = lazyPage(() => import('./pages/DonorDetail').then((m) => m.DonorDetail));
const InviteLanding = lazyPage(() => import('./pages/InviteLanding').then((m) => m.InviteLanding));
const Leaderboard = lazyPage(() => import('./pages/Leaderboard').then((m) => m.Leaderboard));
const DonorNew = lazyPage(() => import('./pages/DonorNew').then((m) => m.DonorNew));
const Donors = lazyPage(() => import('./pages/Donors').then((m) => m.Donors));
const Family = lazyPage(() => import('./pages/Family').then((m) => m.Family));
const Recover = lazyPage(() => import('./pages/Recover').then((m) => m.Recover));
const Register = lazyPage(() => import('./pages/Register').then((m) => m.Register));
const RequestDetail = lazyPage(() => import('./pages/RequestDetail').then((m) => m.RequestDetail));
const RequestNew = lazyPage(() => import('./pages/RequestNew').then((m) => m.RequestNew));
const Requests = lazyPage(() => import('./pages/Requests').then((m) => m.Requests));
const Stock = lazyPage(() => import('./pages/Stock').then((m) => m.Stock));
const UnitDetail = lazyPage(() => import('./pages/UnitDetail').then((m) => m.UnitDetail));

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
        {/* The university leaderboard, and the page a friend's invite link opens. */}
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/invite/:code" element={<InviteLanding />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/recover" element={<Recover />} />
        {/* Everything below needs a signed-in person. */}
        <Route element={<Protected />}>
          <Route element={<Layout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/account" element={<Account />} />
            <Route element={<Protected allow={hasCommunity} />}>
              <Route path="/community" element={<Community />} />
            </Route>
            <Route element={<Protected allow={canRegisterDonors} />}>
              <Route path="/donors/new" element={<DonorNew />} />
            </Route>
            <Route element={<Protected allow={canReadDonors} />}>
              <Route path="/donors" element={<Donors />} />
              <Route path="/donors/:id" element={<DonorDetail />} />
            </Route>
            <Route element={<Protected allow={canSeeStock} />}>
              <Route path="/stock" element={<Stock />} />
              <Route path="/stock/:id" element={<UnitDetail />} />
            </Route>
            <Route element={<Protected allow={canRequestBlood} />}>
              <Route path="/requests/new" element={<RequestNew />} />
            </Route>
            <Route element={<Protected allow={canSeeRequests} />}>
              <Route path="/requests" element={<Requests />} />
              <Route path="/requests/:id" element={<RequestDetail />} />
            </Route>
            {/* Emergency alerts: a donor sees the ones sent to them, the blood bank sees them all. */}
            <Route element={<Protected allow={(role) => isDonorAccount(role) || canSeeAlerts(role)} />}>
              <Route path="/alerts" element={<Alerts />} />
            </Route>
            <Route element={<Protected allow={canSendAlerts} />}>
              <Route path="/alerts/new" element={<AlertNew />} />
            </Route>
            <Route element={<Protected allow={canSeeAlerts} />}>
              <Route path="/alerts/:id" element={<AlertDetail />} />
            </Route>
            <Route element={<Protected allow={isDonorAccount} />}>
              <Route path="/family" element={<Family />} />
            </Route>
            {/* Thalassaemia: a donor sees the regular donor programme, staff see the care plans. */}
            <Route element={<Protected allow={(role) => isDonorAccount(role) || canSeeCarePlans(role)} />}>
              <Route path="/thalassaemia" element={<CarePlans />} />
            </Route>
            <Route element={<Protected allow={canRegisterPatients} />}>
              <Route path="/thalassaemia/new" element={<CarePlanNew />} />
            </Route>
            <Route element={<Protected allow={canSeeCarePlans} />}>
              <Route path="/thalassaemia/:id" element={<CarePlanDetail />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
