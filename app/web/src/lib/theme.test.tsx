// Tests for the light and dark look: which one shows on a first visit, that
// the sun and moon button switches it, that the pick is remembered, and that
// the button is on both the public pages and the signed-in ones.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { donor, fakeApi, renderAt } from '../test-helpers';
import { chooseTheme, currentTheme, startTheme } from './theme';

/** Pretends the device is set to dark or to light. Returns a way to change it later. */
function device(dark: boolean) {
  const listeners: (() => void)[] = [];
  const query = {
    matches: dark,
    addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    removeEventListener: () => undefined,
  };
  vi.stubGlobal('matchMedia', () => query);
  return (nowDark: boolean) => {
    query.matches = nowDark;
    listeners.forEach((listener) => listener());
  };
}

const shown = () => document.documentElement.dataset.theme;

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});
afterEach(() => vi.unstubAllGlobals());

describe('which look shows', () => {
  it('follows a device set to dark on a first visit', () => {
    device(true);
    startTheme();
    expect(shown()).toBe('dark');
    expect(currentTheme()).toBe('dark');
  });

  it('follows a device set to light on a first visit', () => {
    device(false);
    startTheme();
    expect(shown()).toBe('light');
  });

  it('is light when the browser cannot say what the device is set to', () => {
    vi.stubGlobal('matchMedia', undefined);
    startTheme();
    expect(shown()).toBe('light');
  });

  it('keeps the look the person picked, whatever the device says', () => {
    device(true);
    localStorage.setItem('pcbb-theme', 'light');
    startTheme();
    expect(shown()).toBe('light');
  });

  it('ignores a stored value that is neither look', () => {
    device(true);
    localStorage.setItem('pcbb-theme', 'purple');
    startTheme();
    expect(shown()).toBe('dark');
  });

  it('remembers a pick for the next visit', () => {
    device(false);
    startTheme();
    chooseTheme('dark');
    expect(shown()).toBe('dark');
    expect(localStorage.getItem('pcbb-theme')).toBe('dark');
  });

  it('gives the phone the matching colour for the bar above the page', () => {
    const bar = document.createElement('meta');
    bar.name = 'theme-color';
    document.head.append(bar);
    device(false);
    startTheme();
    expect(bar.content).toBe('#b91c1c');
    chooseTheme('dark');
    expect(bar.content).toBe('#0b1120');
    bar.remove();
  });
});

describe('the sun and moon button', () => {
  it('switches to dark and back, and its name says what it will do', async () => {
    device(false);
    startTheme();
    render(<ThemeSwitch />);
    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
    expect(shown()).toBe('dark');
    await userEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    expect(shown()).toBe('light');
    expect(localStorage.getItem('pcbb-theme')).toBe('light');
  });

  it('follows the device when it changes, until the person picks a look', async () => {
    // A fresh copy of the theme code, as when the site is first opened, so
    // that it starts listening to this test's pretend device.
    vi.resetModules();
    const theme = await import('./theme');
    const change = device(false);
    theme.startTheme();
    change(true);
    expect(shown()).toBe('dark');
    theme.chooseTheme('dark');
    change(false);
    expect(shown()).toBe('dark');
  });

  it('is in the bar of the public pages', async () => {
    device(false);
    fakeApi();
    renderAt('/');
    await screen.findByText('1,234');
    expect(screen.getByRole('button', { name: 'Switch to dark mode' })).toBeInTheDocument();
  });

  it('is in the bar of the signed-in pages', async () => {
    device(false);
    fakeApi({ user: donor });
    renderAt('/dashboard');
    expect(await screen.findByRole('button', { name: 'Switch to dark mode' })).toBeInTheDocument();
  });
});
