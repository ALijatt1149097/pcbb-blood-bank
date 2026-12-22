// The map of the app: which address shows which screen, and who may see it.
import { Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import type { Role } from './api';
import {
  canOverseeAppeals,
  canReadDonors,
  canRegisterDonors,
  canRequestBlood,
  canSeeRequests,
  canSeeStock,
  hasCommunity,
  useAuth,
} from './auth';
import { Layout } from './components/Layout';
import { OpenPages } from './components/OpenPages';
import { useScrollOnNavigate } from './lib/hooks';
import { lazyPage } from './lib/lazyPage';
import { canReadAllDrives, canSeeForecast } from './lib/outreach';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { NotFound } from './pages/NotFound';

// The home page and sign-in are what most visits start with, so they are part
// of the first download. Every other screen is fetched when it is first
// opened (see lib/lazyPage.ts).
const Account = lazyPage(() => import('./pages/Account').then((m) => m.Account));
const AppealNew = lazyPage(() => import('./pages/AppealNew').then((m) => m.AppealNew));
const AppealPage = lazyPage(() => import('./pages/AppealPage').then((m) => m.AppealPage));
const Appeals = lazyPage(() => import('./pages/Appeals').then((m) => m.Appeals));
const AppealsManage = lazyPage(() => import('./pages/AppealsManage').then((m) => m.AppealsManage));
const MyAppeals = lazyPage(() => import('./pages/MyAppeals').then((m) => m.MyAppeals));
const Community = lazyPage(() => import('./pages/Community').then((m) => m.Community));
const Dashboard = lazyPage(() => import('./pages/Dashboard').then((m) => m.Dashboard));
const DonorGuide = lazyPage(() => import('./pages/DonorGuide').then((m) => m.DonorGuide));
const DonorDetail = lazyPage(() => import('./pages/DonorDetail').then((m) => m.DonorDetail));
const InviteLanding = lazyPage(() => import('./pages/InviteLanding').then((m) => m.InviteLanding));
const Leaderboard = lazyPage(() => import('./pages/Leaderboard').then((m) => m.Leaderboard));
const DonorNew = lazyPage(() => import('./pages/DonorNew').then((m) => m.DonorNew));
const DriveDetail = lazyPage(() => import('./pages/DriveDetail').then((m) => m.DriveDetail));
const DriveHost = lazyPage(() => import('./pages/DriveHost').then((m) => m.DriveHost));
const Drives = lazyPage(() => import('./pages/Drives').then((m) => m.Drives));
const DrivesManage = lazyPage(() => import('./pages/DrivesManage').then((m) => m.DrivesManage));
const DrivesMine = lazyPage(() => import('./pages/DrivesMine').then((m) => m.DrivesMine));
const Donors = lazyPage(() => import('./pages/Donors').then((m) => m.Donors));
const Forecast = lazyPage(() => import('./pages/Forecast').then((m) => m.Forecast));
const PlacesMap = lazyPage(() => import('./pages/PlacesMap').then((m) => m.PlacesMap));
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
        {/* The public board of blood appeals, and one appeal. What a signed-in person sees on top is decided by the server. */}
        <Route path="/appeals" element={<Appeals />} />
        <Route path="/appeals/:id" element={<AppealPage />} />
        {/* The university leaderboard, and the page a friend's invite link opens. */}
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/invite/:code" element={<InviteLanding />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/recover" element={<Recover />} />
        {/* Open to everyone too, and drawn inside the app for someone who is signed in: the map and the blood drives. */}
        <Route element={<OpenPages />}>
          <Route path="/map" element={<PlacesMap />} />
          <Route path="/drives" element={<Drives />} />
          <Route path="/drives/:id" element={<DriveDetail />} />
        </Route>
        {/* Everything below needs a signed-in person. */}
        <Route element={<Protected />}>
          <Route element={<Layout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/account" element={<Account />} />
            {/* Anyone with an account may offer to host a blood drive, and follow the drives they are part of. */}
            <Route path="/drives/host" element={<DriveHost />} />
            <Route path="/drives/mine" element={<DrivesMine />} />
            <Route element={<Protected allow={canReadAllDrives} />}>
              <Route path="/drives/manage" element={<DrivesManage />} />
            </Route>
            <Route element={<Protected allow={canSeeForecast} />}>
              <Route path="/forecast" element={<Forecast />} />
            </Route>
            {/* Posting an appeal and "my appeals" need an account. The form itself says who may post. */}
            <Route path="/appeals/new" element={<AppealNew />} />
            <Route path="/appeals/mine" element={<MyAppeals />} />
            <Route element={<Protected allow={canOverseeAppeals} />}>
              <Route path="/appeals/manage" element={<AppealsManage />} />
            </Route>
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
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
