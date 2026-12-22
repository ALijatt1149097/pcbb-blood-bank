// Get back into an account: set a new password, or find out your login ID.
// Both start by proving who you are with your CNIC card details, which the
// server checks with the ID service again.
import { rich, t } from '../lib/i18n';
import { useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Alert, AuthShell, Button, ButtonLink, Field, PasswordField, PasswordRules, RecoveryCodeBox } from '../components/ui';
import { formatCnic, isCnic, passwordChecks, today } from '../lib/format';

type Problem = 'password' | 'login-id';

export function Recover() {
  const { user } = useAuth();
  const [problem, setProblem] = useState<Problem>('password');
  const [form, setForm] = useState({ cnic: '', dateOfBirth: '', cnicIssueDate: '', code: '', newPassword: '', confirm: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [loginId, setLoginId] = useState('');

  const set = (name: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value });
  const checks = passwordChecks(form.newPassword);

  if (user) return <Navigate to="/account" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!isCnic(form.cnic)) return setError(t('Enter all 13 digits of your CNIC'));
    if (!form.dateOfBirth || !form.cnicIssueDate) return setError(t('Enter your date of birth and the card date of issue'));
    const card = { cnic: form.cnic, dateOfBirth: form.dateOfBirth, cnicIssueDate: form.cnicIssueDate };

    if (problem === 'password') {
      if (form.code.trim().length < 8) return setError(t('Enter your recovery code'));
      if (checks.some((c) => !c.ok)) return setError(t('The new password does not meet the rules shown under it yet'));
      if (form.newPassword !== form.confirm) return setError(t('The two passwords are not the same'));
    } else if (!form.password) {
      return setError(t('Enter your password'));
    }

    setBusy(true);
    try {
      if (problem === 'password') {
        const result = await api<{ recoveryCode: string }>('/auth/recover/password', {
          method: 'POST',
          body: { ...card, code: form.code, newPassword: form.newPassword },
        });
        setNewCode(result.recoveryCode);
      } else {
        const result = await api<{ email: string }>('/auth/recover/login-id', { method: 'POST', body: { ...card, password: form.password } });
        setLoginId(result.email);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (newCode) {
    return (
      <AuthShell title={t('Password changed')} wide>
        <div className="space-y-4">
          <Alert kind="success">
            {t('Your new password is set. Every device that was signed in with the old password has been signed out.')}
          </Alert>
          <p className="text-sm text-slate-700">{t('The code you just used will not work again. Here is your new one.')}</p>
          <RecoveryCodeBox code={newCode} />
          <ButtonLink to="/login">{t('Go to sign in')}</ButtonLink>
        </div>
      </AuthShell>
    );
  }

  if (loginId) {
    return (
      <AuthShell title={t('Your login ID')} wide>
        <div className="space-y-4">
          <Alert kind="success">
            {rich('Your login ID is {email}', {
              email: (
                <strong data-testid="login-id" dir="ltr">
                  {loginId}
                </strong>
              ),
            })}
          </Alert>
          <p className="text-sm text-slate-700">
            {rich('Want a different one? Sign in, open {page} and choose “Change login ID”.', { page: <strong>{t('My account')}</strong> })}
          </p>
          <Link
            to="/login"
            state={{ email: loginId }}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {t('Go to sign in')}
          </Link>
        </div>
      </AuthShell>
    );
  }

  const choice = (value: Problem, title: string, text: string) => (
    <label
      className={`flex cursor-pointer gap-3 rounded-lg border p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue-700 ${problem === value ? 'border-brand-600 bg-brand-50' : 'border-slate-500 bg-white'}`}
    >
      <input type="radio" name="problem" checked={problem === value} onChange={() => { setProblem(value); setError(''); }} className="mt-1 h-4 w-4" />
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-sm text-slate-700">{text}</span>
      </span>
    </label>
  );

  return (
    <AuthShell title={t('Get back into your account')} wide>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-slate-800">{t('What do you need?')}</legend>
          {choice('password', t('I forgot my password'), t('Set a new one with your recovery code.'))}
          {choice('login-id', t('I forgot my login ID'), t('See the email you sign in with. You need your password.'))}
        </fieldset>

        {error && <Alert>{error}</Alert>}

        <h2 className="pt-2 text-base font-semibold">{t('Your CNIC card details')}</h2>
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
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="dateOfBirth" label={t('Date of birth')} type="date" max={today()} value={form.dateOfBirth} onChange={set('dateOfBirth')} />
          <Field id="cnicIssueDate" label={t('Card date of issue')} type="date" max={today()} value={form.cnicIssueDate} onChange={set('cnicIssueDate')} />
        </div>

        {problem === 'password' ? (
          <>
            <h2 className="pt-2 text-base font-semibold">{t('Your recovery code and new password')}</h2>
            <Field
              id="code"
              label={t('Recovery code')}
              hint={t('The code you saved when you created the account. Lost it? Bring your CNIC card to the blood bank and staff will give you a one-time code to type here.')}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={form.code}
              onChange={set('code')}
            />
            <div>
              <PasswordField id="newPassword" label={t('New password')} autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} />
              <PasswordRules checks={checks} />
            </div>
            <PasswordField id="confirm" label={t('New password again')} autoComplete="new-password" value={form.confirm} onChange={set('confirm')} />
          </>
        ) : (
          <>
            <h2 className="pt-2 text-base font-semibold">{t('Your password')}</h2>
            <PasswordField
              id="password"
              label={t('Password')}
              hint={t('Forgot this too? Choose “I forgot my password” above first.')}
              autoComplete="current-password"
              value={form.password}
              onChange={set('password')}
            />
          </>
        )}

        <Button type="submit" disabled={busy} className="w-full">
          {busy ? t('Checking…') : problem === 'password' ? t('Set new password') : t('Show my login ID')}
        </Button>
      </form>
      <p className="mt-6 border-t border-slate-200 pt-4 text-center text-sm">
        <Link to="/login" className="font-medium text-blue-800 underline">
          {t('Back to sign in')}
        </Link>
      </p>
    </AuthShell>
  );
}
