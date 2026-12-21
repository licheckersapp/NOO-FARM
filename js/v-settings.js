'use strict';
/* Settings: your own account, how the app looks on this device, and keeping the app up to date.
   Text size is a choice for this phone or computer only, so it is kept on the device, not in the database. */

const TEXT_SIZES = [['normal', 'Normal', 1], ['large', 'Large', 1.12], ['xlarge', 'Extra large', 1.25]];
const TEXT_KEY = 'noo-text-size';
function savedTextSize() { try { return localStorage.getItem(TEXT_KEY) || 'normal'; } catch { return 'normal'; } }
function applyTextSize(k) {
  const s = TEXT_SIZES.find(x => x[0] === k) || TEXT_SIZES[0];
  document.documentElement.style.zoom = s[2] === 1 ? '' : String(s[2]);
}
applyTextSize(savedTextSize());

/* The version is the name of the saved copy the offline helper (sw.js) keeps, e.g. noo-v8. */
async function appVersion() {
  try { return (await caches.keys()).find(k => /^noo-v\d+$/.test(k))?.replace('noo-v', 'Version ') || 'Not saved for offline use yet'; }
  catch { return 'Unknown'; }
}

Views.settings = () => {
  const m = me(), size = savedTextSize();
  setTimeout(async () => { const el = $('#app-version'); if (el) el.textContent = await appVersion(); }, 0);
  return `${pageHead('Settings', 'Your account, how the app looks on this device, and updates.')}
  <div class="settings">
  <section class="card"><h3>My account</h3>
    <div class="acct-head">${avatar(m.id, 48)}<div><b>${esc(m.name)}</b><br>${badge(ROLES[m.role].label, isTop(m.role) ? 'acc' : 'mute')}</div></div>
    <dl class="facts"><dt>Email</dt><dd>${esc(m.email)}</dd><dt>Phone</dt><dd>${esc(m.phone || '—')}</dd><dt>Smartphone</dt><dd>${m.smartphone ? 'Yes' : 'No'}</dd></dl>
    <p class="muted small">${esc(ROLES[m.role].blurb)}${isTop(m.role) ? '' : ' Only the owner or a manager can change your role.'}</p>
    <div class="card-actions">${btn(`${ico('edit', 16)} Edit my details`, 'ppl.edit', { id: m.id }, 'ghost')}</div></section>

  <section class="card"><h3>Language</h3>
    <p class="muted small">On this device only. Luganda covers the menus and main buttons for now, and is a draft until a Luganda speaker checks it.</p>
    <div class="seg" role="radiogroup" aria-label="Language">${Object.entries(LANGS).map(([k, l]) => `<button role="radio" aria-checked="${k === lang}" class="${k === lang ? 'on' : ''}" data-act="set.lang" data-k="${k}">${esc(l)}</button>`).join('')}</div></section>

  <section class="card"><h3>Text size</h3>
    <p class="muted small">Makes all writing and buttons bigger on this device only.</p>
    <div class="seg" role="radiogroup" aria-label="Text size">${TEXT_SIZES.map(([k, label]) => `<button role="radio" aria-checked="${k === size}" class="${k === size ? 'on' : ''}" data-act="set.text" data-k="${k}">${label}</button>`).join('')}</div></section>

  <section class="card"><h3>Reminders</h3>
    <p class="muted small">Every morning at 6:00 the farm sends reminders to the bell (and marks them for SMS for people without a smartphone):</p>
    <ul class="plain small"><li><b>Health jobs</b> (deworming, spraying, vaccines): the day before, on the day, the day after, then weekly while late. They go to the people ticked on each job.</li>
    <li><b>Jobs</b>: on the day to the person; when late, also to whoever gave the job.</li>
    <li><b>Medicine and stock that expire</b>: to the owner side two weeks and one week before, and on the day.</li></ul></section>

  <section class="card"><h3>Downloads and backup</h3>
    <p class="muted small">Download any records as Excel, PDF or CSV for a period. The backup is everything you may see, one sheet per list, in one Excel file: keep it somewhere safe.</p>
    <div class="card-actions">${btn(`${ico('download', 16)} Download records`, 'dl.open', {}, 'ghost')}${btn(`${ico('download', 16)} Full backup (Excel)`, 'dl.backup', {}, 'ghost')}</div></section>

  <section class="card"><h3>This device</h3>
    <dl class="facts"><dt>App</dt><dd id="app-version">…</dd><dt>Installed</dt><dd>${Install.installed() ? 'Yes, opened from the home screen' : 'No, running in the browser'}</dd></dl>
    <div class="card-actions">${Install.installed() ? '' : btn(`${ico('phone', 16)} Install app`, 'install.go', {}, 'ghost')}${btn(`${ico('check', 16)} Check for updates`, 'set.update', {}, 'ghost')}${btn(`${ico('phone', 16)} Get the app on other devices`, 'install.all', {}, 'ghost')}</div></section>

  <section class="card"><h3>Sign out</h3>
    <p class="muted small">Do this on a phone that other people use. Your records stay safe on the farm's account.</p>
    <div class="card-actions">${btn(`${ico('logout', 16)} Sign out`, 'app.signout', {}, 'danger')}</div></section>
  </div>`;
};

Acts['set.text'] = d => {
  try { localStorage.setItem(TEXT_KEY, d.k); } catch { /* private mode: the choice lasts until the app is closed */ }
  applyTextSize(d.k); render();
};

/* Ask the server for a newer app. The offline helper installs it at once, so a reload shows it. */
Acts['set.update'] = async () => {
  const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
  if (!reg) { toast('Updates come automatically in this browser. Reload the page to get the newest version.'); return; }
  toast('Checking for updates…');
  try {
    await reg.update();
    const next = reg.installing || reg.waiting;
    if (!next) { toast('You have the newest version.', 'ok'); return; }
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    toast('Updating. The app will reload in a moment.');
  } catch { toast('Could not check. Are you online?', 'bad'); }
};

Acts['set.lang'] = d => { setLang(d.k); buildShell(); render(); };
