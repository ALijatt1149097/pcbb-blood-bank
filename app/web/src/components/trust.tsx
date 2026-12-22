// Trust marks and the share picture for a public appeal.
//
//   CheckedBadge   "Checked by the blood bank", shown to everyone
//   CheckControl   the blood bank's button that gives or takes back that mark
//   SharePicture   the picture of the appeal that travels with its link
//
// See app/api/src/routes/share.ts for the server side.
import { bags } from '../lib/format';
import { t } from '../lib/i18n';
import { useState } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { api, errorMessage } from '../api';
import type { Appeal } from '../lib/appeals';
import { Alert, Button } from './ui';

/** The green mark for an appeal the blood bank's staff confirmed with the hospital. Shows nothing otherwise. */
export function CheckedBadge({ appeal }: { appeal: Pick<Appeal, 'checkedByBank'> }) {
  if (!appeal.checkedByBank) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-green-800">
      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
      {t('Checked by the blood bank')}
    </span>
  );
}

/**
 * For blood bank staff: mark the appeal as checked, or take the mark back.
 * `onChange` is called after the server agreed, so the page can load the appeal again.
 */
export function CheckControl({ appeal, onChange }: { appeal: Pick<Appeal, 'id' | 'checkedByBank'>; onChange: (checked: boolean) => void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function set(checked: boolean) {
    setBusy(true);
    setError('');
    try {
      await api(`/appeals/${appeal.id}/${checked ? 'check' : 'uncheck'}`, { method: 'POST' });
      await onChange(checked);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-5 border-t border-slate-200 pt-5">
      <h3 className="font-semibold text-slate-950">{t('Checked by the blood bank')}</h3>
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
      {appeal.checkedByBank ? (
        <>
          <p className="mt-1 text-sm text-slate-700">{t('This appeal carries the green “Checked by the blood bank” mark, on its page and on its share picture.')}</p>
          <Button variant="secondary" className="mt-3" disabled={busy} onClick={() => void set(false)}>
            {busy ? t('Saving…') : t('Take the mark back')}
          </Button>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-slate-700">{t('Phone the hospital first. Give the mark only when the hospital confirms that this patient needs this blood.')}</p>
          <Button variant="secondary" className="mt-3" disabled={busy} onClick={() => void set(true)}>
            {busy ? t('Saving…') : t('Mark as checked')}
          </Button>
        </>
      )}
    </div>
  );
}

type Pictured = Pick<Appeal, 'id' | 'bloodGroup' | 'unitsStillNeeded' | 'hospitalName' | 'city' | 'checkedByBank' | 'state'>;

/**
 * The address of an appeal's share picture. A browser may keep the picture
 * for a few minutes, so the address changes when what is drawn on it does
 * (the server ignores the part after the question mark).
 */
export const cardLink = (appeal: Pick<Pictured, 'id' | 'unitsStillNeeded' | 'checkedByBank' | 'state'>): string =>
  `/api/share/appeals/${appeal.id}/card.png?v=${appeal.state.toLowerCase()}-${appeal.unitsStillNeeded}-${appeal.checkedByBank ? 'checked' : 'plain'}`;

/**
 * The picture of the appeal, small, with a way to save it. The same picture
 * appears by itself in WhatsApp when the link is pasted there. It holds only
 * what the public page holds.
 */
export function SharePicture({ appeal }: { appeal: Pictured }) {
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  return (
    <figure className="mt-4">
      <img
        src={cardLink(appeal)}
        width={1200}
        height={630}
        loading="lazy"
        onError={() => setBroken(true)}
        alt={t('Share picture: {group} blood needed, {bags} at {hospital}, {city}. It says this is a demo system.', { group: appeal.bloodGroup, bags: bags(appeal.unitsStillNeeded), hospital: appeal.hospitalName, city: appeal.city })}
        className="h-auto w-full rounded-lg border border-slate-200"
      />
      <figcaption className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-slate-700">
        <span>{t('WhatsApp shows this picture with the link.')}</span>
        <a href={cardLink(appeal)} download={`pcbb-${appeal.bloodGroup}-blood-needed.png`} className="inline-flex min-h-11 items-center gap-1.5 font-medium text-blue-800 underline">
          <Download className="h-4 w-4" aria-hidden="true" />
          {t('Save the picture')}
        </a>
      </figcaption>
    </figure>
  );
}
