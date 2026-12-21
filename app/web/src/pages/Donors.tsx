import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, BLOOD_GROUPS, type Donor } from '../api';
import { canRegisterDonors, useAuth } from '../auth';
import { Alert, BloodBadge, Button, PageTitle } from '../components/ui';

interface DonorPage {
  total: number;
  page: number;
  pageSize: number;
  items: Donor[];
}

export function Donors() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const search = params.get('search') ?? '';
  const bloodGroup = params.get('bloodGroup') ?? '';
  const page = Number(params.get('page') ?? 1);

  const [draft, setDraft] = useState(search);
  const [data, setData] = useState<DonorPage | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const query = new URLSearchParams({ page: String(page) });
    if (search) query.set('search', search);
    if (bloodGroup) query.set('bloodGroup', bloodGroup);
    setError('');
    api<DonorPage>(`/donors?${query}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [search, bloodGroup, page]);

  function update(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next);
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageTitle title="Donors">
        {user && canRegisterDonors(user.role) && (
          <Link
            to="/donors/new"
            className="inline-flex min-h-11 items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
          >
            Register a donor
          </Link>
        )}
      </PageTitle>

      <form
        role="search"
        className="mb-4 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          update({ search: draft.trim() });
        }}
      >
        <div className="min-w-60 flex-1">
          <label htmlFor="search" className="block text-sm font-medium">
            Search by name, CNIC or city
          </label>
          <input
            id="search"
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="mt-1 block min-h-11 w-full rounded-lg border border-slate-400 bg-white px-3"
          />
        </div>
        <div>
          <label htmlFor="group" className="block text-sm font-medium">
            Blood group
          </label>
          <select
            id="group"
            value={bloodGroup}
            onChange={(e) => update({ bloodGroup: e.target.value })}
            className="mt-1 block min-h-11 rounded-lg border border-slate-400 bg-white px-3"
          >
            <option value="">All groups</option>
            {BLOOD_GROUPS.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </div>
        <Button type="submit">Search</Button>
      </form>

      {error && <Alert>{error}</Alert>}

      {data && (
        <>
          <p className="mb-2 text-sm text-slate-700" role="status">
            {data.total} {data.total === 1 ? 'donor' : 'donors'} found
          </p>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th scope="col" className="px-4 py-3">Name</th>
                  <th scope="col" className="px-4 py-3">Group</th>
                  <th scope="col" className="px-4 py-3">CNIC</th>
                  <th scope="col" className="px-4 py-3">City</th>
                  <th scope="col" className="px-4 py-3">Phone</th>
                  <th scope="col" className="px-4 py-3">ID check</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((d) => (
                  <tr key={d.id} className="border-t border-slate-200">
                    <td className="px-4 py-3 font-medium">{d.fullName}</td>
                    <td className="px-4 py-3"><BloodBadge group={d.bloodGroup} /></td>
                    <td className="px-4 py-3 tabular-nums">{d.cnic}</td>
                    <td className="px-4 py-3">{d.city}</td>
                    <td className="px-4 py-3 tabular-nums">{d.phone}</td>
                    <td className="px-4 py-3">{d.nadraVerified ? '✓ Verified' : 'Not verified'}</td>
                  </tr>
                ))}
                {data.items.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-600">
                      No donors match your search.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <nav aria-label="Pages" className="mt-4 flex items-center justify-between">
            <Button variant="secondary" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>
              Previous
            </Button>
            <span className="text-sm text-slate-700">
              Page {page} of {pages}
            </span>
            <Button variant="secondary" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>
              Next
            </Button>
          </nav>
        </>
      )}
    </>
  );
}
