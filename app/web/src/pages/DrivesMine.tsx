// The drives this person is part of: those they have a place at, and those
// they offered to host.
import { t } from '../lib/i18n';
import { DriveChip, DriveRow, SignupChip } from '../components/drives';
import { Alert, ButtonLink, PageTitle } from '../components/ui';
import { useLoad } from '../lib/hooks';
import type { MyDrives } from '../lib/outreach';

export function DrivesMine() {
  const { data, error } = useLoad<MyDrives>('/drives/mine');
  return (
    <>
      <PageTitle title={t('My drives')}>
        <div className="flex flex-wrap gap-2">
          <ButtonLink to="/drives" variant="secondary">
            {t('Find a drive')}
          </ButtonLink>
          <ButtonLink to="/drives/host">{t('Host a drive')}</ButtonLink>
        </div>
      </PageTitle>
      {error && <Alert>{error}</Alert>}
      {data && (
        <div className="space-y-10">
          {data.hasDonorRecord && (
            <section aria-labelledby="my-places">
              <h2 id="my-places" className="text-lg font-semibold">
                {t('Your places')}
              </h2>
              {data.signups.length === 0 ? (
                <p className="mt-2 text-slate-700">{t('You have not signed up for a drive yet.')}</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
                  {data.signups.map((drive) => (
                    <DriveRow key={drive.id} drive={drive} aside={drive.status === 'CANCELLED' ? <DriveChip drive={drive} /> : <SignupChip status={drive.signup.status} />} />
                  ))}
                </ul>
              )}
            </section>
          )}

          <section aria-labelledby="my-hosting">
            <h2 id="my-hosting" className="text-lg font-semibold">
              {t('Drives you proposed')}
            </h2>
            {data.hosting.length === 0 ? (
              <p className="mt-2 text-slate-700">{t('You have not proposed a drive. Any university, company or group can host one.')}</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
                {data.hosting.map((drive) => (
                  <DriveRow
                    key={drive.id}
                    drive={drive}
                    aside={
                      <>
                        <DriveChip drive={drive} />
                        {drive.capacity !== null && (
                          <span className="text-sm text-slate-700">
                            {t('{n} of {limit} places taken', { n: drive.signedUp, limit: drive.capacity })}
                          </span>
                        )}
                      </>
                    }
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}
