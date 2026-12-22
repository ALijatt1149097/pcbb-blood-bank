// The parts of the home page that are mostly words: where to start, what
// PCBB does, how donating works, how data is protected, questions, and the
// closing invitation. The two interactive tools have their own files.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown, ArrowRight, CalendarCheck, Check, Clock, EyeOff, HeartHandshake, Hospital, IdCard, KeyRound,
  LayoutDashboard, Lock, LogIn, Plus, ScrollText, ShieldCheck, Syringe, UserCheck, type LucideIcon,
} from 'lucide-react';
import { ROLE_LABELS, type Role } from '../../api';
import { useAuth } from '../../auth';
import { asWeeks, type DonationRules } from '../../lib/eligibility';
import { ButtonLink } from '../ui';
import { CompatibilityExplorer } from './CompatibilityExplorer';
import { EligibilityCheck } from './EligibilityCheck';
import { Container, SectionHeading } from './parts';

const textLink = 'font-medium text-blue-800 underline';

// ------------------------------------------------------------ Where to start

const STARTS: { to: string; icon: LucideIcon; title: string; text: string }[] = [
  { to: '/register', icon: HeartHandshake, title: 'Become a donor', text: 'Create an account with your CNIC card. It takes about two minutes.' },
  { to: '/login', icon: LogIn, title: 'Sign in', text: 'Donors and staff use the same sign-in, with a login ID and password.' },
  { to: '/recover', icon: KeyRound, title: "Can't get in?", text: 'Find your login ID again or set a new password.' },
  { to: '/#check', icon: CalendarCheck, title: 'Can I donate today?', text: 'Check your age and timing before you make the trip.' },
];

/** Four doors, one per thing a visitor most often comes to do. */
export function QuickStart() {
  return (
    <section aria-labelledby="start-title" className="py-16 sm:py-20">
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

// ----------------------------------------------------------- What PCBB does

// `ready: false` marks a part that is planned but not built yet. The page
// says so openly. When a part is finished, change it to true here.
const PARTIES: { icon: LucideIcon; title: string; text: string; can: { text: string; ready: boolean }[] }[] = [
  {
    icon: HeartHandshake,
    title: 'Donors',
    text: 'People who give blood. Each person has one record, tied to their CNIC.',
    can: [
      { text: 'Create your own account, checked with NADRA', ready: true },
      { text: 'See every donation you have given', ready: true },
      { text: 'Know the first day you can give again', ready: true },
    ],
  },
  {
    icon: Syringe,
    title: 'Blood bank',
    text: 'Staff and lab technicians who collect, test and look after the blood.',
    can: [
      { text: 'Register donors and record each donation', ready: true },
      { text: 'Search the register by name, city or blood group', ready: true },
      { text: 'Track stock by blood group and expiry date', ready: false },
    ],
  },
  {
    icon: Hospital,
    title: 'Hospitals',
    text: 'Wards that need blood for their patients, quickly and safely.',
    can: [
      { text: 'Staff accounts linked to their hospital', ready: true },
      { text: 'Request blood for a patient', ready: false },
      { text: 'Follow a request from approval to delivery', ready: false },
    ],
  },
];

const ROLES_IN_ORDER: Role[] = ['DONOR', 'BANK_STAFF', 'LAB_TECH', 'HOSPITAL_STAFF', 'AUDITOR', 'SUPER_ADMIN'];

export function WhatItDoes() {
  return (
    <section id="what" aria-labelledby="what-title" className="border-y border-slate-200 bg-slate-50 py-20 sm:py-24">
      <Container>
        <SectionHeading id="what-title" label="What PCBB does" title="One system for donors, the blood bank and hospitals">
          Blood passes through three sets of hands. PCBB gives each of them the screens they need and keeps one
          shared, trusted record between them.
        </SectionHeading>

        <ol className="mt-12 grid gap-8 lg:grid-cols-3">
          {PARTIES.map(({ icon: Icon, title, text, can }, index) => (
            <li key={title} className="relative rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              {/* The arrows show the direction blood travels: donor, blood bank, hospital. */}
              {index > 0 && (
                <span aria-hidden="true" className="absolute -top-7 left-1/2 -translate-x-1/2 text-brand-300 lg:-left-7 lg:top-9 lg:translate-x-0">
                  <ArrowDown className="h-6 w-6 lg:hidden" />
                  <ArrowRight className="hidden h-6 w-6 lg:block" />
                </span>
              )}
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-brand-600 text-white">
                <Icon className="h-6 w-6" aria-hidden="true" />
              </span>
              <h3 className="mt-4 font-display text-xl font-bold text-slate-950">{title}</h3>
              <p className="mt-1 text-slate-700">{text}</p>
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
                    <span className={item.ready ? 'text-slate-800' : 'text-slate-600'}>
                      {item.text}
                      {!item.ready && (
                        <span className="mt-1 block w-fit rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">Coming next</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>

        <div className="mt-10 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 lg:flex-row lg:items-center lg:gap-8">
          <p className="max-w-sm text-slate-700">
            <strong className="font-display text-lg font-bold text-slate-950">Six roles.</strong> Each person sees only what
            their job needs, and the server checks every request.
          </p>
          <ul className="flex flex-wrap gap-2" aria-label="Roles in PCBB">
            {ROLES_IN_ORDER.map((role) => (
              <li key={role} className="rounded-full border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-800">
                {ROLE_LABELS[role]}
              </li>
            ))}
          </ul>
        </div>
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
              Already have an account?{' '}
              <Link to="/login" className={textLink}>
                Sign in
              </Link>
            </p>
          </div>
        )}
      </Container>
    </section>
  );
}

// ------------------------------------------------------------------- Tools

export function Tools({ rules }: { rules: DonationRules }) {
  return (
    <section id="check" aria-labelledby="check-title" className="border-y border-slate-200 bg-slate-50 py-20 sm:py-24">
      <Container>
        <SectionHeading id="check-title" label="Before you come in" title="Two quick checks you can do from home">
          No account needed. Both work straight away, on this page.
        </SectionHeading>
        <div className="mt-12 grid gap-6 lg:grid-cols-2">
          <EligibilityCheck rules={rules} />
          <CompatibilityExplorer />
        </div>
      </Container>
    </section>
  );
}

// -------------------------------------------------------------- Your data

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
    <section id="privacy" aria-labelledby="privacy-title" className="night-backdrop on-dark py-20 text-slate-200 sm:py-24">
      <Container>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-end">
          <SectionHeading id="privacy-title" label="Your data" title="Your details are guarded at every step" onDark>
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
          The live site is served over HTTPS only. Passwords are kept as one-way hashes, so staff can never see or read
          them. In this demo, NADRA is a simulated service holding made-up citizens: no real identity data is used.
        </p>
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
    <section id="faq" aria-labelledby="faq-title" className="py-20 sm:py-24">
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
              No. PCBB is a working system built as a university project. Every donor, hospital and record in it is
              made up, and it cannot supply blood.
            </p>
            <p>If you or someone near you needs blood now, go to your nearest hospital.</p>
          </Question>
          <Question question="What do I need to create an account?">
            <p>
              Your CNIC number, your date of birth, and the date of issue printed on your card. You also choose an
              email address, which becomes your login ID, a password, and give a mobile number.
            </p>
            <p>
              In this demo the identity check uses a simulated NADRA, so only the made-up citizens in it can sign up.
            </p>
          </Question>
          <Question question="How often can I give blood?">
            <p>
              PCBB asks for {asWeeks(rules.daysBetweenDonations)} ({rules.daysBetweenDonations} days) between whole
              blood donations. Donors are aged {rules.minAge} to {rules.maxAge - 1}, and their haemoglobin must be{' '}
              {rules.minHemoglobin} g/dL or more on the day. A usual donation is about {rules.usualVolumeMl} mL.
            </p>
            <p>
              <a href="#check" className={textLink}>
                Check your own age and timing
              </a>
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
              Staff accounts are set up by the PCBB administrator, not through the public sign-up.{' '}
              <Link to="/login" className={textLink}>
                Sign in
              </Link>{' '}
              with the login ID and password you were given.
            </p>
          </Question>
          <Question question="Who can see my details?">
            <p>
              You can always see your own record. Blood bank staff can open it to record a donation. Other roles see
              less: auditors and lab technicians see your CNIC with its middle hidden, and hospitals do not see the
              donor register at all.
            </p>
            <p>
              <a href="#privacy" className={textLink}>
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
