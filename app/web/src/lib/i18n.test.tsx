// Checks on the two languages: the Urdu word list is complete, the switch
// works and is remembered, and a screen that is not translated yet stays
// wholly in English.
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, renderAt } from '../test-helpers';
import { contentLanguage, currentLang, isUrduReady, noteScreen, rich, setLang, t, tc } from './i18n';
import { UR } from './i18n-ur';
import { serverText } from './serverWords';

// Every source file of the app, as text, so the words given to t() can be read out of them.
const sources = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** The English words a file hands to t(), tc(), rich() or msg(). */
function wordsIn(source: string): string[] {
  const found: string[] = [];
  for (const call of source.matchAll(/\b(?:t|tc|rich|msg)\(/g)) {
    // Read the first argument: up to the first comma or closing bracket that is not inside quotes or brackets.
    let depth = 0;
    let quote = '';
    let text = '';
    for (let i = call.index + call[0].length; i < source.length; i++) {
      const c = source[i];
      if (quote) {
        if (c === '\\') {
          text += c + source[++i];
          continue;
        }
        if (c === quote) quote = '';
      } else if (c === "'" || c === '"' || c === '`') quote = c;
      else if (c === '(' || c === '{' || c === '[') depth++;
      else if (c === ')' || c === '}' || c === ']') {
        if (depth === 0) break;
        depth--;
      } else if (c === ',' && depth === 0) break;
      text += c;
    }
    for (const literal of text.matchAll(/'((?:[^'\\]|\\.)*)'/g)) found.push(literal[1].replace(/\\'/g, "'"));
  }
  return found;
}

const placeholders = (text: string) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();

describe('the Urdu word list', () => {
  const used = new Map<string, string>();
  for (const [file, source] of Object.entries(sources)) {
    if (/\.test\.|i18n-ur|test-helpers/.test(file)) continue;
    for (const words of wordsIn(source)) if (/[A-Za-z]{2}/.test(words) && !used.has(words)) used.set(words, file);
  }

  it('finds the words the screens use', () => {
    expect(used.size).toBeGreaterThan(300);
    expect(used.has('Sign in')).toBe(true);
    expect(used.has('Become a donor')).toBe(true);
  });

  it('has Urdu for every piece of text a translated screen shows', () => {
    const missing = [...used].filter(([words]) => !(words in UR)).map(([words, file]) => `${file}: ${words}`);
    expect(missing).toEqual([]);
  });

  it('keeps every {placeholder} in the Urdu', () => {
    const broken = Object.entries(UR)
      .filter(([english, urdu]) => placeholders(english).join() !== placeholders(urdu).join())
      .map(([english]) => english);
    expect(broken).toEqual([]);
  });

  it('really is Urdu: every entry with words in it has Urdu letters', () => {
    const latinOnly = Object.entries(UR)
      .filter(([english, urdu]) => /[a-z]{3}/.test(english) && !/[\u0600-\u06FF]/.test(urdu))
      .map(([english]) => english);
    expect(latinOnly).toEqual([]);
  });
});

describe('switching language', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await setLang('en');
    fakeApi();
  });
  afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    await setLang('en');
    window.localStorage.clear();
  });

  it('starts in English, left to right', async () => {
    renderAt('/');
    expect(await screen.findByRole('heading', { level: 1, name: /Every drop/ })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
  });

  it('turns the home page into Urdu, right to left, and remembers the choice', async () => {
    renderAt('/');
    await userEvent.click(await screen.findByRole('button', { name: /اردو/ }));
    expect(await screen.findByRole('heading', { level: 1, name: /ہر قطرے کا/ })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('ur');
    expect(document.documentElement.dir).toBe('rtl');
    expect(window.localStorage.getItem('pcbb-language')).toBe('ur');
    expect(screen.getAllByRole('link', { name: 'عطیہ دہندہ بنیں' }).length).toBeGreaterThan(0);
    expect(document.title).toContain('پاکستان سنٹرل بلڈ بینک');
    // The page's own content is not held back in English.
    expect(document.getElementById('main')).not.toHaveAttribute('lang');
  });

  it('switches back to English with the same button', async () => {
    renderAt('/login');
    await userEvent.click(await screen.findByRole('button', { name: /اردو/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'سائن اِن' })).toBeInTheDocument();
    expect(screen.getByLabelText('پاس ورڈ')).toHaveAttribute('dir', 'ltr');
    await userEvent.click(screen.getByRole('button', { name: /English/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('ltr');
    expect(window.localStorage.getItem('pcbb-language')).toBe('en');
  });

  it('keeps what was typed in a form when the language changes', async () => {
    renderAt('/login');
    const email = await screen.findByLabelText('Login ID (your email)');
    await userEvent.type(email, 'sara@example.com');
    await userEvent.click(screen.getByRole('button', { name: /اردو/ }));
    await waitFor(() => expect(screen.getByLabelText('لاگ اِن آئی ڈی (آپ کی ای میل)')).toHaveValue('sara@example.com'));
  });

  it('shows the sign-up form and its mistakes in Urdu', async () => {
    await setLang('ur');
    renderAt('/register');
    expect(await screen.findByRole('heading', { level: 1, name: 'اکاؤنٹ بنائیں' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'آگے بڑھیں' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('اپنے شناختی کارڈ کے پورے 13 ہندسے لکھیں');
  });

  it('shows the admin control panel and the activity log in Urdu', async () => {
    fakeApi({ user: { id: 's1', email: 'staff@example.com', fullName: 'Bilal Ahmed', role: 'AUDITOR', hospital: null, nadraVerified: true } });
    await setLang('ur');
    renderAt('/activity');
    const main = await screen.findByRole('main');
    expect(await screen.findByRole('heading', { level: 1, name: 'سرگرمیوں کا ریکارڈ' })).toBeInTheDocument();
    expect(main).not.toHaveAttribute('lang', 'en');
    expect(screen.queryByText('یہ صفحہ فی الحال انگریزی میں ہے۔ اردو جلد آ رہی ہے۔')).toBeNull();
  });

  it('keeps a screen added later wholly in English until it is put in the list', async () => {
    // Every screen is in Urdu now, so the example is an address that does not exist yet.
    await setLang('ur');
    noteScreen('/a-screen-added-later', 'BANK_STAFF');
    expect(contentLanguage()).toEqual({ lang: 'en', dir: 'ltr' });
    // Its own words, and anything shared that it draws, stay English. The frame is in Urdu all the same.
    expect(t('Sign in')).toBe('Sign in');
    expect(tc('Sign in')).toBe('سائن اِن');
    noteScreen('/', null);
    expect(contentLanguage()).toEqual({});
    expect(t('Sign in')).toBe('سائن اِن');
  });

  it('shows "Page not found" in Urdu', async () => {
    await setLang('ur');
    renderAt('/no-such-page');
    expect(await screen.findByRole('heading', { level: 1, name: 'صفحہ نہیں ملا' })).toBeInTheDocument();
  });
});

describe('the helpers', () => {
  afterEach(async () => {
    await setLang('en');
  });

  it('fills in values, and falls back to English for words without Urdu', async () => {
    expect(t('Welcome, {name}', { name: 'Sara' })).toBe('Welcome, Sara');
    await setLang('ur');
    expect(currentLang()).toBe('ur');
    expect(tc('Welcome, {name}', { name: 'Sara' })).toBe('خوش آمدید، Sara');
    expect(tc('Words nobody has translated')).toBe('Words nobody has translated');
  });

  it('puts a link where the Urdu sentence wants it', async () => {
    await setLang('ur');
    const { container } = (await import('@testing-library/react')).render(<p>{rich('You are signed in as {name}.', { name: <strong>Sara</strong> })}</p>);
    expect(container.textContent).toBe('آپ Sara کے نام سے سائن اِن ہیں۔');
    expect(container.querySelector('strong')).toHaveTextContent('Sara');
  });

  it('shows a sentence from the server in Urdu, also one with a changing part', async () => {
    expect(serverText('Donor not found')).toBe('Donor not found');
    await setLang('ur');
    noteScreen('/', null);
    expect(serverText('Donor not found')).toBe('عطیہ دہندہ نہیں ملا');
    expect(serverText('Blood can be requested up to 30 days ahead')).toBe('خون زیادہ سے زیادہ \u206630\u2069 دن پہلے مانگا جا سکتا ہے');
    expect(serverText('PCBB: O- blood is needed urgently at City General Hospital, Lahore. Your blood group can help. If you are well and can give blood today, please answer in your PCBB account or come to the blood bank. Thank you.')).toContain('خون فوری درکار ہے');
    // A sentence nobody has translated comes back as it is.
    expect(serverText('A sentence added to the server later')).toBe('A sentence added to the server later');
  });

  it('knows which screens have Urdu', () => {
    expect(isUrduReady('/')).toBe(true);
    expect(isUrduReady('/login/')).toBe(true);
    expect(isUrduReady('/dashboard', 'DONOR')).toBe(true);
    expect(isUrduReady('/dashboard', 'BANK_STAFF')).toBe(true);
    expect(isUrduReady('/donors/abc', 'BANK_STAFF')).toBe(true);
    expect(isUrduReady('/stock', 'BANK_STAFF')).toBe(true);
    expect(isUrduReady('/forecast', 'BANK_STAFF')).toBe(true);
    expect(isUrduReady('/alerts/new', 'BANK_STAFF')).toBe(true);
    expect(isUrduReady('/activity', 'AUDITOR')).toBe(true);
    expect(isUrduReady('/admin/accounts/abc', 'SUPER_ADMIN')).toBe(true);
    expect(isUrduReady('/a-screen-added-later', 'BANK_STAFF')).toBe(false);
  });
});
