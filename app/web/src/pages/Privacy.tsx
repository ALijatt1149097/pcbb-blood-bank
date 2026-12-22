// The privacy page: what PCBB keeps about a person, why, and what it never
// does with it. It is public and short on purpose. Google's sign-in screen
// links to it, so that a person can read it before they continue.
//
// It is in English only for now. When it changes, check it against
// docs/network-security/ACCOUNTS-AND-PII.md and GOOGLE-SIGN-IN.md, which
// describe what the code really does.
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Container } from '../components/home/parts';
import { PublicShell } from '../components/home/PublicShell';
import { FULL_NAME, SHORT_NAME } from '../lib/brand';
import { useDocumentTitle } from '../lib/hooks';

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="font-display text-2xl font-extrabold tracking-tight text-slate-950">{title}</h2>
      <div className="mt-3 space-y-3 text-lg leading-relaxed text-slate-700">{children}</div>
    </section>
  );
}

export function Privacy() {
  useDocumentTitle('Privacy');
  return (
    <PublicShell page="other">
      <Container className="max-w-3xl pb-20 pt-14 sm:pt-20">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-brand-700">Privacy</p>
        <h1 className="mt-4 font-display text-4xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-5xl">
          What {SHORT_NAME} keeps about you
        </h1>
        <p className="mt-6 text-xl leading-relaxed text-slate-700">
          {FULL_NAME} ({SHORT_NAME}) is a student demonstration of a blood bank system. It is not a real blood bank, and
          it cannot supply blood. This page says what the site stores when you use it.
        </p>

        <Part title="What we keep">
          <p>When you create an account, we keep what you type:</p>
          <ul className="list-disc space-y-1 ps-6">
            <li>your name, gender and city</li>
            <li>your CNIC number, date of birth and the issue date of your card</li>
            <li>your mobile number and, if you give it, your blood group</li>
            <li>your email address, which is your login ID</li>
          </ul>
          <p>
            As you use the site we also keep what you do in it: donations, appointments, appeals and offers, rides and
            gifts, and a log of sign-ins and important actions.
          </p>
        </Part>

        <Part title="If you use “Continue with Google”">
          <p>
            Google tells us two things only: your email address, and the number that identifies your Google account. We
            ask Google for nothing else. We never see your Google password, your contacts, your files or your name from
            Google, and we never post or send anything in your name.
          </p>
          <p>You can disconnect Google at any time in My account.</p>
        </Part>

        <Part title="Why we keep it">
          <p>
            To let you sign in, to keep one account per person, to keep your blood record, and to let a blood bank or a
            person who needs blood reach a donor who agreed to be reached.
          </p>
        </Part>

        <Part title="How it is protected">
          <ul className="list-disc space-y-1 ps-6">
            <li>Your CNIC, date of birth, card issue date and phone number are stored encrypted.</li>
            <li>Passwords are stored only as a one-way fingerprint. Nobody, including staff, can read them.</li>
            <li>Lists show a masked CNIC. Only blood bank staff who need the full record can open it, and each time is logged.</li>
            <li>A donor and the person who posted an appeal see each other's contact details only after the donor offers to help.</li>
            <li>Your location is used only if you agree, only for a live ride or request map, and only while it is open.</li>
          </ul>
        </Part>

        <Part title="What we never do">
          <p>We do not sell your details, show adverts, or share your details with anyone outside this demonstration.</p>
        </Part>

        <Part title="Your choices">
          <p>
            You can see and change your details in <Link to="/account" className="font-medium text-blue-800 underline">My account</Link>.
            Because this is a demonstration, please do not rely on it for real medical needs. In an emergency, go to
            your nearest hospital.
          </p>
          <p>
            To ask for your account to be removed, or to ask a question, open an issue on the project page:{' '}
            <a href="https://github.com/ALijatt1149097/pcbb-blood-bank/issues" className="font-medium text-blue-800 underline" rel="noreferrer">
              github.com/ALijatt1149097/pcbb-blood-bank
            </a>
            .
          </p>
        </Part>
      </Container>
    </PublicShell>
  );
}
