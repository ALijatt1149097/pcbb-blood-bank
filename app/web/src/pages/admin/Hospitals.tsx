// Admin > Hospitals: the hospitals PCBB serves. A hospital account belongs
// to one of them and sees only that hospital's requests.
import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api';
import { AdminNav } from '../../components/admin';
import { Alert, Button, Card, Field, PageTitle } from '../../components/ui';
import type { AdminHospital } from '../../lib/admin';
import { useLoad } from '../../lib/hooks';

const EMPTY = { name: '', city: '' };

export function AdminHospitalsPage() {
  const list = useLoad<{ items: AdminHospital[] }>('/admin/hospitals');
  // null: adding a new one. Otherwise the hospital being changed.
  const [editing, setEditing] = useState<AdminHospital | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [problems, setProblems] = useState<Partial<typeof EMPTY>>({});
  const [removing, setRemoving] = useState<AdminHospital | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function edit(hospital: AdminHospital | null) {
    setEditing(hospital);
    setForm(hospital ? { name: hospital.name, city: hospital.city } : EMPTY);
    setProblems({});
    setError('');
    setRemoving(null);
    if (hospital) document.getElementById('name')?.focus();
  }

  async function run(change: () => Promise<unknown>, text: string) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await change();
      setMessage(text);
      edit(null);
      list.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const body = { name: form.name.trim(), city: form.city.trim() };
    const found: typeof problems = {};
    if (body.name.length < 3) found.name = 'Enter the name of the hospital';
    if (body.city.length < 2) found.city = 'Enter the city';
    setProblems(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    if (editing) run(() => api(`/admin/hospitals/${editing.id}`, { method: 'PATCH', body }), `${body.name} is updated.`);
    else run(() => api('/admin/hospitals', { method: 'POST', body }), `${body.name} is added. You can now create accounts for its staff.`);
  }

  return (
    <>
      <PageTitle title="Hospitals" />
      <AdminNav />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div>
          {list.error && <Alert>{list.error}</Alert>}
          {message && (
            <div className="mb-3">
              <Alert kind="success">{message}</Alert>
            </div>
          )}
          {removing && (
            <div className="mb-3 rounded-xl border-2 border-amber-500 bg-amber-50 p-4">
              <h2 className="font-semibold text-amber-950">Remove {removing.name}?</h2>
              <p className="mt-1 text-sm text-amber-950">It has no accounts and no requests, so nothing else is affected.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => run(() => api(`/admin/hospitals/${removing.id}`, { method: 'DELETE' }), `${removing.name} is removed.`)}>
                  Remove hospital
                </Button>
                <Button variant="secondary" onClick={() => setRemoving(null)}>
                  Keep it
                </Button>
              </div>
            </div>
          )}
          {list.data && (
            <>
              <p className="mb-2 text-sm text-slate-700" role="status">
                {list.data.items.length} {list.data.items.length === 1 ? 'hospital' : 'hospitals'}.
              </p>
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th scope="col" className="px-4 py-3">Hospital</th>
                      <th scope="col" className="px-4 py-3 text-right">Accounts</th>
                      <th scope="col" className="px-4 py-3 text-right">Requests</th>
                      <th scope="col" className="px-4 py-3">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.data.items.map((hospital) => {
                      const inUse = hospital.accounts > 0 || hospital.requests > 0;
                      return (
                        <tr key={hospital.id} className="border-t border-slate-200 align-middle">
                          <th scope="row" className="px-4 py-3 font-normal">
                            <span className="font-medium">{hospital.name}</span>
                            <span className="block text-xs text-slate-600">{hospital.city}</span>
                          </th>
                          <td className="px-4 py-3 text-right tabular-nums">{hospital.accounts}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{hospital.requests}</td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap justify-end gap-2">
                              <Button variant="secondary" onClick={() => edit(hospital)} aria-label={`Change ${hospital.name}`}>
                                Change
                              </Button>
                              <Button
                                variant="secondary"
                                disabled={inUse}
                                title={inUse ? 'In use: it has accounts or requests' : undefined}
                                onClick={() => {
                                  setMessage('');
                                  setRemoving(hospital);
                                }}
                                aria-label={`Remove ${hospital.name}`}
                              >
                                Remove
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {list.data.items.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-600">
                          No hospitals yet. Add the first one.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-sm text-slate-600">
                A hospital that has accounts or requests cannot be removed: its history has to stay traceable.
              </p>
            </>
          )}
        </div>

        <Card title={editing ? `Change ${editing.name}` : 'Add a hospital'}>
          <form onSubmit={submit} className="space-y-4" noValidate>
            {error && <Alert>{error}</Alert>}
            <Field id="name" label="Name of the hospital" autoComplete="off" maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={problems.name} />
            <Field id="city" label="City" autoComplete="off" maxLength={60} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} error={problems.city} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>
                {editing ? 'Save changes' : 'Add hospital'}
              </Button>
              {editing && (
                <Button type="button" variant="secondary" onClick={() => edit(null)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </Card>
      </div>
    </>
  );
}
