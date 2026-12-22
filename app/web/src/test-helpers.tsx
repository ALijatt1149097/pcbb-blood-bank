// Shared by the tests of the public pages: a stand-in for the API, and a way
// to draw the app at an address.
import { render } from '@testing-library/react';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';
import { expect, vi } from 'vitest';
import type { User } from './api';
import { App } from './App';
import { AuthProvider } from './auth';

export const summary = {
  donors: 1234,
  donations: 5678,
  hospitals: 3,
  rules: { minAge: 18, maxAge: 65, daysBetweenDonations: 84, minHemoglobin: 12.5, usualVolumeMl: 450 },
  countedAt: '2026-12-22T00:00:00.000Z',
};
export const donor: User = { id: 'u1', email: 'sara@example.com', fullName: 'Sara Malik', role: 'DONOR', hospital: null, nadraVerified: true };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Stands in for the API. `user` is who is signed in; `summaryWorks` false
 * means the totals cannot be loaded. Returns the list of addresses that were
 * asked for, so a test can check what was (and was not) sent.
 */
export function fakeApi({ user = null, summaryWorks = true }: { user?: User | null; summaryWorks?: boolean } = {}) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = String(input);
    calls.push(path);
    if (path === '/api/auth/session') return json({ user });
    if (path === '/api/public/summary') return summaryWorks ? json(summary) : json({ error: 'Something went wrong on the server' }, 500);
    return json({ error: 'Not found' }, 404);
  });
  return calls;
}

/** Draws the whole app as if the browser had opened `path`. */
export function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

/** Fails with a readable list if axe finds an accessibility fault in what was drawn. */
export async function expectNoAxeFaults(container: Element) {
  const results = await axe.run(container, {
    // Colour contrast needs a real browser to measure. It is checked there
    // (see docs/hci/HOME-PAGE.md), not in this stand-in.
    rules: { 'color-contrast': { enabled: false } },
  });
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
}

/** Fails if the headings skip a level (an h2 followed by an h4), or if there is not exactly one h1. */
export function expectHeadingsInOrder(headings: HTMLElement[]) {
  const levels = headings.map((h) => Number(h.tagName.slice(1)));
  expect(levels.filter((l) => l === 1)).toHaveLength(1);
  levels.reduce((previous, level) => {
    expect(level - previous, `a jump from h${previous} to h${level}`).toBeLessThanOrEqual(1);
    return level;
  }, 0);
}
