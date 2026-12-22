// The map of the app: which address shows which screen, and who may see it.
import { Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import type { Role } from './api';
import {
  canBookVisits,
  canOverseeAppeals,
  canReadDonors,
  canRegisterDonors,
  canRequestBlood,
  canSeeActivity,
  canSeeRequests,
  canSeeStock,
  canSeeVisits,
  canWorkDesk,
  hasCommunity,
  isDonor,
  isSuperAdmin,
  useAuth,
} from './auth';
import { Layout } from './components/Layout';
import { canBookRides, canSeeGifts, canSeeRides, isPartnerShop } from './lib/care';
import { SiteNotice } from './components/SiteNotice';
import { OpenPages } from './components/OpenPages';
import { useScrollOnNavigate } from './lib/hooks';
import { noteScreen, t, useLang } from './lib/i18n';
import { lazyPage } from './lib/lazyPage';
import { canRegisterPatients, canSeeAlerts, canSeeCarePlans, canSendAlerts, isDonorAccount } from './lib/matching';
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
const AlertDetail = lazyPage(() => import('./pages/AlertDetail').then((m) => m.AlertDetail));
const AlertNew = lazyPage(() => import('./pages/AlertNew').then((m) => m.AlertNew));
const Alerts = lazyPage(() => import('./pages/Alerts').then((m) => m.Alerts));
const CarePlanDetail = lazyPage(() => import('./pages/CarePlanDetail').then((m) => m.CarePlanDetail));
const CarePlanNew = lazyPage(() => import('./pages/CarePlanNew').then((m) => m.CarePlanNew));
const CarePlans = lazyPage(() => import('./pages/CarePlans').then((m) => m.CarePlans));
const AppointmentNew = lazyPage(() => import('./pages/AppointmentNew').then((m) => m.AppointmentNew));
const Appointments = lazyPage(() => import('./pages/Appointments').then((m) => m.Appointments));
const Community = lazyPage(() => import('./pages/Community').then((m) => m.Community));
const Dashboard = lazyPage(() => import('./pages/Dashboard').then((m) => m.Dashboard));
const Desk = lazyPage(() => import('./pages/Desk').then((m) => m.Desk));
const DonorCard = lazyPage(() => import('./pages/DonorCard').then((m) => m.DonorCard));
const DonorGuide = lazyPage(() => import('./pages/DonorGuide').then((m) => m.DonorGuide));
const Privacy = lazyPage(() => import('./pages/Privacy').then((m) => m.Privacy));
const DonorDetail = lazyPage(() => import('./pages/DonorDetail').then((m) => m.DonorDetail));
const InviteLanding = lazyPage(() => import('./pages/InviteLanding').then((m) => m.InviteLanding));
const Leaderboard = lazyPage(() => import('./pages/Leaderboard').then((m) => m.Leaderboard));
const DonorNew = lazyPage(() => import('./pages/DonorNew').then((m) => m.DonorNew));
const Gifts = lazyPage(() => import('./pages/Gifts').then((m) => m.Gifts));
const GiftTill = lazyPage(() => import('./pages/GiftTill').then((m) => m.GiftTill));
const Donors = lazyPage(() => import('./pages/Donors').then((m) => m.Donors));
const Family = lazyPage(() => import('./pages/Family').then((m) => m.Family));
const DriveDetail = lazyPage(() => import('./pages/DriveDetail').then((m) => m.DriveDetail));
const DriveHost = lazyPage(() => import('./pages/DriveHost').then((m) => m.DriveHost));
const Drives = lazyPage(() => import('./pages/Drives').then((m) => m.Drives));
const DrivesManage = lazyPage(() => import('./pages/DrivesManage').then((m) => m.DrivesManage));
const DrivesMine = lazyPage(() => import('./pages/DrivesMine').then((m) => m.DrivesMine));
const Forecast = lazyPage(() => import('./pages/Forecast').then((m) => m.Forecast));
const PaymentReceipt = lazyPage(() => import('./pages/PaymentReceipt').then((m) => m.PaymentReceipt));
const Payments = lazyPage(() => import('./pages/Payments').then((m) => m.Payments));
const PlacesMap = lazyPage(() => import('./pages/PlacesMap').then((m) => m.PlacesMap));
const Recover = lazyPage(() => import('./pages/Recover').then((m) => m.Recover));
const Register = lazyPage(() => import('./pages/Register').then((m) => m.Register));
const RegisterGoogle = lazyPage(() => import('./pages/RegisterGoogle').then((m) => m.RegisterGoogle));
const RequestDetail = lazyPage(() => import('./pages/RequestDetail').then((m) => m.RequestDetail));
const RequestNew = lazyPage(() => import('./pages/RequestNew').then((m) => m.RequestNew));
const Requests = lazyPage(() => import('./pages/Requests').then((m) => m.Requests));
const Rewards = lazyPage(() => import('./pages/Rewards').then((m) => m.Rewards));
const RideDetail = lazyPage(() => import('./pages/RideDetail').then((m) => m.RideDetail));
const RideNew = lazyPage(() => import('./pages/RideNew').then((m) => m.RideNew));
const Rides = lazyPage(() => import('./pages/Rides').then((m) => m.Rides));
const Stock = lazyPage(() => import('./pages/Stock').then((m) => m.Stock));
const UnitDetail = lazyPage(() => import('./pages/UnitDetail').then((m) => m.UnitDetail));
// The admin control panel and the activity log.
const Activity = lazyPage(() => import('./pages/Activity').then((m) => m.Activity));
const AdminAccount = lazyPage(() => import('./pages/admin/Account').then((m) => m.AdminAccountPage));
const AdminAccountNew = lazyPage(() => import('./pages/admin/AccountNew').then((m) => m.AdminAccountNewPage));
const AdminAccounts = lazyPage(() => import('./pages/admin/Accounts').then((m) => m.AdminAccountsPage));
const AdminHospitals = lazyPage(() => import('./pages/admin/Hospitals').then((m) => m.AdminHospitalsPage));
const AdminOverview = lazyPage(() => import('./pages/admin/Overview').then((m) => m.AdminOverviewPage));
const AdminSettings = lazyPage(() => import('./pages/admin/Settings').then((m) => m.AdminSettingsPage));
const SetPassword = lazyPage(() => import('./pages/SetPassword').then((m) => m.SetPassword));

const Loading = () => <p className="p-8 text-center text-slate-600">{t('Loading…')}</p>;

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
  // Redraws every screen when the language is switched.
  useLang();
  // Tells the language code which screen is on show, so that a screen without
  // Urdu words yet stays wholly in English (see lib/i18n.tsx).
  const { user } = useAuth();
  noteScreen(useLocation().pathname, user?.role);
  return (
    // Shown for the moment it takes to fetch a screen that is opened for the first time.
    <Suspense fallback={<Loading />}>
      {/* The announcement an administrator can put on every page. Nothing is drawn when there is none. */}
      <SiteNotice />
      <Routes>
        {/* Open to everyone: the home page, the donor guide, sign in, create an account, get back into one. */}
        <Route path="/" element={<Home />} />
        <Route path="/donate" element={<DonorGuide />} />
        {/* What the site keeps about a person. Google's sign-in screen links here. */}
        <Route path="/privacy" element={<Privacy />} />
        {/* The public board of blood appeals, and one appeal. What a signed-in person sees on top is decided by the server. */}
        <Route path="/appeals" element={<Appeals />} />
        <Route path="/appeals/:id" element={<AppealPage />} />
        {/* The university leaderboard, and the page a friend's invite link opens. */}
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/invite/:code" element={<InviteLanding />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        {/* The one more step after "Continue with Google", for a Google account PCBB does not know yet. */}
        <Route path="/register/google" element={<RegisterGoogle />} />
        <Route path="/recover" element={<Recover />} />
        <Route path="/set-password" element={<SetPassword />} />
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
            {/* Free rides for donors and their thank-you gifts. */}
            <Route element={<Protected allow={canBookRides} />}>
              <Route path="/rides/new" element={<RideNew />} />
            </Route>
            <Route element={<Protected allow={canSeeRides} />}>
              <Route path="/rides" element={<Rides />} />
              <Route path="/rides/:id" element={<RideDetail />} />
            </Route>
            <Route element={<Protected allow={canSeeGifts} />}>
              <Route path="/gifts" element={<Gifts />} />
            </Route>
            <Route element={<Protected allow={isPartnerShop} />}>
              <Route path="/gifts/till" element={<GiftTill />} />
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
              {/* The simulated processing fee of delivered requests, and its receipts. */}
              <Route path="/payments" element={<Payments />} />
              <Route path="/payments/:id" element={<PaymentReceipt />} />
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
            {/* Appointments, the donor card and rewards. */}
            <Route element={<Protected allow={canBookVisits} />}>
              <Route path="/appointments/new" element={<AppointmentNew />} />
            </Route>
            <Route element={<Protected allow={canSeeVisits} />}>
              <Route path="/appointments" element={<Appointments />} />
            </Route>
            <Route element={<Protected allow={canWorkDesk} />}>
              <Route path="/desk" element={<Desk />} />
            </Route>
            <Route element={<Protected allow={isDonor} />}>
              <Route path="/card" element={<DonorCard />} />
              <Route path="/rewards" element={<Rewards />} />
            </Route>
            <Route element={<Protected allow={isSuperAdmin} />}>
              <Route path="/admin" element={<AdminOverview />} />
              <Route path="/admin/accounts" element={<AdminAccounts />} />
              <Route path="/admin/accounts/new" element={<AdminAccountNew />} />
              <Route path="/admin/accounts/:id" element={<AdminAccount />} />
              <Route path="/admin/hospitals" element={<AdminHospitals />} />
              <Route path="/admin/settings" element={<AdminSettings />} />
            </Route>
            <Route element={<Protected allow={canSeeActivity} />}>
              <Route path="/activity" element={<Activity />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
