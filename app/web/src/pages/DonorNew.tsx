// Register a donor in two steps: check the CNIC, then add blood group and phone.
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, BLOOD_GROUPS, type Citizen, type Donor } from '../api';
import { Alert, Button, Field, PageTitle } from '../components/ui';

// Adds the dashes while typing: 3520212345671 becomes 35202-1234567-1.
function formatCnic(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 13);
  return [d.slice(0, 5), d.slice(5, 12), d.slice(12)].filter(Boolean).join('-');
}

export function DonorNew() {
  const [cnic, setCnic] = useState('');
  const [citizen, setCitizen] = useState<Citizen | null>(null);
  const [bloodGroup, setBloodGroup] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Donor | null>(null);

  async function checkCnic(event: FormEvent) {
    event.preventDefault();
    setError('');
    setCitizen(null);
    if (!/^\d{5}-\d{7}-\d$/.test(cnic)) {
      setError('Enter all 13 digits of the CNIC');
      return;
    }
    setBusy(true);
    try {
      setCitizen(await api<Citizen>(`/donors/verify-cnic/${cnic}`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!bloodGroup) {
      setError('Choose a blood group');
      return;
    }
    setBusy(true);
    try {
      setSaved(await api<Donor>('/donors', { method: 'POST', body: { cnic, bloodGroup, phone } }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setCnic('');
    setCitizen(null);
    setBloodGroup('');
    setPhone('');
    setSaved(null);
    setError('');
  }

  if (saved) {
    return (
      <>
        <PageTitle title="Donor registered" />
        <Alert kind="success">
          {saved.fullName} ({saved.bloodGroup}) is now in the donor registry.
        </Alert>
        <div className="mt-4 flex gap-3">
          <Button onClick={reset}>Register another donor</Button>
          <Link to="/donors" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold hover:bg-slate-100">
            Back to donors
          </Link>
        </div>
      </>
    );
  }

  return (
    <div className="max-w-xl">
      <PageTitle title="Register a donor" />
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}

      <form onSubmit={checkCnic} className="rounded-xl border border-slate-200 bg-white p-6" noValidate>
        <h2 className="mb-3 text-lg font-semibold">Step 1 of 2: Check identity</h2>
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <Field
              id="cnic"
              label="CNIC number"
              hint="13 digits. Dashes are added for you."
              inputMode="numeric"
              placeholder="35202-1234567-1"
              value={cnic}
              disabled={!!citizen}
              onChange={(e) => setCnic(formatCnic(e.target.value))}
            />
          </div>
        </div>
        <div className="mt-4 flex gap-3">
          {!citizen ? (
            <Button type="submit" disabled={busy}>
              {busy ? 'Checking…' : 'Check CNIC'}
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={reset}>
              Use a different CNIC
            </Button>
          )}
        </div>
      </form>

      {citizen && (
        <form onSubmit={save} className="mt-6 rounded-xl border border-slate-200 bg-white p-6" noValidate>
          <h2 className="mb-3 text-lg font-semibold">Step 2 of 2: Donor details</h2>
          <dl className="mb-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-slate-50 p-4 text-sm">
            <dt className="text-slate-600">Name</dt>
            <dd className="font-medium">{citizen.fullName}</dd>
            <dt className="text-slate-600">Father's name</dt>
            <dd>{citizen.fatherName}</dd>
            <dt className="text-slate-600">Date of birth</dt>
            <dd>{citizen.dateOfBirth}</dd>
            <dt className="text-slate-600">Gender</dt>
            <dd>{citizen.gender === 'M' ? 'Male' : 'Female'}</dd>
            <dt className="text-slate-600">Address</dt>
            <dd>{citizen.address}</dd>
          </dl>

          <fieldset className="mb-4">
            <legend className="text-sm font-medium text-slate-800">Blood group</legend>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {BLOOD_GROUPS.map((g) => (
                <label
                  key={g}
                  className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border text-sm font-bold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue-700 ${bloodGroup === g ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-400 bg-white'}`}
                >
                  <input
                    type="radio"
                    name="bloodGroup"
                    value={g}
                    checked={bloodGroup === g}
                    onChange={() => setBloodGroup(g)}
                    className="sr-only"
                  />
                  {g}
                </label>
              ))}
            </div>
          </fieldset>

          <Field
            id="phone"
            label="Mobile number"
            hint="For example 0300-1234567"
            type="tel"
            autoComplete="off"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />

          <div className="mt-5">
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Register donor'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
