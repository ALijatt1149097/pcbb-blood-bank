// The frame for screens that are open to everyone and also used by people
// who are signed in: the map and the blood drives.
//
// A visitor gets them inside the public site (the bar with "Sign in"). A
// signed-in person gets them inside the app, with the app's menu, so they do
// not seem to have left it. The screen itself is the same.
import { t } from '../lib/i18n';
import { Suspense, type ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth';
import { useDocumentTitle } from '../lib/hooks';
import { Container } from './home/parts';
import { PublicShell } from './home/PublicShell';
import { Layout } from './Layout';

const Loading = () => <p className="p-8 text-center text-slate-600">{t('Loading…')}</p>;

export function OpenPages() {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  // Wait until it is known who is there, so the frame does not change under the reader.
  if (loading) return <Loading />;
  if (user) return <Layout />;
  return (
    <PublicShell page={pathname.startsWith('/map') ? 'map' : 'drives'}>
      <Container className="py-10 sm:py-14">
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </Container>
    </PublicShell>
  );
}

/**
 * The heading of one of these screens: large on the public site, the usual
 * size inside the app. It also names the browser tab.
 */
export function OpenTitle({ title, intro, tabTitle, children }: { title: string; intro?: ReactNode; tabTitle?: string; children?: ReactNode }) {
  useDocumentTitle(tabTitle ?? title);
  const { user } = useAuth();
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="max-w-2xl">
        <h1 className={user ? 'text-2xl font-bold' : 'text-balance font-display text-4xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-5xl'}>
          {title}
        </h1>
        {intro && <p className={user ? 'mt-2 text-slate-700' : 'mt-4 text-lg leading-relaxed text-slate-700'}>{intro}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
