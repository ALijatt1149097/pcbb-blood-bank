// The activity log: every sign-in, every record opened, every change, with
// who did it, when, and from which internet address. The auditor and the
// super admin can read it. Nobody can change it.
import { msg, t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Page } from '../api';
import { isSuperAdmin, useAuth } from '../auth';
import { ActivityTable, AdminNav, useShown } from '../components/admin';
import { FilterLinks, Pager } from '../components/supply';
import { Alert, Button, Field, PageTitle } from '../components/ui';
import type { AuditLine } from '../lib/admin';
import { today } from '../lib/format';
import { useLoad } from '../lib/hooks';

const GROUPS = ['ALL', 'SIGN_IN', 'ACCOUNTS', 'DONORS', 'STOCK', 'REQUESTS', 'ADMIN'] as const;
type Group = (typeof GROUPS)[number];
const GROUP_LABELS: Record<Group, string> = {
  ALL: msg('Everything'),
  SIGN_IN: msg('Sign-ins'),
  ACCOUNTS: msg('Accounts and passwords'),
  DONORS: msg('Donor records'),
  STOCK: msg('Blood stock'),
  REQUESTS: msg('Hospital requests'),
  ADMIN: msg('Admin changes'),
};
const isDay = (value: string | null): value is string => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '');

export function Activity() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const group = (GROUPS as readonly string[]).includes(params.get('group') ?? '') ? (params.get('group') as Group) : 'ALL';
  const problems = params.get('problems') === '1';
  const q = params.get('q') ?? '';
  const userId = params.get('userId') ?? '';
  const from = isDay(params.get('from')) ? params.get('from')! : '';
  const to = isDay(params.get('to')) ? params.get('to')! : '';
  const page = Number(params.get('page') ?? 1);
  const [draft, setDraft] = useState({ q, from, to });
  const [ticked, setTicked] = useShown(problems);

  const query = new URLSearchParams({ page: String(page) });
  if (group !== 'ALL') query.set('group', group);
  if (problems) query.set('problems', '1');
  if (q) query.set('q', q);
  if (userId) query.set('userId', userId);
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  const list = useLoad<Page<AuditLine>>(`/audit?${query}`);

  if (!user) return null;
  const admin = isSuperAdmin(user.role);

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

  function submit(event: FormEvent) {
    event.preventDefault();
    update({ q: draft.q.trim(), from: draft.from, to: draft.to });
  }

  function clear() {
    setDraft({ q: '', from: '', to: '' });
    setParams({});
  }

  const narrowed = group !== 'ALL' || problems || q || userId || from || to;
  // When the list is about one person, their name is on its first line.
  const person = userId ? list.data?.items.find((line) => line.by?.id === userId)?.by?.fullName : undefined;

  return (
    <>
      <PageTitle title={t('Activity log')} />
      {admin && <AdminNav />}
      <p className="-mt-2 mb-5 max-w-3xl text-slate-700">
        {t('What happened in PCBB, newest first: who did it, when, and from which internet address. Lines are added by the system and cannot be changed or removed here. Passwords, codes and full CNICs are never written to it.')}
      </p>

      <FilterLinks
        label={t('Which part of the system')}
        options={GROUPS.map((value) => ({ value, label: t(GROUP_LABELS[value]) }))}
        current={group}
        onChange={(value) => update({ group: value === 'ALL' ? '' : value })}
      />

      <form onSubmit={submit} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end" role="search">
        <Field
          id="q"
          label={t('Search')}
          type="search"
          placeholder={t('A name, an action, a detail or an address')}
          value={draft.q}
          onChange={(e) => setDraft({ ...draft, q: e.target.value })}
        />
        <Field id="from" label={t('From day')} type="date" max={draft.to || today()} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} />
        <Field id="to" label={t('To day')} type="date" min={draft.from || undefined} max={today()} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} />
        <Button type="submit" variant="secondary">
          {t('Search')}
        </Button>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={ticked}
            onChange={(e) => {
              setTicked(e.target.checked);
              update({ problems: e.target.checked ? '1' : '' });
            }}
            className="h-5 w-5"
          />
          {t('Only what was refused or failed')}
        </label>
        {narrowed && (
          <button type="button" onClick={clear} className="min-h-11 text-sm font-medium text-blue-800 underline">
            {t('Clear all filters')}
          </button>
        )}
      </div>

      <div className="mt-3">
        {list.error && <Alert>{list.error}</Alert>}
        {list.data && (
          <>
            <p className="mb-2 text-sm text-slate-700" role="status">
              {list.data.total === 1 ? t('1 line') : t('{n} lines', { n: list.data.total.toLocaleString('en-GB') })}
              {userId ? t(' by {name}', { name: person ? ltr(person) : t('one account') }) : ''}
              {t('.')} {t('Days are counted in Pakistan time.')}
            </p>
            <ActivityTable lines={list.data.items} linkPeople={admin} empty={t('No line matches. Try fewer filters.')} />
            <Pager page={page} total={list.data.total} pageSize={list.data.pageSize} onChange={(next) => update({ page: String(next) })} />
          </>
        )}
      </div>
    </>
  );
}
