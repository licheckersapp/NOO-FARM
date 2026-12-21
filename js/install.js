'use strict';
/* Installing the app on a phone or computer.
   - Android, and Chrome or Edge on a computer: the browser offers its own install box. We keep that offer and show it when the person taps Install.
   - iPhone and iPad: Apple gives websites no install button, so we show the two steps (Share, then Add to Home Screen).
   The install card shows once after sign-in, never inside the installed app, and "Not now" hides it for 14 days.
   "Install app" stays in the menu for anyone who wants it later. */

const Install = (() => {
  const SNOOZE_KEY = 'noo-install-snoozed-until', SNOOZE_DAYS = 14;
  let offer = null;   // the browser's saved install offer (Android, desktop Chrome/Edge)

  const installed = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const canInstall = () => !installed() && (!!offer || isIos());
  const snoozed = () => { try { return Number(localStorage.getItem(SNOOZE_KEY) || 0) > Date.now(); } catch { return false; } };
  const snooze = () => { try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 864e5)); } catch { /* private mode: the card simply shows again next time */ } };

  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; if (ui.authed) showCard(); });
  window.addEventListener('appinstalled', () => { offer = null; hideCard(); toast(`${NOO.name} is installed. Open it from your home screen.`, 'ok'); });

  function hideCard() { document.getElementById('install-card')?.remove(); }
  function showCard() {
    if (!canInstall() || snoozed() || document.getElementById('install-card')) return;
    const card = document.createElement('aside');
    card.id = 'install-card'; card.className = 'install-card'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', `Install ${NOO.shortName}`);
    card.innerHTML = `<img src="icons/icon-192.png" alt="" width="44" height="44"><div class="grow"><b>Install ${NOO.shortName} on this ${isIos() ? 'iPhone' : 'device'}</b><small>Opens from the home screen like an app, and still opens with weak signal.</small></div>
      <div class="install-actions"><button class="btn primary sm" data-act="install.go">Install</button><button class="btn ghost sm" data-act="install.later">Not now</button></div>`;
    document.body.appendChild(card);
  }
  /* iPhone steps, with the real Share icon so people recognise it. */
  const SHARE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 00-1 1v8a1 1 0 001 1h14a1 1 0 001-1v-8a1 1 0 00-1-1h-1"/></svg>';
  function iosSteps() {
    openDrawer('Install on iPhone or iPad', `<ol class="install-steps">
      <li>Open this page in <b>Safari</b>.</li>
      <li>Tap the <b>Share</b> button <span class="share-ico">${SHARE}</span> at the bottom of the screen.</li>
      <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>
      <p class="muted small">${NOO.shortName} then opens from your home screen like an app. If you do not see “Add to Home Screen”, update the iPhone to the newest iOS.</p>`);
  }
  async function install() {
    if (installed()) { toast(`${NOO.name} is already installed on this device.`); return; }
    if (offer) {
      hideCard(); snooze();   // whatever they choose in the browser's box, do not ask again for a while
      const used = offer; offer = null;   // the browser allows each offer to be used once
      used.prompt();
      return;
    }
    if (isIos()) { hideCard(); snooze(); iosSteps(); return; }   // they have the steps now; do not ask again for a while
    openDrawer(`Install ${NOO.shortName}`, `<p>Open <b>${esc(location.host)}</b> in <b>Chrome</b> on Android, or Chrome or Edge on a computer, and tap <b>Install</b> when it offers.</p>
      <p class="muted small">In Chrome you can also open the ⋮ menu and choose <b>Add to Home screen</b> or <b>Install app</b>.</p>`);
  }

  Acts['install.go'] = () => install();
  Acts['install.later'] = () => { snooze(); hideCard(); };
  return { showCard, hideCard, canInstall, installed, install };
})();
