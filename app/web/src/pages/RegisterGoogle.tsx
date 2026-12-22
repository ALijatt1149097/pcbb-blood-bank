// The one more step after "Continue with Google", for a Google account that
// PCBB does not know yet.
//
// Google has told the server "this person owns this Google account". It
// cannot tell us who the person is. So, once:
//   - someone new proves who they are with their CNIC card (checked with
//     NADRA, one account per CNIC, exactly as when creating an account with
//     a password), or
//   - someone who already has a PCBB account enters its password, and
//     Google is connected to that account.
// After that, Google alone signs them in.
import { msg, rich, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, ApiError, BLOOD_GROUPS, errorMessage, type User } from '../api';
import { useAuth } from '../auth';
import { GoogleLogo, GoogleSignIn } from '../components/GoogleButton';
import { Alert, AuthShell, Button, Field, PasswordField, RecoveryCodeBox, Select } from '../components/ui';
import { formatCnic, isCnic, today } from '../lib/format';
import { insideAndroidApp, useGoogleStatus } from '../lib/google';
import { useSite } from '../lib/site';
import { NO_PERSON, TypedPersonFields, typedPersonProblem } from '../components/TypedPerson';

type Path = 'new' | 'existing';

export function RegisterGoogle() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const status = useGoogleStatus();
  const [path, setPath] = useState<Path>('new');
  const [form, setForm] = useState({ cnic: '', dateOfBirth: '', cnicIssueDate: '', phone: '', bloodGroup: '', email: '', password: '' });
  const [person, setPerson] = useState(NO_PERSON);
  // Open sign-up: the ID service is not asked, so the person types their name, gender and city.
  const open = useSite()?.idCheck === 'open';
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // True once the server said the waiting Google sign-in has run out.
  const [ranOut, setRanOut] = useState(false);
  const [created, setCreated] = useState<{ user: User; recoveryCode: string } | null>(null);
  const [saved, setSaved] = useState(false);

  const set = (name: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value });

  // Already signed in (and not in the middle of finishing): nothing to do here.
  if (user && !created) return <Navigate to="/dashboard" replace />;

  /** Shows what went wrong. A sign-in that ran out of time gets the "start again" screen instead. */
  function failed(e: unknown) {
    if (e instanceof ApiError && e.data.code === 'GOOGLE_SIGN_IN_GONE') return setRanOut(true);
    setError(errorMessage(e));
    // "This CNIC already has an account": the other choice is the way forward.
    if (e instanceof ApiError && e.data.code === 'ACCOUNT_EXISTS') setPath('existing');
  }

  async function createAccount(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!isCnic(form.cnic)) return setError(t('Enter all 13 digits of your CNIC'));
    if (!form.dateOfBirth) return setError(t('Enter your date of birth'));
    if (!form.cnicIssueDate) return setError(t('Enter the date of issue printed on your card'));
    if (form.cnicIssueDate <= form.dateOfBirth) return setError(t('The card issue date must be after your date of birth'));
    if (open && typedPersonProblem(person)) return setError(typedPersonProblem(person));
    if (!/^03\d{2}-?\d{7}$/.test(form.phone.trim())) return setError(t('Enter your mobile number like 0300-1234567'));
    if (!agreed) return setError(t('Tick the box to confirm these are your own details'));

    setBusy(true);
    try {
      const { cnic, dateOfBirth, cnicIssueDate, phone, bloodGroup } = form;
      setCreated(
        await api<{ user: User; recoveryCode: string }>('/auth/google/register', {
          method: 'POST',
          body: { cnic, dateOfBirth, cnicIssueDate, phone, bloodGroup: bloodGroup || null, ...(open ? { ...person, fullName: person.fullName.trim() } : {}) },
        }),
      );
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  }

  async function connectAccount(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!form.email.trim() || !form.password) return setError(t('Enter the login ID and password of your PCBB account'));
    setBusy(true);
    try {
      await api<User>('/auth/google/connect', { method: 'POST', body: { email: form.email, password: form.password } });
      await refresh(); // the server signed us in; this loads the account
      navigate('/dashboard', { replace: true });
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  }

  async function useAnotherAccount() {
    await api('/auth/google/cancel', { method: 'POST' }).catch(() => undefined);
    navigate('/login', { replace: true });
  }

  async function finish() {
    await refresh();
    navigate('/dashboard', { replace: true });
  }

  if (created) {
    return (
      <AuthShell title={t('Account created')} subtitle={t('Welcome, {name}', { name: created.user.fullName })} wide>
        <div className="space-y-4">
          <Alert kind="success">
            {created.user.nadraVerified
              ? rich('Your identity was verified and your account is ready. You sign in with Google ({email}). There is no password to remember.', {
                  email: <strong><bdi dir="ltr">{created.user.email}</bdi></strong>,
                })
              : rich('Your account is ready. You sign in with Google ({email}). There is no password to remember.', {
                  email: <strong><bdi dir="ltr">{created.user.email}</bdi></strong>,
                })}
          </Alert>
          <p className="text-sm text-slate-700">
            {t('One thing to keep: this recovery code. If you ever lose your Google account, the code and your CNIC card get you back in.')}
          </p>
          <RecoveryCodeBox code={created.recoveryCode} account={created.user.email} />
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="mt-1 h-5 w-5" />
            <span>{t('I have saved my recovery code somewhere safe.')}</span>
          </label>
          <Button type="button" className="w-full" disabled={!saved} onClick={finish}>
            {t('Continue to my account')}
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (!status) {
    return (
      <AuthShell title={t('One more step')}>
        <p className="text-center text-slate-600">{t('Loading…')}</p>
      </AuthShell>
    );
  }

  // Opened directly, or the 15 minutes are over: this page has nothing to work with.
  if (!status.pending || ranOut) {
    return (
      <AuthShell title={t('Start with Google')} subtitle={t('This step follows a Google sign-in')}>
        <div className="space-y-4">
          <Alert kind="info">
            {ranOut
              ? t('Your Google sign-in has run out of time. Nothing was saved. Please start again.')
              : t('There is no Google sign-in waiting here. It may have run out of time. Please start again.')}
          </Alert>
          <GoogleSignIn status={status} divider={false} />
          {insideAndroidApp() && <p className="text-sm text-slate-700">{t('Go back to the sign-in screen of the app and choose Google again.')}</p>}
          <p className="text-center text-sm">
            <Link to="/login" className="font-medium text-blue-800 underline">
              {t('Back to sign in')}
            </Link>
          </p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t('One more step')} subtitle={t('Tell us who you are, once')} wide>
      <div className="mb-4 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
        <GoogleLogo className="h-5 w-5 shrink-0" />
        <p className="min-w-0 flex-1 break-words">
          Signed in with Google as <strong>{status.pending.email}</strong>
        </p>
      </div>
      <p className="mb-4 text-sm text-slate-700">
        {t('Google confirmed that this Google account is yours. It cannot tell us who you are, so we ask once. After this, Google is all you need to sign in.')}
      </p>

      <fieldset className="mb-4">
        <legend className="mb-2 text-sm font-medium text-slate-800">{t('Which one are you?')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ['new', msg('I am new to PCBB'), msg('Check my CNIC card and create my account')],
              ['existing', msg('I already have a PCBB account'), msg('Connect Google to it')],
            ] as const
          ).map(([value, label, hint]) => (
            <label
              key={value}
              className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm ${path === value ? 'border-brand-600 bg-brand-50' : 'border-slate-300 bg-white'}`}
            >
              <input
                type="radio"
                name="path"
                value={value}
                checked={path === value}
                onChange={() => {
                  setError('');
                  setPath(value);
                }}
                className="mt-1 h-4 w-4"
              />
              <span>
                <span className="block font-semibold text-slate-900">{t(label)}</span>
                <span className="block text-slate-700">{t(hint)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}

      {path === 'new' ? (
        <form onSubmit={createAccount} className="space-y-4" noValidate>
          <p className="text-sm text-slate-700">
            {open
              ? t('Have your CNIC card with you and enter your details as printed on it. Each person can have one account.')
              : t('Have your CNIC card with you. We check these three details with NADRA. Each person can have one account.')}
          </p>
          {open && <TypedPersonFields value={person} onChange={setPerson} />}
          <Field
            id="cnic"
            label={t('CNIC number')}
            hint={t('13 digits. Dashes are added for you.')}
            inputMode="numeric"
            autoComplete="off"
            placeholder="35202-1234567-1"
            value={form.cnic}
            onChange={(e) => setForm({ ...form, cnic: formatCnic(e.target.value) })}
          />
          <Field id="dateOfBirth" label={t('Date of birth')} hint={t('As printed on your card.')} type="date" max={today()} autoComplete="bday" value={form.dateOfBirth} onChange={set('dateOfBirth')} />
          <Field
            id="cnicIssueDate"
            label={t('Card date of issue')}
            hint={t('Printed on the front of your card as “Date of Issue”.')}
            type="date"
            max={today()}
            autoComplete="off"
            value={form.cnicIssueDate}
            onChange={set('cnicIssueDate')}
          />
          <Field
            id="phone"
            label={t('Mobile number')}
            hint={t('For example 0300-1234567. The blood bank uses it to reach you.')}
            type="tel"
            autoComplete="tel"
            value={form.phone}
            onChange={set('phone')}
          />
          <Select id="bloodGroup" label={t('Blood group (optional)')} hint={t('Leave it if you are not sure. It is confirmed when you donate.')} value={form.bloodGroup} onChange={set('bloodGroup')}>
            <option value="">{t('I don\'t know yet')}</option>
            {BLOOD_GROUPS.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </Select>
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-5 w-5" />
            <span>
              {t('These are my own details. I agree that PCBB keeps them to manage my blood donations. My CNIC, phone and address are stored encrypted. From Google, PCBB keeps only my email address.')}
            </span>
          </label>
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? (open ? t('Creating your account…') : t('Checking with NADRA…')) : t('Create my account')}
          </Button>
        </form>
      ) : (
        <form onSubmit={connectAccount} className="space-y-4" noValidate>
          <p className="text-sm text-slate-700">
            {t('Enter the login ID and password of your PCBB account, this once. It proves the account is yours. From then on Google signs you in, and your password keeps working too.')}
          </p>
          <Field id="email" label={t('Login ID (your email)')} type="email" autoComplete="username" value={form.email} onChange={set('email')} />
          <PasswordField id="password" label={t('Password')} autoComplete="current-password" value={form.password} onChange={set('password')} />
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? t('Connecting…') : t('Connect Google and sign in')}
          </Button>
          <p className="text-center text-sm">
            <Link to="/recover" className="font-medium text-blue-800 underline">
              {t('Forgot password or login ID?')}
            </Link>
          </p>
        </form>
      )}

      <p className="mt-6 border-t border-slate-200 pt-4 text-center text-sm">
        {t('Not {email}?', { email: ltr(status.pending.email) })}{' '}
        <button type="button" onClick={useAnotherAccount} className="min-h-8 font-medium text-blue-800 underline">
          {t('Use a different Google account')}
        </button>
      </p>
    </AuthShell>
  );
}
