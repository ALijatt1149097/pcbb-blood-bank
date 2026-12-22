// Register a donor in two steps: check the CNIC, then add blood group and phone.
import { t } from '../lib/i18n';
import { ltr } from '../lib/compatibility';
import { useState, type FormEvent } from 'react';
import { api, ApiError, BLOOD_GROUPS, type Citizen, type DonorDetail } from '../api';
import { Alert, Button, ButtonLink, Field, PageTitle } from '../components/ui';
import { formatCnic } from '../lib/format';

export function DonorNew() {
  const [cnic, setCnic] = useState('');
  const [citizen, setCitizen] = useState<Citizen | null>(null);
  const [bloodGroup, setBloodGroup] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<DonorDetail | null>(null);

  async function checkCnic(event: FormEvent) {
    event.preventDefault();
    setError('');
    setCitizen(null);
    if (!/^\d{5}-\d{7}-\d$/.test(cnic)) {
      setError(t('Enter all 13 digits of the CNIC'));
      return;
    }
    setBusy(true);
    try {
      setCitizen(await api<Citizen>(`/donors/verify-cnic/${cnic}`));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Something went wrong'));
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!bloodGroup) {
      setError(t('Choose a blood group'));
      return;
    }
    setBusy(true);
    try {
      setSaved(await api<DonorDetail>('/donors', { method: 'POST', body: { cnic, bloodGroup, phone } }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Something went wrong'));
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
        <PageTitle title={t('Donor registered')} />
        <Alert kind="success">
          {t('{name} ({group}) is now in the donor registry.', { name: saved.fullName, group: ltr(saved.bloodGroup ?? '') })}
        </Alert>
        <div className="mt-4 flex flex-wrap gap-3">
          <ButtonLink to={`/donors/${saved.id}`}>{t('Open the record')}</ButtonLink>
          <Button variant="secondary" onClick={reset}>
            {t('Register another donor')}
          </Button>
          <ButtonLink to="/donors" variant="secondary">
            {t('Back to donors')}
          </ButtonLink>
        </div>
      </>
    );
  }

  return (
    <div className="max-w-xl">
      <PageTitle title={t('Register a donor')} />
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}

      <form onSubmit={checkCnic} className="rounded-xl border border-slate-200 bg-white p-6" noValidate>
        <h2 className="mb-3 text-lg font-semibold">{t('Step 1 of 2: Check identity')}</h2>
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <Field
              id="cnic"
              label={t('CNIC number')}
              hint={t('13 digits. Dashes are added for you.')}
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
              {busy ? t('Checking…') : t('Check CNIC')}
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={reset}>
              {t('Use a different CNIC')}
            </Button>
          )}
        </div>
      </form>

      {citizen && (
        <form onSubmit={save} className="mt-6 rounded-xl border border-slate-200 bg-white p-6" noValidate>
          <h2 className="mb-3 text-lg font-semibold">{t('Step 2 of 2: Donor details')}</h2>
          <dl className="mb-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-slate-50 p-4 text-sm">
            <dt className="text-slate-600">{t('Name')}</dt>
            <dd className="font-medium"><bdi>{citizen.fullName}</bdi></dd>
            <dt className="text-slate-600">{t('Father\'s name')}</dt>
            <dd>{citizen.fatherName}</dd>
            <dt className="text-slate-600">{t('Date of birth')}</dt>
            <dd><bdi dir="ltr">{citizen.dateOfBirth}</bdi></dd>
            <dt className="text-slate-600">{t('Gender')}</dt>
            <dd>{citizen.gender === 'M' ? t('Male') : t('Female')}</dd>
            <dt className="text-slate-600">{t('Address')}</dt>
            <dd><bdi>{citizen.address}</bdi></dd>
          </dl>

          <fieldset className="mb-4">
            <legend className="text-sm font-medium text-slate-800">{t('Blood group')}</legend>
            <div className="mt-2 grid grid-cols-4 gap-2" dir="ltr">
              {BLOOD_GROUPS.map((g) => (
                <label
                  key={g}
                  className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border text-sm font-bold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-blue-700 ${bloodGroup === g ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-slate-500 bg-white'}`}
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
            label={t('Mobile number')}
            hint={t('For example 0300-1234567')}
            type="tel"
            autoComplete="off"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />

          <div className="mt-5">
            <Button type="submit" disabled={busy}>
              {busy ? t('Saving…') : t('Register donor')}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
