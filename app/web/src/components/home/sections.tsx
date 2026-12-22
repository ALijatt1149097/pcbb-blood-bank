// The parts of the home page below the headline, in the order they appear.
//
// The rule for this page: each part says one thing, in a large heading and a
// few short lines, and leaves the detail to the screens behind sign-in.
// Nothing here is in a bordered box unless it is something to press. The
// page is told apart by space, large type and bands of colour instead.
//
// Every line is something the system really does. If a part of PCBB is not
// built yet, it is not mentioned here.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, Check, Droplet, FlaskConical, HeartHandshake, Hospital, IdCard, LayoutDashboard, Lock, Plus, ScrollText, ShieldCheck, Syringe,
  Truck, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../../auth';
import { FULL_NAME, SHORT_NAME } from '../../lib/brand';
import { asWeeks, type DonationRules } from '../../lib/eligibility';
import { msg, rich, t } from '../../lib/i18n';
import { ButtonLink } from '../ui';
import { Container, SectionHeading, textLink } from './parts';
import { DONOR_GUIDE } from './SiteHeader';

/** A link that stands on its own line and points onward, with an arrow that moves a little under the mouse. */
function OnwardLink({ to, children, onDark = false }: { to: string; children: ReactNode; onDark?: boolean }) {
  return (
    <Link
      to={to}
      className={`group inline-flex min-h-11 items-center gap-1.5 font-semibold underline-offset-4 hover:underline ${
        onDark ? 'text-white' : 'text-brand-700 hover:text-brand-800'
      }`}
    >
      {children}
      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
    </Link>
  );
}

// ------------------------------------------------------------ The platform

/**
 * The three groups PCBB serves, in the order blood travels. Each has one
 * line, three things it can do, and its way in.
 */
const SIDES: { icon: LucideIcon; name: string; line: string; can: string[]; door: { to: string; label: string } }[] = [
  {
    icon: HeartHandshake,
    name: msg('Donors'),
    line: msg('Give blood and follow every donation.'),
    can: [msg('Sign up with your CNIC card'), msg('Know the day you can give again'), msg('A free ride to donate, and a gift after')],
    door: { to: '/register', label: msg('Become a donor') },
  },
  {
    icon: Syringe,
    name: msg('Blood bank'),
    line: msg('Collect, test and store in one place.'),
    can: [msg('Record every donation'), msg('Test every bag before it is released'), msg('Watch stock by group and expiry')],
    door: { to: '/login', label: msg('Staff sign in') },
  },
  {
    icon: Hospital,
    name: msg('Hospitals'),
    line: msg('Request blood and follow it to the ward.'),
    can: [msg('Request blood for a patient'), msg('Follow it from approval to delivery'), msg('See only your own hospital’s requests')],
    door: { to: '/login', label: msg('Hospital sign in') },
  },
];

export function Platform() {
  const { user } = useAuth();
  return (
    <section id="platform" aria-labelledby="platform-title" className="py-20 sm:py-28">
      <Container>
        <SectionHeading id="platform-title" label={t('The platform')} title={t('One system, three sides')} />
        <div className="mt-14 grid gap-12 md:grid-cols-3 md:gap-0 md:divide-x md:divide-slate-200">
          {SIDES.map(({ icon: Icon, name, line, can, door }) => (
            <div key={name} className="md:px-8 md:first:ps-0 md:last:pe-0 lg:px-10">
              <span className="grid h-16 w-16 place-items-center rounded-full bg-brand-50 text-brand-700 ring-8 ring-brand-50/50">
                <Icon className="h-7 w-7" aria-hidden="true" />
              </span>
              <h3 className="mt-7 font-display text-3xl font-extrabold tracking-tight text-slate-950">{t(name)}</h3>
              <p className="mt-2 text-lg text-slate-700">{t(line)}</p>
              <ul className="mt-6 space-y-3 text-slate-800">
                {can.map((item) => (
                  <li key={item} className="flex gap-3">
                    <Check className="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                    {t(item)}
                  </li>
                ))}
              </ul>
              {/* Someone who is signed in is already through the door. */}
              {!user && (
                <p className="mt-5">
                  <OnwardLink to={door.to}>{t(door.label)}</OnwardLink>
                </p>
              )}
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}

// ------------------------------------------------------------ How it works

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: IdCard, title: msg('Sign up'), text: msg('Your CNIC is checked with NADRA.') },
  { icon: Droplet, title: msg('Give blood'), text: msg('Staff add the donation to your record.') },
  { icon: FlaskConical, title: msg('Tested'), text: msg('Five lab tests before a bag is released.') },
  { icon: Truck, title: msg('Delivered'), text: msg('A hospital asks, and the bank sends it.') },
];

export function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="bg-brand-50/60 py-20 sm:py-28">
      <Container>
        <SectionHeading id="how-title" label={t('How it works')} title={t('From donor to ward in four steps')} center />

        {/*
          One line runs through the four steps: down the side on a phone,
          across the page on a tablet or laptop. The steps sit on it like stations.
        */}
        <ol className="relative mt-16 grid gap-10 md:grid-cols-4 md:gap-6">
          <span className="absolute bottom-10 start-8 top-10 w-0.5 -translate-x-1/2 bg-brand-200 md:bottom-auto md:start-[12.5%] md:end-[12.5%] md:top-8 md:h-0.5 md:w-auto md:translate-x-0 rtl:translate-x-1/2 rtl:md:translate-x-0" aria-hidden="true" />
          {STEPS.map(({ icon: Icon, title, text }, index) => (
            <li key={title} className="relative flex items-start gap-5 md:flex-col md:items-center md:gap-0 md:text-center">
              <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-brand-600 text-white shadow-lg shadow-brand-900/20 ring-8 ring-[#fef7f7]">
                <Icon className="h-7 w-7" aria-hidden="true" />
              </span>
              <div className="md:mt-6">
                <p className="text-sm font-semibold uppercase tracking-[0.2em] text-brand-700">{t('Step {n}', { n: index + 1 })}</p>
                <h3 className="mt-1 font-display text-2xl font-extrabold tracking-tight text-slate-950">{t(title)}</h3>
                <p className="mt-2 text-slate-700 md:mx-auto md:max-w-[14rem]">{t(text)}</p>
              </div>
            </li>
          ))}
        </ol>

        <p className="mt-14 text-center">
          <OnwardLink to={DONOR_GUIDE.path}>{t('Can you give? Open the donor guide')}</OnwardLink>
        </p>
      </Container>
    </section>
  );
}

// ---------------------------------------------------- Security and privacy

const SAFEGUARDS: { icon: LucideIcon; text: string }[] = [
  { icon: IdCard, text: msg('Identity checked with NADRA') },
  { icon: Lock, text: msg('AES-256 encryption') },
  { icon: ShieldCheck, text: msg('Access by role') },
  { icon: ScrollText, text: msg('Every action logged') },
];

/** The same CNIC number in the three places it appears. The number is an example, not a person's. */
const CNIC_VIEWS: { where: string; value: string; quiet?: boolean }[] = [
  { where: msg('On your card'), value: '35202-1234567-1' },
  { where: msg('In staff lists'), value: '35202-*******-1' },
  { where: msg('In the database'), value: 'v1.kQ3x…9fZc', quiet: true },
];

export function Safeguards() {
  return (
    <section id="security" aria-labelledby="security-title" className="night-backdrop on-dark py-20 text-slate-200 sm:py-28">
      <Container>
        <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
          <SectionHeading id="security-title" label={t('Security')} title={t('Your details stay yours')} onDark>
            {t('Checked once, encrypted, and shown only to the people whose work needs them.')}
          </SectionHeading>

          {/* A picture of the idea: what you see, what staff see, and what is actually kept. */}
          <dl className="divide-y divide-white/15">
            {CNIC_VIEWS.map(({ where, value, quiet }) => (
              <div key={where} className="py-5 first:pt-0 last:pb-0">
                <dt className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-300">{t(where)}</dt>
                <dd dir="ltr" className={`mt-2 font-mono rtl:text-end text-2xl tabular-nums tracking-tight sm:text-4xl ${quiet ? 'text-brand-300' : 'text-white'}`}>{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <ul className="mt-16 grid gap-x-8 gap-y-5 border-t border-white/15 pt-10 sm:grid-cols-2 lg:grid-cols-4">
          {SAFEGUARDS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3 font-semibold text-white">
              <Icon className="h-6 w-6 shrink-0 text-brand-300" aria-hidden="true" />
              {t(text)}
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

// ----------------------------------------------------- How the system is run

/** Four facts about how PCBB is built and run, each as one large word or number with a few words under it. */
const PRACTICES: { figure: string; text: string }[] = [
  { figure: msg('200+'), text: msg('automated tests on every change') },
  { figure: msg('Daily'), text: msg('backups, with a copy kept off the server') },
  { figure: msg('HTTPS'), text: msg('on every page and every request') },
  { figure: msg('AA'), text: msg('accessibility target, WCAG 2.2') },
];

export function Reliability() {
  return (
    <section aria-labelledby="run-title" className="py-20 sm:py-24">
      <Container>
        <h2 id="run-title" className="text-center text-sm font-semibold uppercase tracking-[0.2em] text-brand-700">
          {t('Run like a real service')}
        </h2>
        <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-4">
          {PRACTICES.map(({ figure, text }) => (
            // The words come first in the code, as a list of terms needs, and are shown under the figure.
            <div key={figure} className="flex flex-col-reverse justify-end text-center">
              <dt className="mx-auto mt-2 max-w-[13rem] text-slate-700">{t(text)}</dt>
              <dd className="font-display text-5xl font-extrabold tracking-tight text-slate-950 lg:text-6xl">
                <bdi>{t(figure)}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      </Container>
    </section>
  );
}

// --------------------------------------------------------------- Questions

function Question({ question, children }: { question: string; children: ReactNode }) {
  return (
    <details className="faq-item group border-b border-slate-200">
      <summary className="flex min-h-16 cursor-pointer items-center justify-between gap-4 py-4 font-display text-xl font-bold text-slate-950 hover:text-brand-700">
        {question}
        <span className="faq-sign grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-700 transition-transform group-hover:bg-brand-50 group-hover:text-brand-700 motion-reduce:transition-none" aria-hidden="true">
          <Plus className="h-4 w-4" />
        </span>
      </summary>
      <p className="max-w-2xl pb-6 text-lg leading-relaxed text-slate-700">{children}</p>
    </details>
  );
}

export function Questions({ rules }: { rules: DonationRules }) {
  return (
    <section id="faq" aria-labelledby="faq-title" className="border-t border-slate-200 py-20 sm:py-28">
      <Container>
        <SectionHeading id="faq-title" label={t('Questions')} title={t('Good to know')} center />
        {/* A narrow column: short lines are easier to read than ones that run the width of the page. */}
        <div className="mx-auto mt-12 max-w-3xl border-t border-slate-200">
          <Question question={t('Is PCBB a real blood bank?')}>
            {t('No. The Pakistan Central Blood Bank is made up, and so is every person, hospital and record in this system. It is a university project and cannot supply blood. In an emergency, go to your nearest hospital.')}
          </Question>
          <Question question={t('What do I need to sign up?')}>
            {t('Your CNIC number, your date of birth and the issue date on your card, plus an email address and a mobile number. In this demo NADRA is simulated, so only its made-up citizens can sign up.')}
          </Question>
          <Question question={t('How often can I give blood?')}>
            {rich('Every {gap}, from age {min} to {max}, with a haemoglobin of {hb} g/dL or more on the day. {link}.', {
              gap: asWeeks(rules.daysBetweenDonations),
              min: rules.minAge,
              max: rules.maxAge - 1,
              hb: rules.minHemoglobin,
              link: (
                <Link to={DONOR_GUIDE.path} className={textLink}>
                  {t('Check your own dates in the donor guide')}
                </Link>
              ),
            })}
          </Question>
          <Question question={t('I forgot my password or my login ID')}>
            {rich('Use {link}. You prove who you are with your card details and your recovery code. Lost the code too? Blood bank staff can give you a one-time code.', {
              link: (
                <Link to="/recover" className={textLink}>
                  {t('Forgot password or login ID')}
                </Link>
              ),
            })}
          </Question>
          <Question question={t('I work at a hospital or the blood bank')}>
            {rich('Your account is set up by the PCBB administrator, not through the public sign-up. You are given a login ID and a one-time code. {setLink} with the code, then {signInLink}.', {
              setLink: (
                <Link to="/set-password" className={textLink}>
                  {t('Set your own password')}
                </Link>
              ),
              signInLink: (
                <Link to="/login" className={textLink}>
                  {t('sign in')}
                </Link>
              ),
            })}
          </Question>
          <Question question={t('Who can see my details?')}>
            {t('You, and the blood bank staff who record your donations. Auditors and the lab see your CNIC with its middle hidden. Hospitals never see the donor register.')}
          </Question>
        </div>
      </Container>
    </section>
  );
}

// ---------------------------------------------------------------- The doors

/**
 * The ways in, as large panels at the foot of a public page. To add a way in
 * (for example a page for people who need blood), add an entry here: the
 * panels share the row equally.
 */
const DOORS: {
  look: 'red' | 'night';
  label: string;
  title: string;
  text: string;
  button: { to: string; label: string };
  also: { to: string; label: string };
}[] = [
  {
    look: 'red',
    label: msg('For donors'),
    title: msg('Give blood'),
    text: msg('All you need to start is your CNIC card.'),
    button: { to: '/register', label: msg('Become a donor') },
    also: { to: DONOR_GUIDE.path, label: msg('Read the donor guide') },
  },
  {
    look: 'night',
    label: msg('For staff and hospitals'),
    title: msg('Welcome back'),
    text: msg('Donors, staff and hospitals share one sign-in.'),
    button: { to: '/login', label: msg('Sign in') },
    also: { to: '/recover', label: msg('Can’t get in?') },
  },
];

const DOOR_LOOKS = {
  red: 'bg-linear-to-br from-brand-600 via-brand-700 to-brand-900',
  night: 'night-backdrop',
};

/** A large, faint drop in the corner of a panel. */
function CornerDrop() {
  return (
    <svg viewBox="6 2 20 28" className="pointer-events-none absolute -bottom-24 -end-8 -z-10 h-80 w-60 rotate-12 opacity-[0.08]" aria-hidden="true">
      <path d="M16 3C11 10 7 15 7 20a9 9 0 0 0 18 0c0-5-4-10-9-17z" fill="#fff" />
    </svg>
  );
}

/** `page` is the public page the panels are on: a link that would lead to that same page is left out. */
export function Doors({ page = 'home' }: { page?: 'home' | 'guide' }) {
  const { user } = useAuth();
  const panel = 'on-dark relative isolate flex flex-col overflow-hidden rounded-[2rem] px-7 py-10 sm:px-12 sm:py-14';

  // Someone who is signed in has one door: their own dashboard.
  if (user) {
    return (
      <section aria-labelledby="doors-title" className="pb-20 sm:pb-28">
        <Container>
          <div className={`${panel} ${DOOR_LOOKS.red} items-center text-center`}>
            <CornerDrop />
            <h2 id="doors-title" className="font-display text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
              {t('Your dashboard is one click away')}
            </h2>
            <ButtonLink to="/dashboard" size="lg" variant="onDark" className="mt-8">
              <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
              {t('Open your dashboard')}
            </ButtonLink>
          </div>
        </Container>
      </section>
    );
  }

  return (
    <section aria-labelledby="doors-title" className="pb-20 sm:pb-28">
      <Container>
        <h2 id="doors-title" className="sr-only">
          {t('Where would you like to start?')}
        </h2>
        <div className="grid gap-5 lg:auto-cols-fr lg:grid-flow-col">
          {DOORS.map(({ look, label, title, text, button, also }) => (
            <div key={title} className={`${panel} ${DOOR_LOOKS[look]}`}>
              <CornerDrop />
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-white/80">{t(label)}</p>
              <h3 className="mt-3 font-display text-4xl font-extrabold tracking-tight text-white sm:text-5xl">{t(title)}</h3>
              <p className="mt-3 text-lg text-white/90">{t(text)}</p>
              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2">
                <ButtonLink to={button.to} size="lg" variant="onDark">
                  {t(button.label)}
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </ButtonLink>
                {!(page === 'guide' && also.to === DONOR_GUIDE.path) && (
                  <OnwardLink to={also.to} onDark>
                    {t(also.label)}
                  </OnwardLink>
                )}
              </div>
            </div>
          ))}
        </div>
      </Container>
    </section>
  );
}
