// Admin > Accounts > one account: who it is, what it may do, and the four
// things an admin can do to it: change it, reset its password, sign it out
// everywhere, and turn it off or on.
import { rich, t } from '../../lib/i18n';
import { ltr } from '../../lib/compatibility';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ROLE_LABELS, type Role } from '../../api';
import { AccountChip, ActivityTable, AdminNav, ConfirmPassword, OneTimeCode, useAdminChange } from '../../components/admin';
import { Facts } from '../../components/supply';
import { Alert, Button, Card, Field, PageTitle, Select } from '../../components/ui';
import { ROLE_HINTS, STAFF_ROLES, type AdminHospital, type AdminUser, type AuditLine, type IssuedCode } from '../../lib/admin';
import { formatDateTime } from '../../lib/format';
import { useLoad } from '../../lib/hooks';

interface AccountAnswer {
  user: AdminUser;
  activity: AuditLine[];
}

export function AdminAccountPage() {
  const { id } = useParams();
  const account = useLoad<AccountAnswer>(`/admin/users/${id}`);
  const hospitals = useLoad<{ items: AdminHospital[] }>('/admin/hospitals');
  const change = useAdminChange();

  const [form, setForm] = useState({ fullName: '', role: 'BANK_STAFF' as Role, hospitalId: '' });
  const [reason, setReason] = useState('');
  const [turningOff, setTurningOff] = useState(false);
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  const [message, setMessage] = useState('');

  const user = account.data?.user;
  // Fill the form when the account arrives, and again after it was changed.
  useEffect(() => {
    if (user) setForm({ fullName: user.fullName, role: user.role, hospitalId: user.hospital?.id ?? '' });
  }, [user]);

  if (account.error) {
    return (
      <>
        <PageTitle title={t('Account')} />
        <AdminNav />
        <Alert>{account.error}</Alert>
      </>
    );
  }
  if (!user) return <p className="text-slate-600">{t('Loading the account…')}</p>;

  const isDonor = user.role === 'DONOR';
  const path = `/admin/users/${user.id}`;
  const superAdmin = user.role === 'SUPER_ADMIN';

  /** Shows the account as the server now has it, with a line saying what was done. */
  function done(text: string) {
    return (answer: { user: AdminUser } | void) => {
      setMessage(text);
      setTurningOff(false);
      setReason('');
      if (answer) account.put({ user: answer.user, activity: account.data?.activity ?? [] });
      account.reload();
    };
  }

  function start(what: string, run: (adminPassword?: string) => Promise<{ user: AdminUser } | void>, text: string) {
    setMessage('');
    setIssued(null);
    return change.start(what, run, done(text));
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const body = { fullName: form.fullName.trim(), role: form.role, hospitalId: form.role === 'HOSPITAL_STAFF' ? form.hospitalId || null : null };
    const toOrFrom = form.role === 'SUPER_ADMIN' ? t('make this account a super admin') : t('take super admin power away from this account');
    start(toOrFrom, (adminPassword) => api<{ user: AdminUser }>(path, { method: 'PATCH', body: { ...body, adminPassword } }), t('The changes are saved.'));
  }

  function resetPassword() {
    setMessage('');
    setIssued(null);
    change.start(
      superAdmin ? t('reset the password of a super admin account') : t('reset the password of this account'),
      (adminPassword) => api<IssuedCode>(`${path}/reset-password`, { method: 'POST', body: { adminPassword } }),
      (answer) => {
        setIssued(answer);
        account.put({ user: answer.user, activity: account.data?.activity ?? [] });
        account.reload();
      },
    );
  }

  const changed = form.fullName.trim() !== user.fullName || form.role !== user.role || (form.role === 'HOSPITAL_STAFF' && form.hospitalId !== (user.hospital?.id ?? ''));

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/admin/accounts" className="font-medium text-blue-800 underline">
          <span className="rtl:hidden">← </span><span className="ltr:hidden">→ </span>{t('Accounts')}
        </Link>
      </p>
      {/* The tab shows no name, so names do not pile up in the history of a shared computer. */}
      <PageTitle title={ltr(user.fullName)} tabTitle={t('Account')}>
        <AccountChip status={user.status} />
      </PageTitle>
      <AdminNav />

      <div className="space-y-6">
        {message && <Alert kind="success">{message}</Alert>}
        <ConfirmPassword change={change} />
        {issued && (
          <OneTimeCode code={issued.code} expiresAt={issued.expiresAt} validHours={issued.validHours} fullName={user.fullName} email={user.email} />
        )}
        {user.isYou && (
          <Alert kind="info">
            {rich('This is your own account. You can correct your name here. Your password, login ID and recovery are under {link}. Your own role and access can only be changed by another super admin.', {
              link: (
                <Link to="/account" className="font-semibold underline">
                  {t('My account')}
                </Link>
              ),
            })}
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title={t('About this account')}>
            <Facts
              rows={[
                [t('Login ID'), <bdi dir="ltr" className="break-all">{user.email}</bdi>],
                [t('Role'), t(ROLE_LABELS[user.role])],
                ...(user.hospital ? ([[t('Hospital'), ltr(user.hospital.name)]] as [string, string][]) : []),
                [t('Created'), formatDateTime(user.createdAt)],
                [t('Last sign-in'), user.lastLoginAt ? formatDateTime(user.lastLoginAt) : t('Never')],
                [t('Password last chosen'), user.passwordChangedAt ? formatDateTime(user.passwordChangedAt) : user.status === 'WAITING' ? t('Not yet') : t('Not since the account was set up')],
                ...(isDonor ? ([[t('Identity'), user.identityVerified ? t('Verified with the ID service') : t('Not verified')]] as [string, string][]) : []),
              ]}
            />
            {user.status === 'OFF' && (
              <p className="mt-4 rounded-lg bg-slate-100 px-4 py-3 text-sm text-slate-800">
                {t('Turned off on {when}.', { when: formatDateTime(user.disabledAt) })}{' '}
                {user.disabledReason ? <>{t('Reason given:')} <bdi>{user.disabledReason}</bdi></> : t('No reason was given.')}
              </p>
            )}
            {user.status === 'WAITING' && (
              <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-950">
                {user.codePending
                  ? t('A one-time code is out and can be used until {when}. Nobody can sign in to this account until its owner has chosen a password with it.', { when: formatDateTime(user.codeExpiresAt) })
                  : t('This account has no password and no valid code. Reset the password to issue a new code.')}
              </p>
            )}
            {user.donorId && (
              <p className="mt-4 text-sm">
                <Link to={`/donors/${user.donorId}`} className="font-medium text-blue-800 underline">
                  {t('Open this person\'s donor record')}
                </Link>
              </p>
            )}
          </Card>

          {user.role === 'PARTNER_SHOP' ? (
            <Card title={t('Name and role')}>
              <p className="text-sm text-slate-700">
                {t('This is a partner shop account. It belongs to its shop and can only use that shop\'s gift till, so its name and role cannot be changed here. If the shop should no longer have access, turn the account off.')}
              </p>
            </Card>
          ) : isDonor ? (
            <Card title={t('Name and role')}>
              <p className="text-sm text-slate-700">
                {t('This is a donor account. Its name comes from the ID service and it belongs to one verified CNIC, so its name and role cannot be changed here. If the owner is locked out, the blood bank counter issues a reset code from their donor record.')}
              </p>
            </Card>
          ) : (
            <Card title={t('Name and role')}>
              <form onSubmit={save} className="space-y-4" noValidate>
                <Field id="fullName" label={t('Full name')} autoComplete="off" maxLength={80} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
                <Select
                  id="role"
                  label={t('Role')}
                  hint={user.isYou ? t('You cannot change your own role.') : t(ROLE_HINTS[form.role])}
                  disabled={user.isYou}
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
                >
                  {STAFF_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {t(ROLE_LABELS[role])}
                    </option>
                  ))}
                </Select>
                {form.role === 'HOSPITAL_STAFF' && (
                  <Select id="hospitalId" label={t('Hospital')} value={form.hospitalId} onChange={(e) => setForm({ ...form, hospitalId: e.target.value })}>
                    <option value="">{t('Choose…')}</option>
                    {hospitals.data?.items.map((hospital) => (
                      <option key={hospital.id} value={hospital.id}>
                        {hospital.name}, {hospital.city}
                      </option>
                    ))}
                  </Select>
                )}
                <p className="text-sm text-slate-600">{t('A new role counts from the person\'s very next click. They do not need to sign in again.')}</p>
                <Button type="submit" disabled={change.busy || !changed}>
                  {t('Save changes')}
                </Button>
              </form>
            </Card>
          )}
        </div>

        {!user.isYou && (
          <Card title={t('Access')}>
            <ul className="divide-y divide-slate-200">
              {!isDonor && (
                <li className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0">
                  <div className="max-w-xl">
                    <h3 className="font-semibold">{t('Reset the password')}</h3>
                    <p className="text-sm text-slate-700">
                      {t('For a forgotten password, or an account that may be in the wrong hands. The current password stops working at once, every device is signed out, and you get a one-time code to pass on.')}
                    </p>
                  </div>
                  <Button variant="secondary" disabled={change.busy} onClick={resetPassword}>
                    {user.status === 'WAITING' ? t('Issue a new code') : t('Reset password')}
                  </Button>
                </li>
              )}
              <li className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0">
                <div className="max-w-xl">
                  <h3 className="font-semibold">{t('Sign out everywhere')}</h3>
                  <p className="text-sm text-slate-700">
                    {t('For a lost phone or a computer left signed in. Ends every session of this account. The password stays the same.')}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  disabled={change.busy || user.status !== 'ACTIVE'}
                  onClick={() => start(t('sign this account out'), () => api<void>(`${path}/sign-out`, { method: 'POST' }), t('{name} is signed out on every device.', { name: ltr(user.fullName) }))}
                >
                  {t('Sign out everywhere')}
                </Button>
              </li>
              <li className="py-4 last:pb-0">
                {user.status === 'OFF' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="max-w-xl">
                      <h3 className="font-semibold">{t('Turn the account back on')}</h3>
                      <p className="text-sm text-slate-700">{t('The person can sign in again with the password they had.')}</p>
                    </div>
                    <Button
                      disabled={change.busy}
                      onClick={() =>
                        start(superAdmin ? t('turn a super admin account back on') : t('turn this account back on'), (adminPassword) => api<{ user: AdminUser }>(`${path}/enable`, { method: 'POST', body: { adminPassword } }), t('{name} can sign in again.', { name: ltr(user.fullName) }))
                      }
                    >
                      {t('Turn account on')}
                    </Button>
                  </div>
                ) : turningOff ? (
                  <form
                    className="space-y-3"
                    noValidate
                    onSubmit={(event) => {
                      event.preventDefault();
                      start(
                        superAdmin ? t('turn off a super admin account') : t('turn off this account'),
                        (adminPassword) => api<{ user: AdminUser }>(`${path}/disable`, { method: 'POST', body: { reason: reason.trim(), adminPassword } }),
                        t('{name} can no longer sign in, and was signed out everywhere.', { name: ltr(user.fullName) }),
                      );
                    }}
                  >
                    <h3 className="font-semibold">{t('Turn this account off?')}</h3>
                    <p className="text-sm text-slate-700">
                      {t('{name} is signed out at once and cannot sign in until the account is turned on again. Nothing they recorded is deleted.', { name: ltr(user.fullName) })}
                    </p>
                    <Field
                      id="reason"
                      label={t('Reason (optional)')}
                      hint={t('Kept with the account and in the activity log, for example: Left the blood bank.')}
                      maxLength={200}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" disabled={change.busy}>
                        {t('Turn account off')}
                      </Button>
                      <Button type="button" variant="secondary" onClick={() => setTurningOff(false)}>
                        {t('Keep it on')}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="max-w-xl">
                      <h3 className="font-semibold">{t('Turn the account off')}</h3>
                      <p className="text-sm text-slate-700">
                        {t('For someone who has left, or an account that should not be used for now. It can be turned on again. Accounts are never deleted, so the activity log stays complete.')}
                      </p>
                    </div>
                    <Button variant="secondary" disabled={change.busy} onClick={() => setTurningOff(true)}>
                      {t('Turn account off…')}
                    </Button>
                  </div>
                )}
              </li>
            </ul>
          </Card>
        )}

        <section aria-labelledby="activity-title">
          <h2 id="activity-title" className="mb-3 text-lg font-semibold">
            {t('What this account did lately')}
          </h2>
          <ActivityTable lines={account.data?.activity ?? []} who={false} empty={t('Nothing yet.')} />
          <p className="mt-2 text-sm">
            <Link to={`/activity?userId=${user.id}`} className="font-medium text-blue-800 underline">
              {t('Everything by this account in the activity log')}
            </Link>
          </p>
        </section>
      </div>
    </>
  );
}
