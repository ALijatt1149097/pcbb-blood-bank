// Admin > Accounts > Add a staff account. The admin gives a name, a login
// email and a role. PCBB answers with a one-time code, and the new member of
// staff chooses their own password with it. The admin never knows it.
import { rich, t } from '../../lib/i18n';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, ROLE_LABELS, type Role } from '../../api';
import { AdminNav, ConfirmPassword, OneTimeCode, useAdminChange } from '../../components/admin';
import { Button, ButtonLink, Card, Field, PageTitle, Select } from '../../components/ui';
import { ROLE_HINTS, STAFF_ROLES, type AdminHospital, type IssuedCode } from '../../lib/admin';
import { useLoad } from '../../lib/hooks';

const EMPTY = { fullName: '', email: '', role: '' as Role | '', hospitalId: '' };

export function AdminAccountNewPage() {
  const hospitals = useLoad<{ items: AdminHospital[] }>('/admin/hospitals');
  const [form, setForm] = useState(EMPTY);
  const [problems, setProblems] = useState<Partial<Record<keyof typeof EMPTY, string>>>({});
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  const change = useAdminChange();
  const set = (name: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value });

  /** The same checks the server makes, so a mistake shows next to the box it is in. */
  function check() {
    const found: typeof problems = {};
    if (form.fullName.trim().length < 2) found.fullName = t('Enter the full name');
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) found.email = t('Enter a valid email address, for example name@example.com');
    if (!form.role) found.role = t('Choose a role');
    if (form.role === 'HOSPITAL_STAFF' && !form.hospitalId) found.hospitalId = t('Choose the hospital this person works at');
    return found;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    change.clearError();
    const found = check();
    setProblems(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    const body = {
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      role: form.role,
      hospitalId: form.role === 'HOSPITAL_STAFF' ? form.hospitalId : null,
    };
    change.start(
      t('create a super admin account'),
      (adminPassword) => api<IssuedCode>('/admin/users', { method: 'POST', body: { ...body, adminPassword } }),
      setIssued,
    );
  }

  if (issued) {
    return (
      <>
        <PageTitle title={t('Account created')} />
        <AdminNav />
        <div className="max-w-2xl space-y-4">
          <p className="text-slate-700" role="status">
            {rich(issued.user.hospital ? '{name} now has a {role} account at {hospital}.' : '{name} now has a {role} account.', {
              name: <strong><bdi>{issued.user.fullName}</bdi></strong>,
              role: t(ROLE_LABELS[issued.user.role]).toLowerCase(),
              hospital: <bdi>{issued.user.hospital?.name}</bdi>,
            })}{' '}
            {t('It has no password yet. They choose one with this code.')}
          </p>
          <OneTimeCode code={issued.code} expiresAt={issued.expiresAt} validHours={issued.validHours} fullName={issued.user.fullName} email={issued.user.email} />
          <div className="flex flex-wrap gap-2">
            <ButtonLink to={`/admin/accounts/${issued.user.id}`} variant="secondary">
              {t('Open the account')}
            </ButtonLink>
            <Button
              variant="secondary"
              onClick={() => {
                setIssued(null);
                setForm(EMPTY);
              }}
            >
              {t('Add another account')}
            </Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/admin/accounts" className="font-medium text-blue-800 underline">
          <span className="rtl:hidden">← </span><span className="ltr:hidden">→ </span>{t('Accounts')}
        </Link>
      </p>
      <PageTitle title={t('Add a staff account')} />
      <AdminNav />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          {/* Outside the form below: it is a small form of its own. */}
          <div className="mb-5 empty:hidden">
            <ConfirmPassword change={change} />
          </div>
          <form onSubmit={submit} className="space-y-5" noValidate>
            <Field id="fullName" label={t('Full name')} autoComplete="off" maxLength={80} value={form.fullName} onChange={set('fullName')} error={problems.fullName} />
            <Field
              id="email"
              label={t('Login ID (their email)')}
              hint={t('They sign in with this. PCBB does not send email, so it only has to be theirs and not used by another account.')}
              type="email"
              autoComplete="off"
              value={form.email}
              onChange={set('email')}
              error={problems.email}
            />
            <Select
              id="role"
              label={t('Role')}
              hint={form.role ? t(ROLE_HINTS[form.role]) : t('The role decides which screens the person gets and what they may change.')}
              value={form.role}
              onChange={set('role')}
              error={problems.role}
            >
              <option value="">{t('Choose…')}</option>
              {STAFF_ROLES.map((role) => (
                <option key={role} value={role}>
                  {t(ROLE_LABELS[role])}
                </option>
              ))}
            </Select>
            {form.role === 'HOSPITAL_STAFF' && (
              <Select
                id="hospitalId"
                label={t('Hospital')}
                hint={t('A hospital account sees the requests of this hospital only.')}
                value={form.hospitalId}
                onChange={set('hospitalId')}
                error={problems.hospitalId ?? (hospitals.error || undefined)}
              >
                <option value="">{t('Choose…')}</option>
                {hospitals.data?.items.map((hospital) => (
                  <option key={hospital.id} value={hospital.id}>
                    {hospital.name}, {hospital.city}
                  </option>
                ))}
              </Select>
            )}
            {form.role === 'SUPER_ADMIN' && (
              <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                {t('A super admin can do everything you can, including this. You will be asked for your own password before the account is made.')}
              </p>
            )}
            <Button type="submit" disabled={change.busy}>
              {change.busy ? t('Creating…') : t('Create account')}
            </Button>
          </form>
        </Card>
        <Card title={t('What happens next')}>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
            <li>{t('PCBB creates the account without a password and shows you a one-time code.')}</li>
            <li>{t('You pass the code to the person, in person or by phone.')}</li>
            <li>{t('They choose their own password with it. You never see that password.')}</li>
          </ol>
          <p className="mt-3 text-sm text-slate-600">
            {t('Donors are not added here. A donor creates their own account with their CNIC, which PCBB checks with the ID service.')}
          </p>
        </Card>
      </div>
    </>
  );
}
