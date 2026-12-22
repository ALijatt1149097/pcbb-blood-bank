// A person's own corner of the appeals: requests that were sent to them
// directly, the appeals they posted, the offers they made, and the switch
// that decides whether people may ask them directly at all.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import { api, errorMessage } from '../api';
import { AppealLine } from '../components/appeals';
import { Alert, ButtonLink, PageTitle } from '../components/ui';
import type { GaveState, MyAppeals as Mine, OfferStatus } from '../lib/appeals';
import { useLoad } from '../lib/hooks';

const MY_OFFER_WORDS: Record<OfferStatus, string> = {
  INVITED: 'You were asked directly. Open it to answer.',
  DECLINED: 'You said you cannot.',
  OFFERED: 'You offered. Open it to see who to phone.',
  WITHDRAWN: 'You took your offer back.',
  DONATED: 'You gave blood. Thank you.',
  NOT_NEEDED: 'They found enough donors. Thank you for offering.',
};

/** Where "I gave blood" stands, when that says more than the offer's status. */
const MY_GAVE_WORDS: Partial<Record<GaveState, string>> = {
  WAITING_FOR_DONOR: 'They say you gave blood. Open it to confirm.',
  WAITING_FOR_OWNER: 'You said you gave blood. Waiting for them to confirm.',
  DONOR_SAYS_NO: 'They say you gave blood. You said you did not.',
  RECORDED: 'You gave blood. It is on your record. Thank you.',
  NOT_RECORDED: 'You gave blood, but it could not go on your record. Open it to see why.',
};

const listClass = 'divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white';

/** The donor's own switch for direct requests. Off until they turn it on. */
function DirectRequestSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function flip() {
    setError('');
    setBusy(true);
    try {
      const answer = await api<{ openToRequests: boolean }>('/appeals/availability', { method: 'POST', body: { open: !on } });
      onChange(answer.openToRequests);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="direct-title" className="rounded-2xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 id="direct-title" className="text-lg font-semibold">
            Let people who need blood ask me directly
          </h2>
          <p className="mt-1 text-sm text-slate-700">
            When this is on, a person who posted an appeal that your blood suits can send you a request. They see your blood group and city
            only. Your name and number are shared when you say yes, and not before.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-labelledby="direct-title"
          disabled={busy}
          onClick={() => void flip()}
          className={`relative inline-flex h-11 w-20 shrink-0 items-center rounded-full border-2 transition-colors disabled:opacity-60 ${on ? 'border-green-800 bg-green-700' : 'border-slate-500 bg-slate-200'}`}
        >
          <span className={`inline-block h-8 w-8 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-10' : 'translate-x-1'}`} aria-hidden="true" />
          <span className={`absolute text-xs font-bold ${on ? 'left-2.5 text-white' : 'right-2.5 text-slate-700'}`} aria-hidden="true">
            {on ? 'On' : 'Off'}
          </span>
        </button>
      </div>
      <p className="mt-3 text-sm font-medium text-slate-800" role="status">
        {on ? 'On: you can be asked directly.' : 'Off: nobody can send you a request.'}
      </p>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
    </section>
  );
}

export function MyAppeals() {
  const mine = useLoad<Mine>('/appeals/mine');
  const data = mine.data;
  const asked = data?.offers.filter((offer) => offer.status === 'INVITED' && offer.appeal.state === 'OPEN') ?? [];
  // A donation that waits for the donor's own yes or no comes first.
  const waits = (offer: Mine['offers'][number]) => Number(offer.gave === 'WAITING_FOR_DONOR');
  const others = (data?.offers.filter((offer) => !asked.includes(offer)) ?? []).sort((a, b) => waits(b) - waits(a));

  return (
    <>
      <PageTitle title="My appeals and offers">
        <span className="flex flex-wrap gap-2">
          <ButtonLink to="/appeals" variant="secondary">
            See the public board
          </ButtonLink>
          {data?.canPost && <ButtonLink to="/appeals/new">Post an appeal</ButtonLink>}
        </span>
      </PageTitle>
      {mine.error && <Alert>{mine.error}</Alert>}
      {data && (
        <div className="space-y-10">
          {asked.length > 0 && (
            <section aria-labelledby="asked-title">
              <h2 id="asked-title" className="mb-3 flex items-center gap-2 text-lg font-semibold">
                <Inbox className="h-5 w-5 text-brand-700" aria-hidden="true" />
                Requests sent to you ({asked.length})
              </h2>
              <ul className={`${listClass} border-brand-300`}>
                {asked.map((offer) => (
                  <AppealLine key={offer.appeal.id} appeal={offer.appeal} extra={<p className="mt-1 text-sm font-semibold text-brand-800">{MY_OFFER_WORDS.INVITED}</p>} />
                ))}
              </ul>
            </section>
          )}

          {(data.canPost || data.posted.length > 0) && (
            <section aria-labelledby="posted-title">
              <h2 id="posted-title" className="mb-3 text-lg font-semibold">
                Appeals you posted ({data.posted.length})
              </h2>
              {data.posted.length > 0 ? (
                <ul className={listClass}>
                  {data.posted.map((appeal) => (
                    <AppealLine key={appeal.id} appeal={appeal} />
                  ))}
                </ul>
              ) : (
                <p className="text-slate-700">
                  None yet. If a patient needs blood,{' '}
                  <Link to="/appeals/new" className="font-medium text-blue-800 underline">
                    post an appeal
                  </Link>
                  .
                </p>
              )}
            </section>
          )}

          {data.openToRequests !== null && (
            <section aria-labelledby="offers-title">
              <h2 id="offers-title" className="mb-3 text-lg font-semibold">
                Your offers to donate ({others.length})
              </h2>
              {others.length > 0 ? (
                <ul className={listClass}>
                  {others.map((offer) => (
                    <AppealLine
                      key={offer.appeal.id}
                      appeal={offer.appeal}
                      extra={
                        <p className={`mt-1 text-sm ${offer.gave === 'WAITING_FOR_DONOR' ? 'font-semibold text-brand-800' : 'font-medium text-slate-800'}`}>
                          {(offer.gave && MY_GAVE_WORDS[offer.gave]) ?? MY_OFFER_WORDS[offer.status]}
                        </p>
                      }
                    />
                  ))}
                </ul>
              ) : (
                <p className="text-slate-700">
                  You have not offered yet. See who needs blood on the{' '}
                  <Link to="/appeals" className="font-medium text-blue-800 underline">
                    public board
                  </Link>
                  .
                </p>
              )}
            </section>
          )}

          {data.openToRequests !== null && <DirectRequestSwitch on={data.openToRequests} onChange={(on) => mine.put({ ...data, openToRequests: on })} />}
        </div>
      )}
    </>
  );
}
