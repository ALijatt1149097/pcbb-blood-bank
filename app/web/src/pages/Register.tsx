// Create your own account in two steps: prove who you are with your CNIC
// card, then choose a login. The server checks the card details with the ID
// service (NADRA) and allows one account per CNIC.
import { rich, t } from '../lib/i18n';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, ApiError, BLOOD_GROUPS, errorMessage, type User } from '../api';
import { useAuth } from '../auth';
import { GoogleSignIn } from '../components/GoogleButton';
import { Alert, AuthShell, Button, Field, PasswordField, PasswordRules, RecoveryCodeBox, Select } from '../components/ui';
import { formatCnic, isCnic, passwordChecks, today } from '../lib/format';
import { useGoogleStatus } from '../lib/google';
import { useSite } from '../lib/site';
import { NO_PERSON, TypedPersonFields, typedPersonProblem } from '../components/TypedPerson';

export function Register() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState<1 | 2>(1);
  const [form, setForm] = useState({
    cnic: '', dateOfBirth: '', cnicIssueDate: '', email: '', password: '', confirm: '', phone: '', bloodGroup: '',
  });
  const [person, setPerson] = useState(NO_PERSON);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ user: User; recoveryCode: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const google = useGoogleStatus();

  const set = (name: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value });
  const checks = passwordChecks(form.password);
  const site = useSite();
  // Open sign-up: the ID service is not asked, so the person types their name, gender and city.
  const open = site?.idCheck === 'open';

  // Already signed in (and not in the middle of finishing registration): nothing to do here.
  if (user && !created) return <Navigate to="/dashboard" replace />;

  // An administrator has paused sign-up. Say so before anyone fills in the
  // form. (The server refuses too: this only saves people the typing.)
  if (site && !site.registrationOpen && !created) {
    return (
      <AuthShell title={t('Create your account')} subtitle={t('Sign-up is paused')}>
        <Alert kind="info">
          <span dir="auto">{site.registrationMessage}</span>
        </Alert>
        <p className="mt-6 border-t border-slate-200 pt-4 text-center text-sm">
          {t('Already have an account?')}{' '}
          <Link to="/login" className="font-medium text-blue-800 underline">
            {t('Sign in')}
          </Link>
        </p>
      </AuthShell>
    );
  }

  function toStepTwo(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!isCnic(form.cnic)) return setError(t('Enter all 13 digits of your CNIC'));
    if (!form.dateOfBirth) return setError(t('Enter your date of birth'));
    if (!form.cnicIssueDate) return setError(t('Enter the date of issue printed on your card'));
    if (form.cnicIssueDate <= form.dateOfBirth) return setError(t('The card issue date must be after your date of birth'));
    if (open && typedPersonProblem(person)) return setError(typedPersonProblem(person));
    setStep(2);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return setError(t('Enter a valid email address, for example name@example.com'));
    if (checks.some((c) => !c.ok)) return setError(t('The password does not meet the rules shown under it yet'));
    if (form.password !== form.confirm) return setError(t('The two passwords are not the same'));
    if (!/^03\d{2}-?\d{7}$/.test(form.phone.trim())) return setError(t('Enter your mobile number like 0300-1234567'));
    if (!agreed) return setError(t('Tick the box to confirm these are your own details'));

    setBusy(true);
    try {
      const { confirm: _confirm, bloodGroup, ...rest } = form;
      setCreated(
        await api<{ user: User; recoveryCode: string }>('/auth/register', {
          method: 'POST',
          body: { ...rest, bloodGroup: bloodGroup || null, ...(open ? { ...person, fullName: person.fullName.trim() } : {}) },
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
      // 422 and 429 are about the card details, which are on the first step.
      if (e instanceof ApiError && (e.status === 422 || e.status === 429)) setStep(1);
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    await refresh(); // the server already signed us in; this loads the account
    navigate('/dashboard', { replace: true });
  }

  if (created) {
    return (
      <AuthShell title={t('Account created')} subtitle={t('Welcome, {name}', { name: created.user.fullName })} wide>
        <div className="space-y-4">
          <Alert kind="success">
            {created.user.nadraVerified
              ? rich('Your identity was verified and your account is ready. Your login ID is {email}.', { email: <strong dir="ltr">{created.user.email}</strong> })
              : rich('Your account is ready. Your login ID is {email}.', { email: <strong dir="ltr">{created.user.email}</strong> })}
          </Alert>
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

  return (
    <AuthShell
      title={t('Create an account')}
      subtitle={step === 1 ? (open ? t('Step 1 of 2: Your details') : t('Step 1 of 2: Prove who you are')) : t('Step 2 of 2: Choose your login')}
      wide
    >
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}

      {step === 1 ? (
        <form onSubmit={toStepTwo} className="space-y-4" noValidate>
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
          <Field
            id="dateOfBirth"
            label={t('Date of birth')}
            hint={t('As printed on your card.')}
            type="date"
            max={today()}
            autoComplete="bday"
            value={form.dateOfBirth}
            onChange={set('dateOfBirth')}
          />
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
          <Button type="submit" className="w-full">
            {t('Continue')}
          </Button>
          {/* No password to choose: Google signs you in. The CNIC check still follows. */}
          <GoogleSignIn status={google} />
        </form>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field
            id="email"
            label={t('Email')}
            hint={t('This becomes your login ID.')}
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={set('email')}
          />
          <div>
            <PasswordField id="password" label={t('Password')} autoComplete="new-password" value={form.password} onChange={set('password')} />
            <PasswordRules checks={checks} />
            <p className="mt-1 text-sm text-slate-600">{t('Do not use your name, email or CNIC in it.')}</p>
          </div>
          <PasswordField id="confirm" label={t('Password again')} autoComplete="new-password" value={form.confirm} onChange={set('confirm')} />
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
              <option key={g} dir="ltr">
                {g}
              </option>
            ))}
          </Select>
          <label className="flex min-h-11 items-start gap-3 text-sm">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 h-5 w-5" />
            <span>
              {t('These are my own details. I agree that PCBB keeps them to manage my blood donations. My CNIC, phone and address are stored encrypted.')}
            </span>
          </label>
          <div className="flex gap-3">
            <Button type="button" variant="secondary" onClick={() => { setError(''); setStep(1); }}>
              {t('Back')}
            </Button>
            <Button type="submit" disabled={busy} className="flex-1">
              {busy ? (open ? t('Creating your account…') : t('Checking with NADRA…')) : t('Create account')}
            </Button>
          </div>
        </form>
      )}

      <p className="mt-6 border-t border-slate-200 pt-4 text-center text-sm">
        {t('Already have an account?')}{' '}
        <Link to="/login" className="font-medium text-blue-800 underline">
          {t('Sign in')}
        </Link>
      </p>
    </AuthShell>
  );
}
