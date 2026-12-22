// Where a friend's invite link leads: /invite/K7QM2XPD.
//
// It says what the invitation is and what happens next, then sends the
// visitor to create an account. The code waits in this browser meanwhile
// and is handed in once they are signed in. The page never says who sent
// the invite: the server does not tell, because a link can travel far.
import { msg, t } from '../lib/i18n';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Container } from '../components/home/parts';
import { PublicShell } from '../components/home/PublicShell';
import { Alert, Button, ButtonLink } from '../components/ui';
import { keepInvite, readInviteCode, type InviteInfo } from '../lib/community';
import { useDocumentTitle, useLoad } from '../lib/hooks';

const STEPS = [
  { title: msg('Create your account'), text: msg('With your CNIC card, an email address and a mobile number. It takes a few minutes.') },
  { title: msg('Give blood'), text: msg('At the blood bank. Staff check your health on the day.') },
  { title: msg('You both earn points'), text: msg('You and your friend each get points when you give blood for the first time.') },
];

export function InviteLanding() {
  useDocumentTitle(t('You are invited to give blood'));
  const { user } = useAuth();
  const navigate = useNavigate();
  const code = readInviteCode(useParams().code ?? '');
  const check = useLoad<{ valid: boolean; code: string }>(code ? `/invites/${code}` : null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const broken = !code || Boolean(check.error);
  const isDonor = user?.role === 'DONOR';

  function start() {
    if (code && !broken) keepInvite(code);
    navigate('/register');
  }

  // Someone who already has a donor account can use the invite straight away, if their account is new enough.
  async function useNow() {
    if (!code) return;
    setBusy(true);
    setResult(null);
    try {
      await api<InviteInfo>('/community/invite/accept', { method: 'POST', body: { code } });
      setResult({ ok: true, text: t('Done. You joined through this invite. You and your friend each earn points when you first give blood.') });
    } catch (e) {
      setResult({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <PublicShell page="other">
      <section aria-labelledby="invite-title" className="hero-backdrop relative isolate overflow-hidden">
        <div className="hero-dots pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
        <Container className="py-14 sm:py-20">
          <p className="text-sm font-semibold uppercase tracking-widest text-brand-700">{t('An invitation')}</p>
          <h1 id="invite-title" className="mt-2 max-w-3xl text-balance font-display text-4xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-5xl">
            {broken ? t('This invite link does not work') : t('A friend invited you to give blood')}
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-700">
            {broken
              ? t('The link may have been cut short when it was copied. You can still join, and add your friend’s code afterwards under Community.')
              : t('Giving blood takes about an hour and can save a life. Join through this invite and you both earn points when you first give blood.')}
          </p>

          {!broken && (
            <ol className="mt-10 grid max-w-4xl grid-cols-1 gap-8 sm:grid-cols-3">
              {STEPS.map((step, index) => (
                <li key={step.title}>
                  <span className="font-display text-3xl font-extrabold text-brand-700" aria-hidden="true">
                    {index + 1}
                  </span>
                  <h2 className="mt-1 text-lg font-semibold text-slate-950">{t(step.title)}</h2>
                  <p className="mt-1 text-slate-700">{t(step.text)}</p>
                </li>
              ))}
            </ol>
          )}

          <div className="mt-10 max-w-xl space-y-4">
            {result && <Alert kind={result.ok ? 'success' : 'error'}>{result.text}</Alert>}
            {!user && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <Button type="button" onClick={start} disabled={!broken && !check.data} className="min-h-12 px-6 text-base">
                  {broken ? t('Create an account') : t('Create my account')}
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </Button>
                <p className="text-slate-700">
                  {t('Already a donor?')}{' '}
                  <Link to="/login" className="font-medium text-blue-800 underline">
                    {t('Sign in')}
                  </Link>
                </p>
              </div>
            )}
            {user && isDonor && !broken && !result?.ok && (
              <Button type="button" onClick={useNow} disabled={busy || !check.data} className="min-h-12 px-6 text-base">
                {busy ? t('Checking…') : t('Use this invite')}
              </Button>
            )}
            {user && (!isDonor || broken || result?.ok) && (
              <ButtonLink to={isDonor ? '/community' : '/dashboard'} variant={result?.ok ? 'primary' : 'secondary'} size="lg">
                {isDonor ? t('Open Community') : t('Open your dashboard')}
              </ButtonLink>
            )}
            {user && !isDonor && <p className="text-slate-700">{t('Invites are for donor accounts. You are signed in with a staff account.')}</p>}
          </div>
        </Container>
      </section>
    </PublicShell>
  );
}
