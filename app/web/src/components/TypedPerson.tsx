// The three extra questions of the sign-up forms on a site that runs with
// open sign-up: full name, gender and city.
//
// Where the ID service checks every new person, these come from its record
// and are not asked. Where it does not (see `idCheck` in the API's
// config.ts), the person types them and the account is made from that.
import { t } from '../lib/i18n';
import { Field, Select } from './ui';

export interface TypedPerson {
  fullName: string;
  gender: string;
  city: string;
}

export const NO_PERSON: TypedPerson = { fullName: '', gender: '', city: '' };

// The cities PCBB knows the position of (app/api/src/lib/cities.ts), so
// that "donors nearby" works for the person from the first day.
const CITIES = [
  'Abbottabad', 'Bahawalpur', 'Faisalabad', 'Gujranwala', 'Gujrat', 'Hyderabad', 'Islamabad', 'Karachi', 'Lahore',
  'Mardan', 'Multan', 'Peshawar', 'Quetta', 'Rawalpindi', 'Sargodha', 'Sialkot', 'Sukkur',
];

/** What is still missing, as a sentence for the person, or '' when complete. */
export function typedPersonProblem(person: TypedPerson): string {
  if (person.fullName.trim().length < 3) return t('Enter your full name, as printed on your card');
  if (!person.gender) return t('Choose male or female');
  if (!person.city) return t('Choose your city');
  return '';
}

export function TypedPersonFields({ value, onChange }: { value: TypedPerson; onChange: (next: TypedPerson) => void }) {
  const set = (name: keyof TypedPerson) => (e: { target: { value: string } }) => onChange({ ...value, [name]: e.target.value });
  return (
    <>
      <Field
        id="fullName"
        label={t('Full name')}
        hint={t('As printed on your card.')}
        autoComplete="name"
        maxLength={80}
        value={value.fullName}
        onChange={set('fullName')}
      />
      <Select id="gender" label={t('Gender')} value={value.gender} onChange={set('gender')}>
        <option value="">{t('Choose…')}</option>
        <option value="M">{t('Male')}</option>
        <option value="F">{t('Female')}</option>
      </Select>
      <Select id="city" label={t('City')} hint={t('Where you live now. It is used to find requests near you.')} value={value.city} onChange={set('city')}>
        <option value="">{t('Choose…')}</option>
        {CITIES.map((city) => (
          <option key={city} dir="ltr">
            {city}
          </option>
        ))}
      </Select>
    </>
  );
}
