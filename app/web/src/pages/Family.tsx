// The family circle: the blood groups of the people close to you, kept in
// one place, and a quick answer to "who could give blood for this person?".
// Only the account that keeps the list can see it.
import { useState, type FormEvent } from 'react';
import { CircleAlert, CircleCheck, Lock, TriangleAlert } from 'lucide-react';
import { api, BLOOD_GROUPS, errorMessage } from '../api';
import { Chip } from '../components/supply';
import { Alert, BloodBadge, Button, Card, Field, PageTitle, Select } from '../components/ui';
import { formatDate } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { RELATION_LABELS, type FamilyCircle, type FamilyMatch, type FamilyMember, type StockLevelName } from '../lib/matching';

const BLANK = { name: '', relation: '', bloodGroup: '', city: '' };

/** The form for adding a person, or changing one. */
function PersonForm({
  circle, editing, onSaved, onCancel,
}: {
  circle: FamilyCircle;
  editing: FamilyMember | null;
  onSaved: (member: FamilyMember, wasNew: boolean) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(
    editing ? { name: editing.name, relation: editing.relation, bloodGroup: editing.bloodGroup ?? '', city: editing.city ?? '' } : { ...BLANK, city: circle.me?.city ?? '' },
  );
  const [problems, setProblems] = useState<{ name?: string; relation?: string }>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (name: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const found: typeof problems = {};
    if (!form.name.trim()) found.name = 'Enter a name, or what you call this person';
    else if (/\d{5,}/.test(form.name)) found.name = 'Enter a name only. Do not put a CNIC or a phone number here';
    if (!form.relation) found.relation = 'Choose how you know this person';
    setProblems(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`person-${first}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const body = { name: form.name.trim(), relation: form.relation, bloodGroup: form.bloodGroup || null, city: form.city || null };
      const saved = await api<FamilyMember>(editing ? `/family/${editing.id}` : '/family', { method: editing ? 'PUT' : 'POST', body });
      onSaved(saved, !editing);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {error && <Alert>{error}</Alert>}
      <Field
        id="person-name"
        label="Name"
        hint="What you call them is enough, for example Ammi."
        autoComplete="off"
        maxLength={40}
        value={form.name}
        onChange={set('name')}
        error={problems.name}
      />
      <Select id="person-relation" label="Who they are to you" value={form.relation} onChange={set('relation')} error={problems.relation}>
        <option value="">Choose…</option>
        {circle.relations.map((relation) => (
          <option key={relation} value={relation}>
            {RELATION_LABELS[relation] ?? relation}
          </option>
        ))}
      </Select>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select id="person-bloodGroup" label="Blood group" hint="Leave as it is if you do not know it yet." value={form.bloodGroup} onChange={set('bloodGroup')}>
          <option value="">Not known yet</option>
          {BLOOD_GROUPS.map((group) => (
            <option key={group}>{group}</option>
          ))}
        </Select>
        <Select id="person-city" label="City" value={form.city} onChange={set('city')}>
          <option value="">Not set</option>
          {circle.cities.map((city) => (
            <option key={city}>{city}</option>
          ))}
        </Select>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : editing ? 'Save changes' : 'Add to my circle'}
        </Button>
        {editing && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

const LEVEL_LOOK: Record<StockLevelName, { label: string; tone: 'green' | 'amber' | 'red'; icon: typeof CircleCheck }> = {
  OK: { label: 'In stock', tone: 'green', icon: CircleCheck },
  LOW: { label: 'Running low', tone: 'amber', icon: TriangleAlert },
  OUT: { label: 'None in stock', tone: 'red', icon: CircleAlert },
};

/** The answer to "who could give blood for this person?". */
function Match({ member }: { member: FamilyMember }) {
  const { data, error } = useLoad<FamilyMatch>(`/family/${member.id}/match`);
  if (error) return <Alert kind="info">{error}</Alert>;
  if (!data) return <p className="text-sm text-slate-600">Looking…</p>;
  const near = data.donorsNearby;

  return (
    <div className="space-y-5 text-sm">
      <div>
        <h3 className="font-semibold">Blood {data.member.name} can be given</h3>
        <ul className="mt-2 flex flex-wrap gap-2">
          {data.groups.map((group) => (
            <li key={group}>
              <BloodBadge group={group} />
            </li>
          ))}
        </ul>
        <p className="mt-1 text-slate-600">{data.groups[0]} is their own group and is used first. The others are safe for them too.</p>
      </div>

      <div>
        <h3 className="font-semibold">In your circle</h3>
        {data.circle.length === 0 ? (
          <p className="mt-1 text-slate-700">Nobody in your circle has a blood group that is safe for {data.member.name}.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200">
            {data.circle.map((giver) => (
              <li key={giver.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <BloodBadge group={giver.bloodGroup} />
                <span className="flex-1">
                  <span className="font-medium">{giver.name}</span>
                  {giver.relation !== 'SELF' && <span className="text-slate-600"> · {RELATION_LABELS[giver.relation] ?? giver.relation}</span>}
                  <span className="block text-xs text-slate-600">
                    {giver.ableToGiveNow === null
                      ? 'Safe blood group. They can give if they are well, aged 18 to 65, and have not given in the last 12 weeks.'
                      : giver.ableToGiveNow
                        ? 'You may give blood today.'
                        : (giver.note ?? '').replace(/\d{4}-\d{2}-\d{2}/, (day) => formatDate(day))}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {data.unknownGroups > 0 && (
          <p className="mt-1 text-slate-600">
            {data.unknownGroups} {data.unknownGroups === 1 ? 'person has' : 'people have'} no blood group saved yet, and could not be checked.
          </p>
        )}
      </div>

      <div>
        <h3 className="font-semibold">At the blood bank right now</h3>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
          {data.bank.map((entry) => {
            const look = LEVEL_LOOK[entry.level];
            return (
              <li key={entry.bloodGroup} className="flex items-center gap-2">
                <span className="font-bold text-brand-700">{entry.bloodGroup}</span>
                <Chip tone={look.tone} icon={look.icon}>
                  {look.label}
                </Chip>
              </li>
            );
          })}
        </ul>
      </div>

      {near && (
        <div>
          <h3 className="font-semibold">Registered donors near {near.city}</h3>
          <p className="mt-1 text-slate-700">
            {near.band === 'NONE'
              ? 'No registered donor with a safe group is free to give today.'
              : near.band === 'FEW'
                ? 'Fewer than 5 registered donors with a safe group could give today.'
                : `${near.atLeast} or more registered donors with a safe group could give today.`}
            {near.nearby.length > 0 ? ` This counts ${near.nearby.join(' and ')} too.` : ''}
          </p>
        </div>
      )}

      <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-700">
        If {data.member.name} is in hospital, the ward asks the blood bank for the blood. Tell them who from your circle can come to
        donate. Blood from a donor is always tested before it is used.
      </p>
    </div>
  );
}

export function Family() {
  const { data: circle, error, put } = useLoad<FamilyCircle>('/family');
  const [editing, setEditing] = useState<FamilyMember | null>(null);
  const [matching, setMatching] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState('');
  // Changes when a person is saved, so the form starts again empty.
  const [formRound, setFormRound] = useState(0);

  if (error) return <Alert>{error}</Alert>;
  if (!circle) return <p className="text-slate-600">Loading…</p>;
  const full = circle.members.length >= circle.limit;
  const matched = circle.members.find((member) => member.id === matching) ?? null;

  function saved(member: FamilyMember, wasNew: boolean) {
    if (!circle) return;
    put({ ...circle, members: wasNew ? [...circle.members, member] : circle.members.map((m) => (m.id === member.id ? member : m)) });
    setMessage(wasNew ? `${member.name} is in your circle.` : `Saved the changes for ${member.name}.`);
    setEditing(null);
    setFormRound((n) => n + 1);
  }

  async function remove(member: FamilyMember) {
    if (!circle) return;
    setActionError('');
    try {
      await api(`/family/${member.id}`, { method: 'DELETE' });
      put({ ...circle, members: circle.members.filter((m) => m.id !== member.id) });
      setMessage(`${member.name} was removed from your circle.`);
      if (matching === member.id) setMatching(null);
      if (editing?.id === member.id) setEditing(null);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <>
      <PageTitle title="Family circle" />
      <p className="-mt-3 mb-6 flex max-w-2xl items-start gap-2 text-slate-700">
        <Lock className="mt-1 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <span>Keep the blood groups of the people close to you, and find a match fast when one of them needs blood. Only you can see this list.</span>
      </p>

      <div role="status" className="mb-4">
        {message && <Alert kind="success">{message}</Alert>}
      </div>
      {actionError && <div className="mb-4"><Alert>{actionError}</Alert></div>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-6">
          <section aria-labelledby="circle-title">
            <h2 id="circle-title" className="mb-3 text-lg font-semibold">
              Your circle <span className="font-normal text-slate-600">({circle.members.length} of {circle.limit})</span>
            </h2>
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
              {circle.me && (
                <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <BloodBadge group={circle.me.bloodGroup} />
                  <span className="flex-1">
                    <span className="font-semibold">You</span>
                    <span className="block text-sm text-slate-600">
                      {circle.me.city} · {circle.me.eligibility.eligible ? 'May give blood today' : 'May not give blood today'}
                    </span>
                  </span>
                </li>
              )}
              {circle.members.map((member) => (
                <li key={member.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <BloodBadge group={member.bloodGroup} />
                  <span className="min-w-32 flex-1">
                    <span className="font-semibold">{member.name}</span>
                    <span className="block text-sm text-slate-600">
                      {RELATION_LABELS[member.relation] ?? member.relation}
                      {member.city ? ` · ${member.city}` : ''}
                    </span>
                  </span>
                  {removing === member.id ? (
                    <span className="flex flex-wrap gap-2">
                      <Button onClick={() => remove(member)}>Yes, remove {member.name}</Button>
                      <Button variant="secondary" onClick={() => setRemoving(null)}>
                        Keep
                      </Button>
                    </span>
                  ) : (
                    <span className="flex flex-wrap gap-2">
                      <Button
                        variant={matching === member.id ? 'primary' : 'secondary'}
                        aria-pressed={matching === member.id}
                        disabled={!member.bloodGroup}
                        title={member.bloodGroup ? undefined : 'Add the blood group first'}
                        onClick={() => setMatching(matching === member.id ? null : member.id)}
                        aria-label={`Find blood for ${member.name}`}
                      >
                        Find blood
                      </Button>
                      <Button variant="secondary" onClick={() => setEditing(member)} aria-label={`Change ${member.name}`}>
                        Change
                      </Button>
                      <Button variant="secondary" onClick={() => setRemoving(member.id)} aria-label={`Remove ${member.name}`}>
                        Remove
                      </Button>
                    </span>
                  )}
                </li>
              ))}
              {circle.members.length === 0 && (
                <li className="px-4 py-6 text-slate-600">Nobody yet. Add the people you would want to find blood for, or who might give for you.</li>
              )}
            </ul>
          </section>

          {matched && (
            <Card title={`Blood for ${matched.name}`}>
              <Match key={matched.id} member={matched} />
            </Card>
          )}
        </div>

        <Card title={editing ? `Change ${editing.name}` : 'Add a person'}>
          {full && !editing ? (
            <p className="text-sm text-slate-700">A circle holds up to {circle.limit} people. Remove someone to add another.</p>
          ) : (
            <PersonForm key={editing?.id ?? `new-${formRound}`} circle={circle} editing={editing} onSaved={saved} onCancel={() => setEditing(null)} />
          )}
        </Card>
      </div>
    </>
  );
}
