// The public list of blood drives: the days on which a PCBB team collects
// blood at a university, a company or a community hall. Anyone may read it.
// Taking a place needs a donor's account.
import { t } from '../lib/i18n';
import { useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import { useAuth } from '../auth';
import { DriveRow } from '../components/drives';
import { OpenTitle } from '../components/OpenPages';
import { Alert, ButtonLink, Select } from '../components/ui';
import { useLoad } from '../lib/hooks';
import { canReadAllDrives, type DriveCounts, type PublicDrives } from '../lib/outreach';

export function Drives() {
  const { user } = useAuth();
  const staff = user ? canReadAllDrives(user.role) : false;
  const list = useLoad<PublicDrives>('/drives/public');
  const counts = useLoad<DriveCounts>(staff ? '/drives/summary' : null);
  const [city, setCity] = useState('');

  const drives = list.data?.items ?? [];
  const cities = [...new Set(drives.map((drive) => drive.city))].sort();
  const shown = city ? drives.filter((drive) => drive.city === city) : drives;
  const rules = list.data?.rules;
  const toDo = counts.data ? counts.data.waiting + counts.data.toClose : 0;

  return (
    <>
      <OpenTitle title={t('Blood drives')} intro={t('A PCBB team comes to a campus, an office or a community hall for a day. Pick a drive near you and take a place.')}>
        {staff && (
          <ButtonLink to="/drives/manage" variant="secondary">
            {toDo > 0 ? t('Manage drives ({n} to do)', { n: toDo }) : t('Manage drives')}
          </ButtonLink>
        )}
        {user && !staff && (
          <ButtonLink to="/drives/mine" variant="secondary">
            {t('My drives')}
          </ButtonLink>
        )}
        <ButtonLink to="/drives/host">
          <CalendarPlus className="h-4 w-4" aria-hidden="true" />
          {t('Host a drive')}
        </ButtonLink>
      </OpenTitle>

      {list.error && <Alert>{list.error}</Alert>}
      {list.data && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="w-full max-w-xs">
              <Select id="drive-city" label={t('City')} value={city} onChange={(event) => setCity(event.target.value)}>
                <option value="">{t('All cities')}</option>
                {cities.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </Select>
            </div>
            <p className="text-sm text-slate-700" role="status">
              {city
                ? shown.length === 1
                  ? t('1 coming drive in {city}.', { city })
                  : t('{n} coming drives in {city}.', { n: shown.length, city })
                : shown.length === 1
                  ? t('1 coming drive.')
                  : t('{n} coming drives.', { n: shown.length })}
            </p>
          </div>

          {shown.length === 0 ? (
            <p className="mt-8 text-slate-700">{city ? t('No drives are planned in {city} right now. You can host one.', { city }) : t('No drives are planned right now. You can host one.')}</p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200" aria-label={t('Coming blood drives')}>
              {shown.map((drive) => (
                <DriveRow key={drive.id} drive={drive} level={2} />
              ))}
            </ul>
          )}

          {rules && (
            <p className="mt-8 max-w-2xl text-slate-700">
              <strong className="font-semibold text-slate-950">{t('Want one at your university or company?')}</strong>{' '}
              {t('Propose a day at least {days} days ahead, with {donors} or more people willing to give. The blood bank answers, brings the team and the beds, and lists your drive here.', {
                days: rules.minDaysAhead,
                donors: rules.minDonors,
              })}
            </p>
          )}
        </>
      )}
    </>
  );
}
