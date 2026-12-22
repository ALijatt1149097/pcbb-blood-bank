// Admin > Accounts: everyone who can sign in to PCBB. Staff are shown first,
// because those are the accounts an admin creates and looks after.
import { msg, t } from '../../lib/i18n';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROLE_LABELS, type Page, type Role } from '../../api';
import { AccountChip, AdminNav, useShown } from '../../components/admin';
import { FilterLinks, Pager } from '../../components/supply';
import { Alert, Button, ButtonLink, Field, PageTitle, Select } from '../../components/ui';
import { STAFF_ROLES, type AccountStatus, type AdminUser } from '../../lib/admin';
import { formatDateTime } from '../../lib/format';
import { useLoad } from '../../lib/hooks';

const ROLE_CHOICES = ['STAFF', ...STAFF_ROLES, 'PARTNER_SHOP', 'DONOR', 'ALL'] as const;
type RoleChoice = (typeof ROLE_CHOICES)[number];
const ROLE_CHOICE_LABELS: Record<RoleChoice, string> = {
  STAFF: msg('All staff'),
  ...(ROLE_LABELS as Record<Role, string>),
  ALL: msg('Everyone'),
};
const STATUSES = ['ANY', 'ACTIVE', 'WAITING', 'OFF'] as const;
type StatusChoice = (typeof STATUSES)[number];
const STATUS_LABELS: Record<StatusChoice, string> = { ANY: msg('Any state'), ACTIVE: msg('Active'), WAITING: msg('No password yet'), OFF: msg('Turned off') };

export function AdminAccountsPage() {
  const [params, setParams] = useSearchParams();
  const role = (ROLE_CHOICES as readonly string[]).includes(params.get('role') ?? '') ? (params.get('role') as RoleChoice) : 'STAFF';
  const status = (STATUSES as readonly string[]).includes(params.get('status') ?? '') ? (params.get('status') as StatusChoice) : 'ANY';
  const search = params.get('search') ?? '';
  const page = Number(params.get('page') ?? 1);
  const [draft, setDraft] = useState(search);
  const [shownRole, setShownRole] = useShown(role);

  const query = new URLSearchParams({ role, page: String(page) });
  if (status !== 'ANY') query.set('status', status as AccountStatus);
  if (search) query.set('search', search);
  const list = useLoad<Page<AdminUser>>(`/admin/users?${query}`);

  /** Changes one or more filters and goes back to the first page. */
  function update(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next);
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    update({ search: draft.trim() });
  }

  return (
    <>
      <PageTitle title={t('Accounts')}>
        <ButtonLink to="/admin/accounts/new">{t('Add a staff account')}</ButtonLink>
      </PageTitle>
      <AdminNav />

      <form onSubmit={submitSearch} className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end" role="search">
        <Field id="search" label={t('Name or email')} type="search" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <Select
          id="role"
          label={t('Role')}
          value={shownRole}
          onChange={(e) => {
            setShownRole(e.target.value as RoleChoice);
            update({ role: e.target.value === 'STAFF' ? '' : e.target.value });
          }}
        >
          {ROLE_CHOICES.map((choice) => (
            <option key={choice} value={choice}>
              {t(ROLE_CHOICE_LABELS[choice])}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="secondary">
          {t('Search')}
        </Button>
      </form>

      <div className="mt-4">
        <FilterLinks
          label={t('Which accounts to show')}
          options={STATUSES.map((value) => ({ value, label: t(STATUS_LABELS[value]) }))}
          current={status}
          onChange={(value) => update({ status: value === 'ANY' ? '' : value })}
        />
      </div>

      <div className="mt-4">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total === 1 ? t('1 account.') : t('{n} accounts.', { n: list.data.total })}
            </p>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th scope="col" className="px-4 py-3">{t('Name and login ID')}</th>
                    <th scope="col" className="px-4 py-3">{t('Role')}</th>
                    <th scope="col" className="px-4 py-3">{t('State')}</th>
                    <th scope="col" className="px-4 py-3">{t('Last sign-in')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((account) => (
                    <tr key={account.id} className="border-t border-slate-200 align-top">
                      <td className="px-4 py-3">
                        <Link to={`/admin/accounts/${account.id}`} className="font-medium text-blue-800 underline">
                          <bdi>{account.fullName}</bdi>
                        </Link>
                        {account.isYou && <span className="ms-2 rounded bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-800">{t('You')}</span>}
                        <bdi dir="ltr" className="block break-all text-xs text-slate-600 rtl:text-end">{account.email}</bdi>
                      </td>
                      <td className="px-4 py-3">
                        {t(ROLE_LABELS[account.role])}
                        {account.hospital && <span className="block text-xs text-slate-600"><bdi>{account.hospital.name}</bdi></span>}
                      </td>
                      <td className="px-4 py-3">
                        <AccountChip status={account.status} />
                        {account.status === 'WAITING' && (
                          <span className="mt-1 block text-xs text-slate-600">{account.codePending ? t('Code issued, not used yet') : t('Code ran out. Reset to issue a new one')}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums">{account.lastLoginAt ? formatDateTime(account.lastLoginAt) : t('Never')}</td>
                    </tr>
                  ))}
                  {list.data.items.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-600">
                        {t('No account matches.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <Pager page={page} total={list.data.total} pageSize={list.data.pageSize} onChange={(next) => update({ page: String(next) })} />
          </>
        )}
      </div>
    </>
  );
}
