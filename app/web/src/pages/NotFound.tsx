// Shown for an address that does not exist, for example a mistyped link.
// It says what happened and offers the two places a person most likely
// wants, instead of silently sending them somewhere else.
import { useAuth } from '../auth';
import { AuthShell, ButtonLink } from '../components/ui';

export function NotFound() {
  const { user } = useAuth();
  return (
    <AuthShell title="Page not found" subtitle="There is nothing at this address. It may have been mistyped, or the page may have moved.">
      <div className="flex flex-col gap-3">
        <ButtonLink to="/">Go to the home page</ButtonLink>
        {user ? (
          <ButtonLink to="/dashboard" variant="secondary">
            Open your dashboard
          </ButtonLink>
        ) : (
          <ButtonLink to="/login" variant="secondary">
            Sign in
          </ButtonLink>
        )}
      </div>
    </AuthShell>
  );
}
