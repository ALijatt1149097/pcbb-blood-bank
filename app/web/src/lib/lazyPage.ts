// Loads a screen's code only when the screen is first opened.
//
// A visitor to the home page then downloads the home page, not the donor
// register and every other signed-in screen along with it.
import { lazy, type ComponentType } from 'react';

const RELOADED = 'pcbb.reloaded-for-new-version';

/**
 * Wraps a screen so its code is fetched on first use.
 *
 * One thing can go wrong: the app was updated while this tab was open, so
 * the file this tab asks for no longer exists on the server. Reloading the
 * page picks up the new version, and the person stays on the same address.
 * It is tried once only, so a broken connection cannot cause a reload loop.
 */
export function lazyPage<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  return lazy(async () => {
    try {
      const page = await load();
      sessionStorage.removeItem(RELOADED);
      return { default: page };
    } catch (error) {
      if (sessionStorage.getItem(RELOADED)) throw error;
      sessionStorage.setItem(RELOADED, '1');
      window.location.reload();
      return new Promise<never>(() => undefined); // wait for the reload
    }
  });
}
