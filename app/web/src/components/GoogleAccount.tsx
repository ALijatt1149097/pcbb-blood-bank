// The Google parts of "My account":
//   - connect a Google account to this account, or disconnect it again, and
//   - add a password to an account that was created with Google and has none.
import { useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage, type AccountInfo } from '../api';
import { formatDate, passwordChecks } from '../lib/format';
import { insideAndroidApp, type GoogleStatus } from '../lib/google';
import { GoogleLogo, GoogleNote } from './GoogleButton';
import { Alert, Button, Card, PasswordField, PasswordRules, RecoveryCodeBox } from './ui';

/** Runs one "change something" action: keeps its error, its success message and a busy button. */
function useAction(action: () => Promise<string | void>) {
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      setMessage((await action()) ?? '');
    } catch (e) {
      setError(e instanceof Error ? e.message || errorMessage(e) : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }
  return { error, message, busy, submit };
}

function Messages({ error, message, children }: { error: string; message: string; children?: ReactNode }) {
  return (
    <>
      {error && <Alert>{error}</Alert>}
      {message && <Alert kind="success">{message}</Alert>}
      {children}
    </>
  );
}

/**
 * "Sign in with Google" on My account. Connecting and disconnecting both ask
 * for the current password: they change how the account can be entered.
 */
export function GoogleAccountCard({ info, status, reload }: { info: AccountInfo; status: GoogleStatus | null; reload: () => Promise<unknown> }) {
  const { google, hasPassword } = info.user;
  const [password, setPassword] = useState('');

  const connect = useAction(async () => {
    const { url } = await api<{ url: string }>('/auth/google/link', { method: 'POST', body: { currentPassword: password } });
    // Off to Google's own page. It sends the browser back to My account.
    window.location.assign(url);
  });
  const disconnect = useAction(async () => {
    await api('/auth/google/unlink', { method: 'POST', body: { currentPassword: password } });
    setPassword('');
    await reload();
    return 'Google is disconnected. Sign in with your login ID and password from now on.';
  });

  // Nothing to show on a site without Google sign-in, unless an account is still connected from before.
  if (!google && !status?.enabled) return null;

  return (
    <Card title="Sign in with Google">
      <div className="space-y-4">
        <GoogleNote />
        {google ? (
          <>
            <p className="flex items-start gap-3 text-sm">
              <GoogleLogo className="mt-0.5 h-5 w-5 shrink-0" />
              <span className="min-w-0 break-words">
                Connected to <strong>{google.email ?? 'a Google account'}</strong>
                {google.connectedAt ? ` since ${formatDate(google.connectedAt)}` : ''}. You can sign in with Google
                {hasPassword ? ' or with your password.' : '.'}
              </span>
            </p>
            {hasPassword ? (
              <form onSubmit={disconnect.submit} className="space-y-4" noValidate>
                <Messages error={disconnect.error} message={disconnect.message} />
                <PasswordField id="google-password" label="Current password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <Button type="submit" variant="secondary" disabled={disconnect.busy}>
                  {disconnect.busy ? 'Disconnecting…' : 'Disconnect Google'}
                </Button>
              </form>
            ) : (
              <p className="text-sm text-slate-700">
                Google is the only way into this account, so it cannot be disconnected. Add a password below first if you want to.
              </p>
            )}
          </>
        ) : (
          <>
            <Messages error={disconnect.error} message={disconnect.message} />
            <p className="text-sm text-slate-700">
              Connect a Google account and you can sign in with one click. Your password keeps working. PCBB receives only the email address
              of the Google account.
            </p>
            {insideAndroidApp() ? (
              <p className="text-sm text-slate-700">To connect Google, open PCBB in your phone's browser and come back to this page.</p>
            ) : (
              <form onSubmit={connect.submit} className="space-y-4" noValidate>
                <Messages error={connect.error} message={connect.message} />
                <PasswordField id="google-password" label="Current password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <Button type="submit" variant="secondary" disabled={connect.busy}>
                  <GoogleLogo />
                  {connect.busy ? 'Opening Google…' : 'Connect a Google account'}
                </Button>
              </form>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

/**
 * For an account created with Google: add a password, so there is a second
 * way in. There is no current password to ask for, so the recovery code from
 * registration is asked instead. It works once; a new one is shown.
 */
export function FirstPasswordCard({ info, reload }: { info: AccountInfo; reload: () => Promise<unknown> }) {
  const [form, setForm] = useState({ code: '', next: '', confirm: '' });
  const [newCode, setNewCode] = useState('');
  const checks = passwordChecks(form.next);

  const add = useAction(async () => {
    if (form.code.trim().length < 8) throw new Error('Enter your recovery code');
    if (checks.some((c) => !c.ok)) throw new Error('The password does not meet the rules shown under it yet');
    if (form.next !== form.confirm) throw new Error('The two passwords are not the same');
    const result = await api<{ recoveryCode: string }>('/account/password/first', {
      method: 'POST',
      body: { recoveryCode: form.code, newPassword: form.next },
    });
    setForm({ code: '', next: '', confirm: '' });
    setNewCode(result.recoveryCode);
    await reload();
    return 'Password added. You can now sign in with Google or with your login ID and password. Your old recovery code is used up: here is your new one.';
  });

  // Once the password exists this card would disappear with its message. Keep it while the new code is on screen.
  if (info.user.hasPassword && !newCode) return null;

  return (
    <Card title={newCode ? 'Password added' : 'Add a password (optional)'}>
      <form onSubmit={add.submit} className="space-y-4" noValidate>
        <Messages error={add.error} message={add.message}>
          {newCode && <RecoveryCodeBox code={newCode} account={info.user.email} />}
        </Messages>
        {!newCode && (
          <>
            <p className="text-sm text-slate-700">
              You sign in with Google, so this account has no password. You can add one as a second way in. It needs the recovery code you
              saved when you created the account. With a password you can also change your login ID and get a new recovery code here.
            </p>
            <div>
              <label htmlFor="first-code" className="block text-sm font-medium text-slate-800">
                Recovery code
              </label>
              <input
                id="first-code"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="mt-1 block min-h-11 w-full rounded-lg border border-slate-500 bg-white px-3 font-mono text-base"
              />
            </div>
            <div>
              <PasswordField id="first-password" label="New password" autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
              <PasswordRules checks={checks} />
            </div>
            <PasswordField id="first-confirm" label="New password again" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
            <Button type="submit" disabled={add.busy}>
              {add.busy ? 'Saving…' : 'Add password'}
            </Button>
          </>
        )}
      </form>
    </Card>
  );
}
