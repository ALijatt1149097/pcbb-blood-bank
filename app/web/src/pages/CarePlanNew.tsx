// The form a hospital fills in once for a patient who needs blood every few
// weeks. From then on the blood bank keeps regular donors ready for them.
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, BLOOD_GROUPS, errorMessage } from '../api';
import { useAuth } from '../auth';
import { blankSchedule, checkSchedule, donorsNeeded, scheduleBody, ScheduleFields, type ScheduleProblems } from '../components/carePlanForm';
import { Alert, Button, ButtonLink, Card, Field, PageTitle, Select } from '../components/ui';
import type { CarePlanDetail } from '../lib/matching';

const PATIENT_NUMBER = /^[A-Za-z0-9][A-Za-z0-9/-]{2,29}$/;

export function CarePlanNew() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [patientRef, setPatientRef] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [schedule, setSchedule] = useState(blankSchedule);
  const [problems, setProblems] = useState<ScheduleProblems & { patientRef?: string; bloodGroup?: string }>({});
  const [error, setError] = useState('');
  const [existing, setExisting] = useState('');
  const [busy, setBusy] = useState(false);
  const needed = donorsNeeded(schedule);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setExisting('');
    const found: typeof problems = {};
    if (!PATIENT_NUMBER.test(patientRef.trim())) found.patientRef = '3 to 30 letters, digits, dashes or slashes, for example MR-2026-00123';
    if (!bloodGroup) found.bloodGroup = "Choose the patient's blood group";
    Object.assign(found, checkSchedule(schedule));
    setProblems(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    setBusy(true);
    try {
      const created = await api<CarePlanDetail>('/care-plans', {
        method: 'POST',
        body: { patientRef: patientRef.trim(), bloodGroup, ...scheduleBody(schedule) },
      });
      navigate(`/thalassaemia/${created.id}`, { state: { justCreated: true } });
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && typeof e.data.planId === 'string') setExisting(e.data.planId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/thalassaemia" className="font-medium text-blue-800 underline">
          ← Thalassaemia care plans
        </Link>
      </p>
      <PageTitle title="Register a patient" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <form onSubmit={submit} className="space-y-5" noValidate>
            {error && (
              <Alert>
                {error}
                {existing && '. '}
                {existing && (
                  <Link to={`/thalassaemia/${existing}`} className="font-semibold underline">
                    Open that plan
                  </Link>
                )}
              </Alert>
            )}
            <p className="text-sm text-slate-700">
              For <strong>{user?.hospital ?? 'your hospital'}</strong>. One plan is for one patient.
            </p>
            <Field
              id="patientRef"
              label="Patient's hospital number"
              hint="Your hospital's own number for the patient, for example MR-2026-00123. Do not type the patient's name: the blood bank does not need it."
              autoComplete="off"
              maxLength={30}
              value={patientRef}
              onChange={(e) => setPatientRef(e.target.value)}
              error={problems.patientRef}
            />
            <Select id="bloodGroup" label="Patient's blood group" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} error={problems.bloodGroup}>
              <option value="">Choose…</option>
              {BLOOD_GROUPS.map((group) => (
                <option key={group}>{group}</option>
              ))}
            </Select>
            <ScheduleFields form={schedule} problems={problems} onChange={setSchedule} />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Register patient'}
              </Button>
              <ButtonLink to="/thalassaemia" variant="secondary">
                Cancel
              </ButtonLink>
            </div>
          </form>
        </Card>

        <Card title="What happens next">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
            <li>The blood bank invites regular donors whose blood is safe for this patient and who live nearby.</li>
            <li>The donors take turns. Each gives a few days before a transfusion, so the blood is tested and ready.</li>
            <li>You see here whether each coming transfusion has a donor ready. You record each transfusion when it is done.</li>
          </ol>
          <p className="mt-4 text-sm text-slate-700" role="status">
            {needed === null ? '' : `This schedule needs a panel of ${needed} regular donors, because a donor rests 12 weeks between donations.`}
          </p>
          <p className="mt-3 text-sm text-slate-600">You do not learn who the donors are, and they do not learn who the patient is.</p>
        </Card>
      </div>
    </>
  );
}
