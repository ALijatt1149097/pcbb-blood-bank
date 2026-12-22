// Shown for an address that does not exist, for example a mistyped link.
// It says what happened and offers the two places a person most likely
// wants, instead of silently sending them somewhere else.
import { noteScreenIsReady, t } from '../lib/i18n';
import { useAuth } from '../auth';
import { AuthShell, ButtonLink } from '../components/ui';

export function NotFound() {
  const { user } = useAuth();
  noteScreenIsReady();
  return (
    <AuthShell title={t('Page not found')} subtitle={t('There is nothing at this address. It may have been mistyped, or the page may have moved.')}>
      <div className="flex flex-col gap-3">
        <ButtonLink to="/">{t('Go to the home page')}</ButtonLink>
        {user ? (
          <ButtonLink to="/dashboard" variant="secondary">
            {t('Open your dashboard')}
          </ButtonLink>
        ) : (
          <ButtonLink to="/login" variant="secondary">
            {t('Sign in')}
          </ButtonLink>
        )}
      </div>
    </AuthShell>
  );
}
