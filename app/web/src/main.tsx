import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AuthProvider } from './auth';
// The typefaces, kept with the app so no other website is contacted. The
// Urdu one (Noto Nastaliq Urdu) is only downloaded by the browser when a
// page actually shows Urdu.
import '@fontsource-variable/figtree/wght.css';
import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource-variable/noto-nastaliq-urdu/wght.css';
import './index.css';
import { startLanguage } from './lib/i18n';
import './theme-dark.css';
import { startTheme } from './lib/theme';

startTheme();

// The language chosen last time is brought back before anything is drawn,
// so an Urdu reader never sees the page flash in English first.
void startLanguage().then(() =>
  createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* startTransition keeps the current screen in view while the next one is fetched, instead of flashing "Loading". */}
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
  ),
);
