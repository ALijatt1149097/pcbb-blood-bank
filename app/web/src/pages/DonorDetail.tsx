// One donor, for staff: their details, their donation history, a form to
// record a new donation, and help for a donor who is locked out.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, BLOOD_GROUPS, errorMessage, type DonorDetail as Donor } from '../api';
import { canRegisterDonors, useAuth } from '../auth';
import { DonorCareCard, IssuedGiftNote } from '../components/DonorCare';
import { DonationTable, DonorFacts, EligibilityNote } from '../components/DonorRecord';
import { Alert, Button, Card, Field, PageTitle, Select } from '../components/ui';
import { canSeeRides, type IssuedGift } from '../lib/care';
import { today } from '../lib/format';

function RecordDonation({ donor, onSaved }: { donor: Donor; onSaved: () => void }) {
  const [form, setForm] = useState({
    donatedAt: today(), volumeMl: '450', hemoglobin: '', location: 'PCBB Central Blood Bank', bloodGroup: '', notes: '',
  });
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [gift, setGift] = useState<IssuedGift | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (name: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setSaved('');
    setGift(null);
    if (!donor.bloodGroup && !form.bloodGroup) return setError('Choose the tested blood group');
    setBusy(true);
    try {
      const result = await api<{ bagNumber: string; inStock: boolean; gift?: IssuedGift | null }>(`/donors/${donor.id}/donations`, {
        method: 'POST',
        body: {
          donatedAt: form.donatedAt,
          volumeMl: Number(form.volumeMl),
          hemoglobin: form.hemoglobin === '' ? null : Number(form.hemoglobin),
          location: form.location,
          bloodGroup: form.bloodGroup || null,
          notes: form.notes || null,
        },
      });
      setSaved(
        `Donation recorded. Bag number ${result.bagNumber}. ${
          result.inStock ? 'The bag is now waiting for the lab to test it.' : 'It is past its shelf life, so no bag was added to stock.'
        }`,
      );
      setGift(result.gift ?? null);
      setForm({ ...form, hemoglobin: '', notes: '' });
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Record a donation">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        {saved && <Alert kind="success">{saved}</Alert>}
        {gift && <IssuedGiftNote gift={gift} />}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="donatedAt" label="Date" type="date" max={today()} value={form.donatedAt} onChange={set('donatedAt')} />
          <Field id="volumeMl" label="Volume (ml)" hint="350 to 500" type="number" inputMode="numeric" min={350} max={500} step={10} value={form.volumeMl} onChange={set('volumeMl')} />
          <Field id="hemoglobin" label="Haemoglobin (g/dL)" hint="At least 12.5" type="number" inputMode="decimal" min={3} max={25} step={0.1} value={form.hemoglobin} onChange={set('hemoglobin')} />
        </div>
        {!donor.bloodGroup && (
          <Select id="testedGroup" label="Tested blood group" hint="This donor has no blood group on record yet." value={form.bloodGroup} onChange={set('bloodGroup')}>
            <option value="">Choose…</option>
            {BLOOD_GROUPS.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </Select>
        )}
        <Field id="location" label="Where the blood was given" value={form.location} onChange={set('location')} />
        <Field id="notes" label="Notes (optional)" hint="Seen by staff only." value={form.notes} onChange={set('notes')} />
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Record donation'}
        </Button>
      </form>
    </Card>
  );
}

function AccountHelp({ donor }: { donor: Donor }) {
  const [confirming, setConfirming] = useState(false);
  const [issued, setIssued] = useState<{ code: string; validMinutes: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function issue() {
    setError('');
    setBusy(true);
    try {
      setIssued(await api<{ code: string; validMinutes: number }>(`/donors/${donor.id}/reset-code`, { method: 'POST' }));
      setConfirming(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Online account">
      {!donor.hasAccount ? (
        <p className="text-sm text-slate-700">
          This donor has not created an online account. They can do it themselves from the sign-in page with their CNIC
          card.
        </p>
      ) : (
        <div className="space-y-3 text-sm">
          <p>
            Has an account{donor.accountEmail ? <>, login ID <strong>{donor.accountEmail}</strong></> : ''}.
          </p>
          {error && <Alert>{error}</Alert>}
          {issued ? (
            <div className="rounded-lg border-2 border-dashed border-amber-500 bg-amber-50 p-4">
              <p className="font-semibold text-amber-950">One-time code for the donor</p>
              <p className="my-2 select-all font-mono text-2xl font-bold tracking-widest" data-testid="reset-code">
                {issued.code}
              </p>
              <p className="text-amber-950">
                Valid for {issued.validMinutes} minutes, for one use. The donor types it in the “Recovery code” box on
                the “Forgot password” page, with their card details.
              </p>
            </div>
          ) : confirming ? (
            <div className="rounded-lg border border-slate-300 bg-slate-50 p-4">
              <p className="font-medium">Have you checked this person's CNIC card and face against the record above?</p>
              <p className="mt-1 text-slate-700">The code lets them set a new password. Your name is logged with it.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" disabled={busy} onClick={issue}>
                  {busy ? 'Making code…' : 'Yes, issue the code'}
                </Button>
                <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <>
              <p className="text-slate-700">
                Lost their password and recovery code? After checking their CNIC card, you can give them a one-time
                code.
              </p>
              <Button type="button" variant="secondary" onClick={() => setConfirming(true)}>
                Issue a one-time reset code
              </Button>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

export function DonorDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [donor, setDonor] = useState<Donor | null>(null);
  const [error, setError] = useState('');
  const canWrite = user ? canRegisterDonors(user.role) : false;

  const load = useCallback(() => {
    api<Donor>(`/donors/${id}`)
      .then(setDonor)
      .catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  if (error) {
    return (
      <>
        <Alert>{error}</Alert>
        <p className="mt-4">
          <Link to="/donors" className="font-medium text-blue-800 underline">
            Back to donors
          </Link>
        </p>
      </>
    );
  }
  if (!donor) return <p className="text-slate-600">Loading…</p>;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/donors" className="font-medium text-blue-800 underline">
          ← All donors
        </Link>
      </p>
      <PageTitle title={donor.fullName} tabTitle="Donor record" />
      <div className="space-y-6">
        <EligibilityNote donor={donor} />
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="space-y-6">
            <Card title="Details">
              <DonorFacts donor={donor} />
              {!canWrite && (
                <p className="mt-4 text-sm text-slate-600">
                  Part of the CNIC and phone number, and the address, are hidden for your role.
                </p>
              )}
            </Card>
            {canWrite && <AccountHelp donor={donor} />}
            {/* Loaded afresh after each new donation, which brings a new gift. */}
            {user && canSeeRides(user.role) && <DonorCareCard key={donor.donations?.length ?? 0} donorId={donor.id} role={user.role} />}
          </div>
          <div className="space-y-6">
            <Card title={`Donations (${donor.donations?.length ?? 0})`}>
              <DonationTable donations={donor.donations ?? []} showStaff />
            </Card>
            {canWrite && <RecordDonation donor={donor} onSaved={load} />}
          </div>
        </div>
      </div>
    </>
  );
}
