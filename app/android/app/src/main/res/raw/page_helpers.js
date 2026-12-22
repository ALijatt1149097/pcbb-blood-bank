// Runs inside every PCBB page shown in the Android app, before the page's own
// scripts. It gives the pages two things a web page inside an app does not
// have, without the website needing to know about the app:
//
//   1. "Download as a file" for files the page makes itself (for example the
//      recovery code). The app shows Android's "save as" screen.
//   2. navigator.share, the standard way for a web page to open the phone's
//      share sheet.
//
//   3. It tells the app whether the page shows its light or its dark look, so
//      the app can colour the area around the page (the status bar) to match.
//
// The page can only send a short message to the app (window.PCBBApp). The app
// checks every message (PageRequests.kt) and the person confirms each action.
(function () {
  'use strict';
  if (window.__pcbbAppHelpers || !window.PCBBApp) return;
  window.__pcbbAppHelpers = true;

  var MAX_BYTES = 5 * 1024 * 1024;

  function send(message) {
    window.PCBBApp.postMessage(JSON.stringify(message));
  }

  // ---- 1. Files made by the page ----------------------------------------
  // A page makes a file by wrapping its content in a "blob", asking the
  // browser for a temporary blob: address, and clicking a link to it. Inside
  // an app nothing would happen. So: remember each blob by its address, and
  // when such a link is clicked, hand the content to the app instead.
  var blobs = new Map();
  var createObjectURL = URL.createObjectURL.bind(URL);
  var revokeObjectURL = URL.revokeObjectURL.bind(URL);

  URL.createObjectURL = function (thing) {
    var url = createObjectURL(thing);
    if (thing instanceof Blob) blobs.set(url, thing);
    return url;
  };
  URL.revokeObjectURL = function (url) {
    revokeObjectURL(url);
    // Pages often cancel the address straight after the click. Keep our note
    // a little longer, then forget it so memory is not used up.
    setTimeout(function () { blobs.delete(url); }, 60000);
  };

  function isMadeFile(link) {
    return !!link && link.hasAttribute('download') && String(link.href).indexOf('blob:') === 0;
  }

  function saveThroughApp(link) {
    var blob = blobs.get(link.href);
    if (!blob || blob.size > MAX_BYTES) return false;
    var reader = new FileReader();
    reader.onload = function () {
      var encoded = String(reader.result);
      send({
        type: 'save',
        name: link.download || 'pcbb-file',
        mime: blob.type || 'application/octet-stream',
        data: encoded.slice(encoded.indexOf(',') + 1),
      });
    };
    reader.readAsDataURL(blob);
    return true;
  }

  // A link clicked by code (the usual way).
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (isMadeFile(this) && saveThroughApp(this)) return;
    return click.apply(this, arguments);
  };
  // A link on the page clicked by the person.
  document.addEventListener('click', function (event) {
    var target = event.target;
    var link = target && target.closest ? target.closest('a[download]') : null;
    if (isMadeFile(link) && saveThroughApp(link)) event.preventDefault();
  }, true);

  // ---- 2. The share sheet -----------------------------------------------
  if (!navigator.share) {
    navigator.canShare = function (data) {
      return !!data && !data.files && !!(data.url || data.text || data.title);
    };
    navigator.share = function (data) {
      if (!navigator.canShare(data)) return Promise.reject(new TypeError('Nothing the app can share'));
      send({
        type: 'share',
        title: String(data.title || ''),
        text: String(data.text || ''),
        url: data.url ? new URL(data.url, location.href).href : '',
      });
      return Promise.resolve();
    };
  }

  // ---- 3. Light or dark ---------------------------------------------------
  // The site writes its look on the page as <html data-theme="dark">. Tell
  // the app now, and again whenever it changes (the sun and moon button, or
  // the phone switching to dark in the evening).
  function tellLook() {
    var look = document.documentElement && document.documentElement.getAttribute('data-theme');
    if (look === 'dark' || look === 'light') send({ type: 'theme', dark: look === 'dark' });
  }
  function watchLook() {
    new MutationObserver(tellLook).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    tellLook();
  }
  if (document.documentElement) watchLook();
  else document.addEventListener('DOMContentLoaded', watchLook);
})();
