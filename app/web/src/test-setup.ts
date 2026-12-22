// Runs before every test file.
import '@testing-library/jest-dom/vitest'; // adds checks such as toBeVisible()
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { forgetSite } from './lib/site';

// Take each drawn screen down again, so tests cannot see one another's.
// The site settings are asked for once and then kept, so forget them too:
// each test starts as a freshly opened browser would.
afterEach(() => {
  cleanup();
  forgetSite();
});

// jsdom cannot scroll. The app asks to when the address changes, so give it
// stand-ins that do nothing.
window.scrollTo = () => undefined;
Element.prototype.scrollIntoView = () => undefined;

// jsdom has no drawing surface. The accessibility checker asks for one and
// copes without it, so answer "none" quietly instead of printing a warning.
HTMLCanvasElement.prototype.getContext = () => null;
