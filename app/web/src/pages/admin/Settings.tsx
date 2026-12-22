// Admin > Site settings: the two things an admin can change on the live site
// without a new version being deployed. An announcement at the top of every
// page, and whether visitors may create new accounts.
import { t } from '../../lib/i18n';
import { ltr } from '../../lib/compatibility';
import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api';
import { AdminNav, TextArea } from '../../components/admin';
import { AnnouncementBar } from '../../components/SiteNotice';
import { Alert, Button, Card, PageTitle } from '../../components/ui';
import type { AdminSettings, Tone } from '../../lib/admin';
import { formatDateTime } from '../../lib/format';
import { useLoad } from '../../lib/hooks';
import { refreshSite } from '../../lib/site';

/** "Last changed by Asma Admin on 22 Dec 2026, 14:05", or that it never was. */
function Changed({ entry }: { entry: AdminSettings['history']['announcement'] }) {
  return (
    <p className="text-sm text-slate-600">
      {!entry
        ? t('Never changed: this is how PCBB starts out.')
        : entry.updatedBy
          ? t('Last changed by {name} on {when}.', { name: ltr(entry.updatedBy), when: formatDateTime(entry.updatedAt) })
          : t('Last changed on {when}.', { when: formatDateTime(entry.updatedAt) })}
    </p>
  );
}

/** One choice in a group where exactly one is picked. */
function Choice({ name, value, current, onChange, title, children }: {
  name: string; value: string; current: string; onChange: (value: string) => void; title: string; children: string;
}) {
  return (
    <label className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 ${current === value ? 'border-slate-900 bg-slate-50' : 'border-slate-300'}`}>
      <input type="radio" name={name} value={value} checked={current === value} onChange={() => onChange(value)} className="mt-1 h-5 w-5" />
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="block text-sm text-slate-700">{children}</span>
      </span>
    </label>
  );
}

/** Saving state for one of the two forms. */
function useSave() {
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(send: () => Promise<unknown>, done: string, after: () => void) {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await send();
      setMessage(done);
      after();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return { error, message, busy, save };
}

export function AdminSettingsPage() {
  const settings = useLoad<AdminSettings>('/admin/settings');
  const [announcement, setAnnouncement] = useState({ enabled: false, text: '', tone: 'INFO' as Tone });
  const [registration, setRegistration] = useState({ open: true, message: '' });
  const notice = useSave();
  const signUp = useSave();

  const data = settings.data;
  useEffect(() => {
    if (data) {
      setAnnouncement(data.announcement);
      setRegistration(data.registration);
    }
  }, [data]);

  /** After a save: load the settings again, and let every open screen show the change. */
  function saved() {
    settings.reload();
    refreshSite();
  }

  function saveAnnouncement(event: FormEvent) {
    event.preventDefault();
    const body = { ...announcement, text: announcement.text.trim() };
    notice.save(
      () => api('/admin/settings/announcement', { method: 'PUT', body }),
      body.enabled ? t('Saved. The announcement is now at the top of every page.') : t('Saved. No announcement is showing.'),
      saved,
    );
  }

  function saveRegistration(event: FormEvent) {
    event.preventDefault();
    const body = { ...registration, message: registration.message.trim() };
    signUp.save(
      () => api('/admin/settings/registration', { method: 'PUT', body }),
      body.open ? t('Saved. Visitors can create accounts.') : t('Saved. Nobody new can create an account until you open sign-up again.'),
      saved,
    );
  }

  const limit = data?.limits.textLength ?? 240;

  return (
    <>
      <PageTitle title={t('Site settings')} />
      <AdminNav />
      <p className="-mt-2 mb-5 max-w-3xl text-slate-700">
        {t('These take effect on the live site as soon as you save. No new version has to be deployed, and each change is written to the activity log with your name.')}
      </p>
      {settings.error && <Alert>{settings.error}</Alert>}
      {data && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title={t('Announcement')}>
            <form onSubmit={saveAnnouncement} className="space-y-4" noValidate>
              <p className="text-sm text-slate-700">{t('A short message at the top of every page, for visitors and signed-in people alike.')}</p>
              {notice.error && <Alert>{notice.error}</Alert>}
              {notice.message && <Alert kind="success">{notice.message}</Alert>}
              <TextArea
                id="announcement"
                label={t('Message')}
                hint={t('Plain words. Links and formatting are shown as typed.')}
                maxLength={limit}
                value={announcement.text}
                onChange={(e) => setAnnouncement({ ...announcement, text: e.target.value })}
              />
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-800">{t('How it looks')}</legend>
                <Choice name="tone" value="INFO" current={announcement.tone} onChange={(tone) => setAnnouncement({ ...announcement, tone: tone as Tone })} title={t('Notice')}>
                  {t('Blue. For news, opening hours, a blood drive.')}
                </Choice>
                <Choice name="tone" value="URGENT" current={announcement.tone} onChange={(tone) => setAnnouncement({ ...announcement, tone: tone as Tone })} title={t('Urgent')}>
                  {t('Red. For a shortage or anything people must not miss.')}
                </Choice>
              </fieldset>
              {announcement.text.trim() && (
                <div>
                  <p className="mb-1 text-sm font-medium text-slate-800">{t('Preview')}</p>
                  <div className="overflow-hidden rounded-lg">
                    <AnnouncementBar announcement={{ text: announcement.text.trim(), tone: announcement.tone }} />
                  </div>
                </div>
              )}
              <label className="flex min-h-11 items-start gap-3">
                <input
                  type="checkbox"
                  checked={announcement.enabled}
                  onChange={(e) => setAnnouncement({ ...announcement, enabled: e.target.checked })}
                  className="mt-1 h-5 w-5"
                />
                <span>
                  <span className="block font-semibold">{t('Show this announcement on the site')}</span>
                  <span className="block text-sm text-slate-700">{t('Untick to take it down. The words are kept for next time.')}</span>
                </span>
              </label>
              <Button type="submit" disabled={notice.busy}>
                {notice.busy ? t('Saving…') : t('Save announcement')}
              </Button>
              <Changed entry={data.history.announcement} />
            </form>
          </Card>

          <Card title={t('New accounts')}>
            <form onSubmit={saveRegistration} className="space-y-4" noValidate>
              <p className="text-sm text-slate-700">
                {t('Whether visitors may create an account. People who already have one can always sign in.')}
              </p>
              {signUp.error && <Alert>{signUp.error}</Alert>}
              {signUp.message && <Alert kind="success">{signUp.message}</Alert>}
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-800">{t('Sign-up')}</legend>
                <Choice name="signup" value="open" current={registration.open ? 'open' : 'paused'} onChange={() => setRegistration({ ...registration, open: true })} title={t('Open')}>
                  {t('Anyone whose CNIC the ID service confirms can create an account.')}
                </Choice>
                <Choice name="signup" value="paused" current={registration.open ? 'open' : 'paused'} onChange={() => setRegistration({ ...registration, open: false })} title={t('Paused')}>
                  {t('Nobody new can sign up. Use it during maintenance, or while a wave of fake sign-ups is dealt with.')}
                </Choice>
              </fieldset>
              {!registration.open && (
                <TextArea
                  id="pausedMessage"
                  label={t('What visitors are told while it is paused')}
                  hint={t('Leave it empty for the standard message.')}
                  maxLength={limit}
                  value={registration.message}
                  onChange={(e) => setRegistration({ ...registration, message: e.target.value })}
                />
              )}
              <Button type="submit" disabled={signUp.busy}>
                {signUp.busy ? t('Saving…') : t('Save sign-up setting')}
              </Button>
              <Changed entry={data.history.registration} />
            </form>
          </Card>
        </div>
      )}
    </>
  );
}
