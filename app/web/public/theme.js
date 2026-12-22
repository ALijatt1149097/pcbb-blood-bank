// Chooses the light or the dark look before the page is drawn, so a person
// who uses the dark look never sees a white flash first.
//
// The choice is: what the person picked with the sun and moon button (kept
// in this browser), or else what their device is set to.
//
// This is a small separate file, not a script written into index.html,
// because the site's security policy only runs scripts that are files on
// this site. The same rules are in src/lib/theme.ts, which takes over once
// the app has started.
(function () {
  var theme;
  try {
    theme = localStorage.getItem('pcbb-theme');
  } catch (blocked) {
    // Storage is switched off in this browser. Follow the device.
  }
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.dataset.theme = theme;
  // The colour a phone gives the bar above the page.
  var bar = document.querySelector('meta[name="theme-color"]');
  if (bar) bar.setAttribute('content', theme === 'dark' ? '#0b1120' : '#b91c1c');
})();
