// The parts of the home page below its top: the platform, who it is for, how
// it works, security, how it is run, where to start, questions, and the
// closing invitation. The page is an overview. Records and working screens
// are behind the sign-in, and the two donor tools have their own page.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown, ArrowRight, BookOpen, CalendarCheck, Check, Clock, Cloud, DatabaseBackup, Droplets, EyeOff, FileSearch,
  FlaskConical, GlobeLock, HeartHandshake, Hospital, IdCard, KeyRound, LayoutDashboard, Lock, LogIn, Microscope, Package,
  Plus, Rocket, ScrollText, ShieldCheck, Syringe, Timer, UserCheck, UserCog, Users, type LucideIcon,
} from 'lucide-react';
import { ROLE_LABELS, type Role } from '../../api';
import { useAuth } from '../../auth';
import { FULL_NAME, SHORT_NAME } from '../../lib/brand';
import { asWeeks, type DonationRules } from '../../lib/eligibility';
import { ButtonLink } from '../ui';
import { Container, SectionHeading } from './parts';
import { DONOR_GUIDE } from './SiteHeader';

const textLink = 'font-medium text-blue-800 underline';

/** The small label on something that is planned but not built yet. */
function ComingNext() {
  return <span className="inline-block w-fit rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">Coming next</span>;
}

// ------------------------------------------------------ Promises at a glance

const ASSURANCES: { icon: LucideIcon; text: string }[] = [
  { icon: IdCard, text: 'Identity checked with NADRA' },
  { icon: Lock, text: 'Personal details encrypted' },
  { icon: ShieldCheck, text: 'Access by role' },
  { icon: ScrollText, text: 'Every action logged' },
  { icon: GlobeLock, text: 'HTTPS only' },
];

/** One line under the top of the page: the five things the platform holds to. Each is explained further down. */
export function TrustStrip() {
  return (
    <div className="border-y border-slate-200 bg-white">
      <Container>
        <ul className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3 py-5 text-sm font-medium text-slate-700 lg:justify-between" aria-label="What the platform holds to">
          {ASSURANCES.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-2">
              <Icon className="h-4 w-4 text-brand-700" aria-hidden="true" />
              {text}
            </li>
          ))}
        </ul>
      </Container>
    </div>
  );
}

// ------------------------------------------------------------- The platform

// `ready: false` marks a part that is planned but not built yet. The page
// says so openly. When a part is finished, change it to true here.
const MODULES: { icon: LucideIcon; title: string; text: string; ready: boolean }[] = [
  {
    icon: IdCard,
    title: 'Verified registration',
    text: 'People create their own account. The CNIC number, date of birth and card issue date are checked with NADRA before the account exists.',
    ready: true,
  },
  {
    icon: Users,
    title: 'Donor register',
    text: 'Every donor in one register that staff can search by name, city or blood group, with one record per person.',
    ready: true,
  },
  {
    icon: Droplets,
    title: 'Donation records',
    text: 'Each donation is kept against its donor, with the date, volume, haemoglobin level, place and the number on the blood bag.',
    ready: true,
  },
  {
    icon: CalendarCheck,
    title: 'Eligibility rules',
    text: 'The rules on age, haemoglobin and the time between donations are applied by the system, and each donor is told the first day they can give again.',
    ready: true,
  },
  {
    icon: KeyRound,
    title: 'Account recovery',
    text: 'A forgotten password is reset with card details and a one-time recovery code. Staff can issue a short-lived code, and never see a password.',
    ready: true,
  },
  {
    icon: ShieldCheck,
    title: 'Roles and permissions',
    text: 'Six roles, from donor to administrator. Each sees only what its work needs, and the server checks every single request.',
    ready: true,
  },
  {
    icon: ScrollText,
    title: 'Audit trail',
    text: 'Sign-ins, record views, new records and password resets are logged with the time, the account and the address they came from.',
    ready: true,
  },
  {
    icon: Package,
    title: 'Blood stock',
    text: 'Every bag is tested by the lab, then counted in stock by blood group with its expiry date, so nothing is wasted and shortages show early.',
    ready: true,
  },
  {
    icon: Hospital,
    title: 'Hospital requests',
    text: 'A hospital requests blood for a patient and follows the request from approval to delivery.',
    ready: true,
  },
];

export function Platform() {
  return (
    <section id="platform" aria-labelledby="platform-title" className="py-20 sm:py-24">
      <Container>
        <SectionHeading id="platform-title" label="The platform" title="Everything a blood bank runs on, in one system">
          From the moment a person signs up to the moment their donation is recorded, each step happens in the same place
          and leaves a record behind it.
        </SectionHeading>

        <ul className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map(({ icon: Icon, title, text, ready }) => (
            <li key={title} className="flex flex-col bg-white p-6">
              <span className={`grid h-11 w-11 place-items-center rounded-xl ${ready ? 'bg-brand-50 text-brand-700' : 'bg-slate-100 text-slate-600'}`}>
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 font-display text-lg font-bold text-slate-950">
                {title}
                {!ready && <ComingNext />}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">{text}</p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ------------------------------------------------------------ Who it is for

const WORKSPACES: { role: Role; icon: LucideIcon; text: string; can: { text: string; ready: boolean }[] }[] = [
  {
    role: 'DONOR',
    icon: HeartHandshake,
    text: 'People who give blood.',
    can: [
      { text: 'Create your own account, checked with NADRA', ready: true },
      { text: 'See every donation you have given', ready: true },
      { text: 'Know the first day you can give again', ready: true },
    ],
  },
  {
    role: 'BANK_STAFF',
    icon: Syringe,
    text: 'The team that collects blood and keeps the register.',
    can: [
      { text: 'Register donors and record each donation', ready: true },
      { text: 'Search the register and open full records', ready: true },
      { text: 'Give a locked-out donor a one-time code', ready: true },
    ],
  },
  {
    role: 'LAB_TECH',
    icon: Microscope,
    text: 'The team that tests and looks after donated blood.',
    can: [
      { text: 'Look up donors by name, city or blood group', ready: true },
      { text: 'See records with identity details hidden', ready: true },
      { text: 'Track stock by blood group and expiry date', ready: true },
    ],
  },
  {
    role: 'HOSPITAL_STAFF',
    icon: Hospital,
    text: 'Wards that need blood for their patients.',
    can: [
      { text: 'An account linked to your own hospital', ready: true },
      { text: 'Request blood for a patient', ready: true },
      { text: 'Follow a request from approval to delivery', ready: true },
    ],
  },
  {
    role: 'AUDITOR',
    icon: FileSearch,
    text: 'People who check that the rules are being followed.',
    can: [
      { text: 'Read the donor register, without changing it', ready: true },
      { text: 'Identity details stay hidden on every record', ready: true },
      { text: 'Search the activity log: who did what, and when', ready: true },
    ],
  },
  {
    role: 'SUPER_ADMIN',
    icon: UserCog,
    text: 'The person who runs the system.',
    can: [
      { text: 'Everything blood bank staff can do', ready: true },
      { text: 'Full records, with every view logged', ready: true },
      { text: 'Manage staff accounts on screen', ready: true },
      { text: 'Put an announcement on the site, pause sign-up', ready: true },
    ],
  },
];

export function WhoItIsFor() {
  return (
    <section id="who" aria-labelledby="who-title" className="border-y border-slate-200 bg-slate-50 py-20 sm:py-24">
      <Container>
        <SectionHeading id="who-title" label="Who it is for" title="One workspace for each role">
          Six roles sign in to {SHORT_NAME}. Each opens onto its own workspace and sees only what its work needs. The
          records themselves stay behind the sign-in.
        </SectionHeading>

        <ul className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {WORKSPACES.map(({ role, icon: Icon, text, can }) => (
            <li key={role} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-600 text-white">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="font-display text-xl font-bold text-slate-950">{ROLE_LABELS[role]}</h3>
              </div>
              <p className="mt-3 text-slate-700">{text}</p>
              <ul className="mt-5 space-y-3 border-t border-slate-200 pt-5 text-sm">
                {can.map((item) => (
                  <li key={item.text} className="flex items-start gap-3">
                    {item.ready ? (
                      <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-green-100 text-green-800">
                        <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
                      </span>
                    ) : (
                      <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    )}
                    <span className={`flex flex-col gap-1 ${item.ready ? 'text-slate-800' : 'text-slate-600'}`}>
                      {item.text}
                      {!item.ready && <ComingNext />}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ------------------------------------------------------------ How it works

export function HowItWorks({ rules }: { rules: DonationRules }) {
  const { user } = useAuth();
  const steps = [
    {
      title: 'Prove who you are',
      text: 'Type your CNIC number, your date of birth and the date of issue printed on your card. PCBB checks all three with NADRA.',
    },
    {
      title: 'Choose your login',
      text: 'Your email becomes your login ID. You are shown a recovery code once. Keep it safe: it gets you back in if you forget your password.',
    },
    {
      title: 'Give blood',
      text: 'At the blood bank, staff measure your haemoglobin and record the donation against your CNIC, with the number on the blood bag.',
    },
    {
      title: 'Follow your record',
      text: `Sign in at any time to see your donations and the first day you can give again, ${asWeeks(rules.daysBetweenDonations)} after the last one.`,
    },
  ];
  return (
    <section id="how" aria-labelledby="how-title" className="py-20 sm:py-24">
      <Container>
        <SectionHeading id="how-title" label="How it works" title="From sign-up to your next donation in four steps">
          You need your CNIC card, an email address and a mobile number.
        </SectionHeading>

        <ol className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((step, index) => (
            <li key={step.title} className="flex gap-4 lg:block">
              <div className="flex items-center gap-4 self-start" aria-hidden="true">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-600 font-display text-lg font-bold text-white">
                  {index + 1}
                </span>
                {/* On a wide screen the steps sit in a row, and a line runs on to the next one. */}
                {index < steps.length - 1 && <span className="hidden h-0.5 flex-1 rounded-full bg-brand-200 lg:block" />}
              </div>
              <div>
                <h3 className="font-display text-xl font-bold text-slate-950 lg:mt-4">
                  <span className="sr-only">Step {index + 1}: </span>
                  {step.title}
                </h3>
                <p className="mt-2 leading-relaxed text-slate-700">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>

        {!user && (
          <div className="mt-12 flex flex-wrap items-center gap-x-5 gap-y-3">
            <ButtonLink to="/register" size="lg">
              Start step 1
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </ButtonLink>
            <p className="text-slate-700">
              Not sure you can give yet?{' '}
              <Link to={DONOR_GUIDE.path} className={textLink}>
                Check in the donor guide
              </Link>
            </p>
          </div>
        )}
      </Container>
    </section>
  );
}

// ---------------------------------------------------------------- Security

const SAFEGUARDS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: IdCard, title: 'Identity checked first', text: 'An account is made only when your CNIC number, date of birth and card issue date all match the NADRA record.' },
  { icon: UserCheck, title: 'One person, one account', text: 'Each CNIC can hold a single account, so nobody can sign up twice, or sign up as you.' },
  { icon: Lock, title: 'Personal details encrypted', text: "Your CNIC, phone, address, father's name and date of birth are scrambled with AES-256 before they are stored." },
  { icon: EyeOff, title: 'Hidden on screen', text: 'Lists show a CNIC with its middle hidden. The full number appears only on a record opened by blood bank staff or an administrator.' },
  { icon: ShieldCheck, title: 'Permission checked every time', text: 'What a person may see or change is decided by their role, and checked by the server on every request.' },
  { icon: ScrollText, title: 'Every action on record', text: 'Sign-ins, look-ups, new records and password resets are written to an audit log, with the time and the internet address they came from.' },
];

export function Safeguards() {
  return (
    <section id="security" aria-labelledby="security-title" className="night-backdrop on-dark py-20 text-slate-200 sm:py-24">
      <Container>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-end">
          <SectionHeading id="security-title" label="Security and privacy" title="Your details are guarded at every step" onDark>
            A blood bank holds some of the most personal information there is. PCBB is built so that a stolen copy of
            the database, a curious colleague or a guessed password gives away as little as possible.
          </SectionHeading>

          {/* The same CNIC three ways: what people see, and what is actually kept. */}
          <dl className="rounded-2xl border border-white/15 bg-white/5 p-5 font-mono text-sm">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
              <dt className="font-sans text-slate-300">On your card</dt>
              <dd className="tabular-nums text-white">35202-1234567-1</dd>
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-white/10 py-3">
              <dt className="font-sans text-slate-300">In staff lists</dt>
              <dd className="tabular-nums text-white">35202-*******-1</dd>
            </div>
            <div className="flex items-center justify-between gap-4 pt-3">
              <dt className="font-sans text-slate-300">In the database</dt>
              <dd className="truncate text-brand-300">v1.kQ3x…9fZc.Tm8…</dd>
            </div>
          </dl>
        </div>

        <ul className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-white/15 bg-white/15 sm:grid-cols-2 lg:grid-cols-3">
          {SAFEGUARDS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="bg-[#0d1424] p-6">
              <Icon className="h-6 w-6 text-brand-300" aria-hidden="true" />
              <h3 className="mt-4 font-display text-lg font-bold text-white">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">{text}</p>
            </li>
          ))}
        </ul>

        <p className="mt-8 max-w-3xl text-sm leading-relaxed text-slate-300">
          Passwords are kept as one-way hashes, so staff can never see or read them. In this demonstration, NADRA is a
          simulated service holding made-up citizens: no real identity data is used.
        </p>
      </Container>
    </section>
  );
}

// ------------------------------------------------------------ How it is run

// The path of one request, from the visitor's screen to the stored data.
const LAYERS: { name: string; what: string }[] = [
  { name: 'Your browser', what: 'Any phone or laptop' },
  { name: 'Secure gateway', what: 'HTTPS on every request' },
  { name: 'Web app', what: 'The screens you see' },
  { name: 'API', what: 'Rules and permissions' },
  { name: 'Database', what: 'Records, encrypted' },
];

const PRACTICES: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: Cloud, title: 'Hosted in the cloud', text: 'Runs in containers on Amazon Web Services, so it behaves the same way on every machine.' },
  { icon: GlobeLock, title: 'Encrypted in transit', text: 'Every page and request travels over HTTPS. A plain http address is redirected.' },
  { icon: FlaskConical, title: 'Tested on every change', text: 'Automated tests, an accessibility check and a full run of the system in containers must pass first.' },
  { icon: Rocket, title: 'Released automatically', text: 'A change that passes is built, released and then checked on the live site, with no manual steps.' },
  { icon: DatabaseBackup, title: 'Backed up every day', text: 'The database is copied daily, and a copy is kept away from the server.' },
  { icon: Timer, title: 'Guarded against guessing', text: 'Sign-in, registration and recovery limit repeated attempts from one address.' },
];

export function Reliability() {
  return (
    <section id="reliability" aria-labelledby="reliability-title" className="py-20 sm:py-24">
      <Container>
        <SectionHeading id="reliability-title" label="Under the hood" title="Run like a production service">
          {SHORT_NAME} is deployed the way live services are: in the cloud, behind HTTPS, with tests, releases and backups
          that run without anyone having to remember them.
        </SectionHeading>

        {/* Five boxes of equal width. The arrow to each box sits in the gap before it: above it on a phone, to its left on a laptop. */}
        <ol className="mt-12 grid gap-2 lg:grid-cols-5 lg:gap-7" aria-label="The path of a request">
          {LAYERS.map((layer, index) => (
            <li key={layer.name} className="relative flex flex-col items-center gap-2">
              {index > 0 && (
                <span className="text-brand-400 lg:absolute lg:-left-6 lg:top-1/2 lg:-translate-y-1/2" aria-hidden="true">
                  <ArrowDown className="h-5 w-5 lg:hidden" />
                  <ArrowRight className="hidden h-5 w-5 lg:block" />
                </span>
              )}
              <div className="flex h-full w-full flex-col justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-center">
                <p className="font-display font-bold text-slate-950">{layer.name}</p>
                <p className="text-sm text-slate-600">{layer.what}</p>
              </div>
            </li>
          ))}
        </ol>

        <ul className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {PRACTICES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-4">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-display text-lg font-bold text-slate-950">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-700">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ------------------------------------------------------------ Where to start

const STARTS: { to: string; icon: LucideIcon; title: string; text: string }[] = [
  { to: '/register', icon: HeartHandshake, title: 'Become a donor', text: 'Create an account with your CNIC card. It takes about two minutes.' },
  { to: '/login', icon: LogIn, title: 'Sign in', text: 'Donors and staff use the same sign-in, with a login ID and password.' },
  { to: DONOR_GUIDE.path, icon: BookOpen, title: 'Donor guide', text: 'Check your age and timing, and see who your blood group can help.' },
  { to: '/recover', icon: KeyRound, title: "Can't get in?", text: 'Find your login ID again or set a new password.' },
];

/** Four doors, one per thing a visitor most often comes to do. */
export function QuickStart() {
  return (
    <section aria-labelledby="start-title" className="border-t border-slate-200 bg-slate-50 py-16 sm:py-20">
      <Container>
        <h2 id="start-title" className="font-display text-2xl font-bold tracking-tight text-slate-950">
          Where would you like to start?
        </h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STARTS.map(({ to, icon: Icon, title, text }) => (
            <li key={to}>
              <Link
                to={to}
                className="group flex h-full gap-4 rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-lg hover:shadow-brand-950/5 motion-reduce:transform-none sm:flex-col"
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 transition-colors group-hover:bg-brand-600 group-hover:text-white">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="flex flex-col">
                  <span className="flex items-center gap-1 font-display text-lg font-bold text-slate-950">
                    {title}
                    <ArrowRight className="h-4 w-4 text-brand-700 transition-transform group-hover:translate-x-1 motion-reduce:transform-none" aria-hidden="true" />
                  </span>
                  <span className="mt-1 text-sm leading-relaxed text-slate-700">{text}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// --------------------------------------------------------------- Questions

function Question({ question, children }: { question: string; children: ReactNode }) {
  return (
    <details className="faq-item group border-b border-slate-200">
      <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-4 font-display text-lg font-bold text-slate-950 hover:text-brand-700">
        {question}
        <span className="faq-sign grid h-8 w-8 shrink-0 place-items-center rounded-full border border-slate-300 text-slate-700 transition-transform motion-reduce:transition-none" aria-hidden="true">
          <Plus className="h-4 w-4" />
        </span>
      </summary>
      <div className="max-w-2xl space-y-3 pb-5 leading-relaxed text-slate-700">{children}</div>
    </details>
  );
}

export function Questions({ rules }: { rules: DonationRules }) {
  return (
    <section id="faq" aria-labelledby="faq-title" className="border-t border-slate-200 py-20 sm:py-24">
      <Container className="grid gap-10 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-16">
        <div>
          <SectionHeading id="faq-title" label="Questions" title="Good to know before you start" />
          <p className="mt-4 text-slate-700">
            Locked out of your account?{' '}
            <Link to="/recover" className={textLink}>
              Get back in
            </Link>
            .
          </p>
        </div>
        <div className="border-t border-slate-200">
          <Question question="Is PCBB a real blood bank?">
            <p>
              No. The {FULL_NAME} is a made-up organisation, and PCBB is a working system built around it as a
              university project. Every donor, hospital and record in it is made up, and it cannot supply blood. It is
              not connected to any real blood bank or government body.
            </p>
            <p>If you or someone near you needs blood now, go to your nearest hospital.</p>
          </Question>
          <Question question="What do I need to create an account?">
            <p>
              Your CNIC number, your date of birth, and the date of issue printed on your card. You also choose an
              email address, which becomes your login ID, a password, and give a mobile number.
            </p>
            <p>
              In this demonstration the identity check uses a simulated NADRA, so only the made-up citizens in it can
              sign up.
            </p>
          </Question>
          <Question question="How often can I give blood?">
            <p>
              PCBB asks for {asWeeks(rules.daysBetweenDonations)} ({rules.daysBetweenDonations} days) between whole
              blood donations. Donors are aged {rules.minAge} to {rules.maxAge - 1}, and their haemoglobin must be{' '}
              {rules.minHemoglobin} g/dL or more on the day. A usual donation is about {rules.usualVolumeMl} mL.
            </p>
            <p>
              <Link to={DONOR_GUIDE.path} className={textLink}>
                Check your own age and timing in the donor guide
              </Link>
              .
            </p>
          </Question>
          <Question question="I forgot my password or my login ID. What now?">
            <p>
              Use{' '}
              <Link to="/recover" className={textLink}>
                Forgot password or login ID
              </Link>
              . You prove who you are with your CNIC card details, then set a new password with the recovery code you
              were given when you signed up.
            </p>
            <p>Lost the recovery code too? Blood bank staff can give you a one-time code at the counter.</p>
          </Question>
          <Question question="I work at a hospital or the blood bank. How do I get in?">
            <p>
              Staff accounts are set up by the PCBB administrator, not through the public sign-up. You are given a login
              ID and a one-time code.{' '}
              <Link to="/set-password" className={textLink}>
                Set your own password
              </Link>{' '}
              with the code, then{' '}
              <Link to="/login" className={textLink}>
                sign in
              </Link>
              . The administrator never sees your password.
            </p>
          </Question>
          <Question question="Who can see my details?">
            <p>
              You can always see your own record. Blood bank staff can open it to record a donation. Other roles see
              less: auditors and lab technicians see your CNIC with its middle hidden, and hospitals do not see the
              donor register at all.
            </p>
            <p>
              <a href="#security" className={textLink}>
                How your data is protected
              </a>
              .
            </p>
          </Question>
        </div>
      </Container>
    </section>
  );
}

// ------------------------------------------------------ Closing invitation

export function ClosingInvitation() {
  const { user } = useAuth();
  return (
    <section aria-labelledby="closing-title" className="pb-20 sm:pb-24">
      <Container>
        <div className="on-dark relative isolate overflow-hidden rounded-3xl bg-linear-to-br from-brand-700 via-brand-800 to-brand-950 px-6 py-14 text-center sm:px-12 sm:py-16">
          <svg viewBox="6 2 20 28" className="absolute -bottom-28 -right-6 -z-10 h-96 w-72 rotate-12 opacity-[0.07]" aria-hidden="true">
            <path d="M16 3C11 10 7 15 7 20a9 9 0 0 0 18 0c0-5-4-10-9-17z" fill="#fff" />
          </svg>
          <h2 id="closing-title" className="mx-auto max-w-2xl text-balance font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            {user ? 'Your record is one click away' : 'One donation can help up to three patients'}
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-lg text-brand-100">
            {user
              ? 'Open your dashboard to see your donations and what you can do next.'
              : 'A unit of blood can be split into red cells, plasma and platelets. Create your account today and be ready when it is needed.'}
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {user ? (
              <ButtonLink to="/dashboard" size="lg" variant="onDark">
                <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
                Open your dashboard
              </ButtonLink>
            ) : (
              <>
                <ButtonLink to="/register" size="lg" variant="onDark">
                  Create your account
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </ButtonLink>
                <ButtonLink to="/login" size="lg" variant="onDarkOutline">
                  Sign in
                </ButtonLink>
              </>
            )}
          </div>
        </div>
      </Container>
    </section>
  );
}
