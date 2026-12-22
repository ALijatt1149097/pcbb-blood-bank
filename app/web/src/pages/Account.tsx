// "My account": your details, and the three things you can change yourself:
// password, login ID (email) and recovery code. Each change asks for the
// current password again.
import { t } from '../lib/i18n';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, errorMessage, ROLE_LABELS, type AccountInfo, type User } from '../api';
import { useAuth } from '../auth';
import { FirstPasswordCard, GoogleAccountCard } from '../components/GoogleAccount';
import { Alert, Button, Card, Field, PageTitle, PasswordField, PasswordRules, RecoveryCodeBox } from '../components/ui';
import { formatDate, passwordChecks } from '../lib/format';
import { useGoogleStatus } from '../lib/google';

/** One "change something" form: shows its own error or success message and a busy button. */
function ChangeForm({
  title,
  intro,
  button,
  done,
  onSubmit,
  children,
}: {
  title: string;
  intro?: string;
  button: string;
  done?: ReactNode;
  onSubmit: () => Promise<string | void>;
  children: ReactNode;
}) {
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      setMessage((await onSubmit()) ?? '');
    } catch (e) {
      setError(e instanceof ApiError ? errorMessage(e) : e instanceof Error ? e.message : t('Something went wrong'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={title}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {intro && <p className="text-sm text-slate-700">{intro}</p>}
        {error && <Alert>{error}</Alert>}
        {message && <Alert kind="success">{message}</Alert>}
        {done}
        {children}
        <Button type="submit" disabled={busy}>
          {busy ? t('Saving…') : button}
        </Button>
      </form>
    </Card>
  );
}

export function Account() {
  const { refresh } = useAuth();
  const google = useGoogleStatus();
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [loadError, setLoadError] = useState('');

  const [password, setPassword] = useState({ current: '', next: '', confirm: '' });
  const [email, setEmail] = useState({ current: '', next: '' });
  const [codePassword, setCodePassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [phone, setPhone] = useState('');

  const load = () =>
    api<AccountInfo>('/account')
      .then((data) => {
        setInfo(data);
        setPhone(data.donor?.phone ?? '');
      })
      .catch((e) => setLoadError(errorMessage(e)));
  useEffect(() => {
    load();
  }, []);

  if (loadError) return <Alert>{loadError}</Alert>;
  if (!info) return <p className="text-slate-600">{t('Loading…')}</p>;
  const { user } = info;
  const checks = passwordChecks(password.next);

  async function changePassword() {
    if (checks.some((c) => !c.ok)) throw new Error(t('The new password does not meet the rules shown under it yet'));
    if (password.next !== password.confirm) throw new Error(t('The two new passwords are not the same'));
    await api('/account/password', { method: 'POST', body: { currentPassword: password.current, newPassword: password.next } });
    setPassword({ current: '', next: '', confirm: '' });
    await load();
    return t('Password changed. Other devices that were signed in have been signed out.');
  }

  async function changeEmail() {
    const updated = await api<User>('/account/email', { method: 'POST', body: { currentPassword: email.current, newEmail: email.next } });
    setEmail({ current: '', next: '' });
    await Promise.all([load(), refresh()]);
    return t('Your login ID is now {email}. Use it the next time you sign in.', { email: updated.email });
  }

  async function newRecoveryCode() {
    const result = await api<{ recoveryCode: string }>('/account/recovery-code', { method: 'POST', body: { currentPassword: codePassword } });
    setCodePassword('');
    setRecoveryCode(result.recoveryCode);
    return t('Here is your new recovery code. The old one no longer works.');
  }

  async function changePhone() {
    await api('/account/phone', { method: 'POST', body: { phone } });
    await load();
    return t('Mobile number updated.');
  }

  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('My account')} />

      <Card title={t('Your details')}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-slate-600">{t('Name')}</dt>
          <dd className="font-medium">{user.fullName}</dd>
          <dt className="text-slate-600">{t('Login ID')}</dt>
          <dd className="font-medium">
            <bdi>{user.email}</bdi>
          </dd>
          <dt className="text-slate-600">{t('Role')}</dt>
          <dd className="font-medium">{t(ROLE_LABELS[user.role])}</dd>
          {user.cnic && (
            <>
              <dt className="text-slate-600">{t('CNIC')}</dt>
              <dd className="font-medium tabular-nums">
                <bdi>{user.cnic}</bdi> <span className="font-normal text-slate-600">{t('(middle digits hidden)')}</span>
              </dd>
              <dt className="text-slate-600">{t('Identity')}</dt>
              <dd className="font-medium">{user.nadraVerified ? t('✓ Verified with NADRA') : t('Not verified')}</dd>
            </>
          )}
          <dt className="text-slate-600">{t('Password last changed')}</dt>
          <dd className="font-medium">
            {!user.hasPassword ? t('No password. You sign in with Google') : user.passwordChangedAt ? formatDate(user.passwordChangedAt) : t('Never')}
          </dd>
        </dl>
        {user.cnic && (
          <p className="mt-3 text-sm text-slate-600">
            {t('Your name comes from NADRA and cannot be edited here. One CNIC can hold one account.')}
          </p>
        )}
      </Card>

      <GoogleAccountCard info={info} status={google} reload={load} />
      <FirstPasswordCard info={info} reload={load} />

      {/* The three changes below ask for the current password, so they are for accounts that have one. */}
      {user.hasPassword && (
      <ChangeForm title={t('Change password')} button={t('Change password')} onSubmit={changePassword}>
        <PasswordField id="current-password" label={t('Current password')} autoComplete="current-password" value={password.current} onChange={(e) => setPassword({ ...password, current: e.target.value })} />
        <div>
          <PasswordField id="new-password" label={t('New password')} autoComplete="new-password" value={password.next} onChange={(e) => setPassword({ ...password, next: e.target.value })} />
          <PasswordRules checks={checks} />
        </div>
        <PasswordField id="confirm-password" label={t('New password again')} autoComplete="new-password" value={password.confirm} onChange={(e) => setPassword({ ...password, confirm: e.target.value })} />
      </ChangeForm>
      )}

      {user.hasPassword && (
      <ChangeForm
        title={t('Change login ID')}
        intro={t('Your login ID is the email you sign in with. Changing it does not change anything else about your account.')}
        button={t('Change login ID')}
        onSubmit={changeEmail}
      >
        <Field id="new-email" label={t('New email')} type="email" autoComplete="email" value={email.next} onChange={(e) => setEmail({ ...email, next: e.target.value })} />
        <PasswordField id="email-password" label={t('Current password')} autoComplete="current-password" value={email.current} onChange={(e) => setEmail({ ...email, current: e.target.value })} />
      </ChangeForm>
      )}

      {user.cnic && user.hasPassword && (
        <ChangeForm
          title={t('Recovery code')}
          intro={
            user.hasRecoveryCode
              ? t('You need your recovery code to set a new password if you forget yours. Lost the code? Get a new one here. The old one stops working.')
              : t('This account has no recovery code yet. Get one now, so you can set a new password if you ever forget yours.')
          }
          button={t('Get a new recovery code')}
          done={recoveryCode ? <RecoveryCodeBox code={recoveryCode} account={user.email} /> : undefined}
          onSubmit={newRecoveryCode}
        >
          <PasswordField id="code-password" label={t('Current password')} autoComplete="current-password" value={codePassword} onChange={(e) => setCodePassword(e.target.value)} />
        </ChangeForm>
      )}

      {info.donor && (
        <ChangeForm title={t('Mobile number')} intro={t('The blood bank uses this number to reach you.')} button={t('Save mobile number')} onSubmit={changePhone}>
          <Field id="phone" label={t('Mobile number')} hint={t('For example 0300-1234567')} type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </ChangeForm>
      )}
    </div>
  );
}
