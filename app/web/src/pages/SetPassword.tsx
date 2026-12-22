// "Set your password with a code": for staff. An administrator creates a
// staff account, or resets its password, and hands over a one-time code. The
// member of staff uses it here, once, to choose a password that only they know.
import { msg, t } from '../lib/i18n';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Alert, AuthShell, Button, Field, PasswordField, PasswordRules } from '../components/ui';
import { passwordChecks } from '../lib/format';

export function SetPassword() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', code: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (name: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value });
  const checks = passwordChecks(form.password);

  if (user) return <Navigate to="/dashboard" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const email = form.email.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError(t('Enter your login ID: the email your administrator used for the account'));
    if (form.code.replace(/[^A-Za-z0-9]/g, '').length < 8) return setError(t('Enter the code your administrator gave you'));
    if (checks.some((c) => !c.ok)) return setError(t('The password does not meet the rules shown under it yet'));
    if (form.password !== form.confirm) return setError(t('The two passwords are not the same'));

    setBusy(true);
    try {
      await api('/auth/set-password', { method: 'POST', body: { email, code: form.code.trim(), newPassword: form.password } });
      navigate('/login', { state: { email, notice: msg('Your password is set. Sign in with it now.') } });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title={t('Set your password')} subtitle={t('For staff who were given a one-time code')} wide>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field id="email" label={t('Login ID (your email)')} type="email" autoComplete="username" value={form.email} onChange={set('email')} />
        <Field
          id="code"
          label={t('One-time code')}
          hint={t('From your administrator, like ABCD-EFGH-JKMN. It works once and runs out a day after it was issued.')}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          value={form.code}
          onChange={set('code')}
        />
        <div>
          <PasswordField id="password" label={t('New password')} autoComplete="new-password" value={form.password} onChange={set('password')} />
          <PasswordRules checks={checks} />
          <p className="mt-1 text-sm text-slate-600">{t('Do not use your name or email in it. Your administrator never sees it.')}</p>
        </div>
        <PasswordField id="confirm" label={t('New password again')} autoComplete="new-password" value={form.confirm} onChange={set('confirm')} />
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? t('Saving…') : t('Set password')}
        </Button>
      </form>
      <div className="mt-6 space-y-2 border-t border-slate-200 pt-4 text-center text-sm">
        <p>
          {t('No code, or it ran out? Ask an administrator to issue a new one.')}
        </p>
        <p>
          {t('Have a donor account made with your CNIC?')}{' '}
          <Link to="/recover" className="font-medium text-blue-800 underline">
            {t('Recover it with your card details')}
          </Link>
        </p>
        <p>
          <Link to="/login" className="font-medium text-blue-800 underline">
            {t('Back to sign in')}
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
