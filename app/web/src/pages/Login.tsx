import { t } from '../lib/i18n';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { errorMessage } from '../api';
import { useAuth } from '../auth';
import { GoogleNote, GoogleSignIn } from '../components/GoogleButton';
import { Alert, AuthShell, Button, Field, PasswordField } from '../components/ui';
import { useGoogleStatus } from '../lib/google';

export function Login() {
  const { user, signIn } = useAuth();
  // Other screens can send people here with a note and their login ID filled in.
  // Protected screens send people here with the address they were trying to open.
  const arrived = (useLocation().state ?? {}) as { email?: string; notice?: string; from?: string };
  const [email, setEmail] = useState(arrived.email ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const google = useGoogleStatus();

  // Only an address inside this app is accepted, never a link to another website.
  const next = arrived.from?.startsWith('/') && !arrived.from.startsWith('//') ? arrived.from : '/dashboard';
  if (user) return <Navigate to={next} replace />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      await signIn(email, password);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title={t('Sign in')} subtitle={t('Use your login ID and password')}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {arrived.notice && !error && <Alert kind="success">{t(arrived.notice)}</Alert>}
        {error ? <Alert>{error}</Alert> : <GoogleNote />}
        <Field
          id="email"
          label={t('Login ID (your email)')}
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <PasswordField
          id="password"
          label={t('Password')}
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? t('Signing in…') : t('Sign in')}
        </Button>
      </form>
      <GoogleSignIn status={google} next={next} />
      <div className="mt-6 space-y-2 border-t border-slate-200 pt-4 text-center text-sm">
        <p>
          <Link to="/recover" className="font-medium text-blue-800 underline">
            {t('Forgot password or login ID?')}
          </Link>
        </p>
        <p>
          {t('Staff with a one-time code?')}{' '}
          <Link to="/set-password" className="font-medium text-blue-800 underline">
            {t('Set your password with a code')}
          </Link>
        </p>
        <p>
          {t('New here?')}{' '}
          <Link to="/register" className="font-medium text-blue-800 underline">
            {t('Create an account')}
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
