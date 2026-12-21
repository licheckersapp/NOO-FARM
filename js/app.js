'use strict';
/* App shell: sign-in, navigation, search and notifications. */

const NAV = [
  ['home', 'Home', 'home'], ['livestock', 'Livestock', 'paw'], ['health', 'Health calendar', 'calendar'], ['production', 'Production', 'drop'],
  ['money', 'Money', 'coins', () => can('see_finance')], ['people', 'People', 'users'], ['tasks', 'Jobs', 'check'], ['equipment', 'Equipment', 'box'],
  ['library', 'Photos and documents', 'image'], ['map', 'Farm map', 'map'], ['checks', 'Checklists', 'list'], ['chat', 'Chat', 'chat'], ['audit', 'Audit trail', 'shield', () => can('see_audit')],
  ['settings', 'Settings', 'gear'],
];
const TABS = ['home', 'livestock', 'tasks', 'chat'];
const allowed = id => { const n = NAV.find(x => x[0] === id); return !!n && (!n[3] || n[3]()); };
const navItems = () => NAV.filter(n => !n[3] || n[3]()).map(([id, label, icon, f]) => [id, t(label), icon, f]);

function navBadge(id) {
  const m = me();
  if (id === 'money') return can('approve_finance') ? S.ledger.filter(e => e.status === 'pending').length : S.ledger.filter(e => e.status === 'queried' && e.by === m.id).length;
  if (id === 'tasks') return (can('verify_tasks') ? S.tasks.filter(t => t.status === 'review' && t.submittedBy !== m.id).length : 0) + S.tasks.filter(t => t.assignee === m.id && t.status === 'todo' && t.due <= today()).length;
  if (id === 'chat') return sum(myChannels(), c => unread(c.id));
  if (id === 'people') return S.payments.filter(p => p.worker === m.id && p.status === 'recorded').length + (can('manage_people') ? pendingJoins().length : 0);
  if (id === 'health') return S.schedules.filter(s => dueState(s) === 'overdue').length;
  return 0;
}

/* ---------- navigation ---------- */
function go(view, patch) {
  if (patch) Object.entries(patch).forEach(([k, v]) => { ui[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...ui[k], ...v } : v; });
  if (ui.view !== view) endPick();
  ui.view = view; closeOverlay(); render(); window.scrollTo(0, 0);
}
Acts.nav = d => go(d.view);

function openTarget(t) {
  if (!t || !t.view) return;
  if (t.ch) { ui.chat.ch = t.ch; ui.chat.pane = 'thread'; ui.chat.reply = null; ui.chat.picker = null; }
  if (t.sec) ui.section = t.sec;
  if (t.tab && t.view === 'livestock') ui.livTab = t.tab;
  if (t.tab && t.view === 'people') ui.peopleTab = t.tab;
  go(t.view);
  if (!t.open) return;
  if (t.view === 'money') openFinance(t.open);
  else if (t.view === 'tasks') openTask(t.open);
  else if (t.view === 'equipment') openItem(t.open);
  else if (t.view === 'checks') Acts['checks.run']({ id: t.open });
  else if (t.view === 'people') (t.tab === 'pay' ? openPayment(t.open) : openPerson(t.open));
}

/* ---------- shell ---------- */
function buildShell() {
  const m = me();
  $('#app').innerHTML = `<div class="shell">
  <aside class="side">${brandMark()}<nav id="nav" aria-label="Main"></nav>
    <div class="side-foot"><button class="who-foot" data-act="app.me">${avatar(m.id, 30)}<span><b>${esc(m.name)}</b><br><small class="muted">${esc(ROLES[m.role].label)}</small></span></button></div></aside>
  <div class="main-wrap"><header class="topbar"><button class="icon-btn menu" data-act="app.more" aria-label="Menu">${ico('menu')}</button>
    <div class="search"><span class="s-ico">${ico('search', 18)}</span><input id="search-input" type="search" placeholder="Search animals, money, people, jobs…  ( / )" autocomplete="off" aria-label="Search everything"><div id="search-pop" class="search-pop" hidden></div></div>
    <button class="icon-btn s-toggle" data-act="search.open" aria-label="Search">${ico('search')}</button>
    <button class="outbox-chip" id="outbox-chip" data-act="outbox.open" hidden></button>
    <button class="icon-btn bell" data-act="app.bell" aria-label="Notifications">${ico('bell')}<b class="pip" id="bell-pip" hidden></b></button>
    <button class="me-chip" data-act="app.me" aria-label="Account">${avatar(m.id, 34)}</button></header>
  <div id="offline-bar" class="offline-bar" role="status" hidden></div><main id="main" tabindex="-1"></main></div><div id="fab-slot"></div><nav class="bottom-tabs" id="tabs" aria-label="Quick"></nav></div>`;
}
function updateChrome() {
  $('#nav').innerHTML = navItems().map(([id, label, icon]) => { const n = navBadge(id); return `<button class="nav-item ${ui.view === id ? 'on' : ''}" data-act="nav" data-view="${id}" ${ui.view === id ? 'aria-current="page"' : ''}>${ico(icon)}<span>${esc(label)}</span>${n ? `<b class="pip">${n}</b>` : ''}</button>`; }).join('');
  $('#tabs').innerHTML = TABS.filter(allowed).map(id => { const n = NAV.find(x => x[0] === id); const c = navBadge(id); return `<button class="${ui.view === id ? 'on' : ''}" data-act="nav" data-view="${id}">${ico(n[2], 22)}<span>${esc(t(n[1]).split(' ')[0])}</span>${c ? `<b class="pip">${c}</b>` : ''}</button>`; }).join('') + `<button class="${TABS.includes(ui.view) ? '' : 'on'}" data-act="app.more">${ico('more', 22)}<span>${t('More')}</span></button>`;
  const unreadN = S.notes.filter(n => n.to === S.meId && !n.read).length;
  const pip = $('#bell-pip'); pip.hidden = !unreadN; pip.textContent = unreadN;
  /* No signal: say so, and say what still works. Entries kept on the phone show as a count to tap. */
  $('#fab-slot').innerHTML = ui.view === 'chat' || ui.pick ? '' : quickFab();   // the + button: not over the chat box or the select bar
  const waiting = Outbox.count(), chip = $('#outbox-chip'), bar = $('#offline-bar');
  chip.hidden = !waiting;
  chip.className = `outbox-chip ${Outbox.problems() ? 'bad' : ''}`;
  chip.innerHTML = `${ico('clock', 16)}<span>${waiting} to send</span>`;
  chip.setAttribute('aria-label', `${waiting} ${plural(waiting, 'entry', 'entries')} waiting to send`);
  bar.hidden = !ui.offline;
  bar.innerHTML = `${ico('alert', 16)}<span><b>No signal.</b> ${S.loadedAt ? `Showing the farm as it was at ${esc(fmtStamp(S.loadedAt))}. ` : ''}New entries are kept on this phone and sent when you are back online.</span>`;
}
function render() {
  if (!ui.authed) { renderLogin(); return; }
  if (!$('#main')) buildShell();
  if (!allowed(ui.view)) ui.view = 'home';
  updateChrome();
  $('#main').innerHTML = Views[ui.view]();
  labelTables($('#main'));
  document.title = `${t(NAV.find(n => n[0] === ui.view)[1])} · ${NOO.shortName}`;
  if (ui.view === 'home') animateCounters($('#main'));
  if (ui.view === 'production' && ui.prodTab === 'calc') calcUpdate();
  if (ui.view === 'chat') { const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight; }
  if (ui.view === 'map') drawFarmMap();
  AppHistory.sync();
}

const installItem = () => (Install.installed() ? '' : `<li><button data-act="install.go">${ico('phone')}<span>Install app on this device</span></button></li>`);
Acts['app.more'] = () => openDrawer(t('Menu'), `<ul class="menu-list">${navItems().map(([id, label, icon]) => `<li><button data-act="nav" data-view="${id}">${ico(icon)}<span>${esc(label)}</span>${navBadge(id) ? `<b class="pip">${navBadge(id)}</b>` : ''}</button></li>`).join('')}${installItem()}</ul>`);
Acts['app.signout'] = () => {
  const n = Outbox.count();
  if (!n) { closeOverlay(); signOut(); return; }
  confirmBox({ title: `${n} ${plural(n, 'entry', 'entries')} not sent yet`, text: 'They stay on this phone and are sent the next time you sign in here. Sign out anyway?', confirm: 'Sign out',
    onYes: async () => { closeOverlay(); await signOut(); return true; } });
};
/* The saved copy of the farm leaves the phone with the person. */
async function signOut() { await Snapshot.clear(); await sb.auth.signOut(); }
Acts['app.me'] = () => {
  const m = me();
  openDrawer(m.name, `<p>${badge(ROLES[m.role].label, isTop(m.role) ? 'acc' : 'mute')}</p><p class="muted">${esc(ROLES[m.role].blurb)}</p><dl class="facts"><dt>Email</dt><dd>${esc(m.email)}</dd><dt>Phone</dt><dd>${esc(m.phone || '—')}</dd></dl>
  <div class="drawer-actions">${Install.installed() ? '' : btn(`${ico('phone', 16)} Install app`, 'install.go', {}, 'ghost')}${btn(`${ico('edit', 16)} My details`, 'ppl.edit', { id: m.id }, 'ghost')}${btn(`${ico('gear', 16)} Settings`, 'nav', { view: 'settings' }, 'ghost')}${btn(`${ico('logout', 16)} Sign out`, 'app.signout', {}, 'ghost')}</div>`);
};

/* ---------- notifications ---------- */
/* Opening the list marks everything read. Notices can be cleared from the list: tick some, or clear them all.
   A cleared notice is only hidden from this person's list; it is kept. */
let notesTicking = false;
function bellHtml(mine) {
  if (!mine.length) return empty('No notifications', 'New jobs, payments and checks show up here.');
  return `<div class="notes-tools">${notesTicking
    ? `${btn('Clear ticked', 'note.clear', {}, 'primary sm')}${btn('Done', 'note.tick', {}, 'ghost sm')}`
    : `${btn(`${ico('check', 14)} Select`, 'note.tick', {}, 'ghost sm')}${btn('Clear all', 'note.clearAll', {}, 'ghost sm')}`}</div>
  <ul class="notes">${mine.map(n => notesTicking
    ? `<li><label class="note-tick"><input type="checkbox" name="note" value="${n.id}"><span>${esc(n.text)}</span><small class="muted">${esc(fmtStamp(n.ts))}</small></label></li>`
    : `<li><button class="${n.read ? '' : 'unread'}" data-act="note.go" data-id="${n.id}"><span>${esc(n.text)}</span><small class="muted">${esc(fmtStamp(n.ts))}</small></button></li>`).join('')}</ul>`;
}
const myNotes = () => S.notes.filter(n => n.to === S.meId).slice(0, 60);
Acts['app.bell'] = () => {
  notesTicking = false;
  const mine = myNotes();
  openDrawer('Notifications', bellHtml(mine));
  if (mine.some(n => !n.read)) {
    mine.forEach(n => { n.read = true; }); updateChrome();
    sb.rpc('mark_notifications_read', { p_ids: null }).then(({ error }) => { if (error) console.warn(error.message); });
  }
};
const redrawBell = () => { const b = $('.drawer .drawer-body'); if (b) b.innerHTML = bellHtml(myNotes()); };
Acts['note.tick'] = () => { notesTicking = !notesTicking; redrawBell(); };
async function clearNotes(ids) {
  if (!ids.length) { toast('Tick the notices to clear.'); return; }
  const { error } = await sb.rpc('clear_notifications', { p_ids: ids });
  if (error) { toast(plainError(error), 'bad'); return; }
  await reload(); notesTicking = false; redrawBell(); updateChrome();
  toast(`${ids.length} ${plural(ids.length, 'notice')} cleared.`, 'ok');
}
Acts['note.clear'] = () => clearNotes($$('.drawer input[name="note"]:checked').map(i => i.value));
Acts['note.clearAll'] = () => confirmBox({ title: 'Clear all notifications?', text: 'Your list will be empty. Nothing on the farm changes.', confirm: 'Clear all',
  onYes: async () => { const ids = myNotes().map(n => n.id); closeOverlay(); await clearNotes(ids); return true; } });
Acts['note.go'] = d => { const n = S.notes.find(x => x.id === d.id); closeOverlay(); openTarget(n?.go); };

/* ---------- search ---------- */
let searchHits = [];
function buildIndex() {
  const items = [], add = (type, title, sub, run, extra = '') => items.push({ type, title, sub, run, hay: `${title} ${sub} ${extra}`.toLowerCase() });
  S.sections.forEach(sec => {
    add('Livestock', `${sec.icon} ${sec.name}`, `${sectionTotal(sec)} animals`, () => { ui.section = sec.id; go('livestock'); });
    sec.cats.forEach(c => add('Livestock', `${c.name} (${sec.name})`, `${catCount(c)} now`, () => { ui.section = sec.id; go('livestock'); }));
  });
  S.animals.filter(a => a.status !== 'cancelled').forEach(a => add('Animal', tagLabel(a), `${findCat(a.cat)?.cat.name || ''} · ${ANIMAL_STATUS[a.status][0]}`, () => { ui.section = a.sec; openAnimal(a.id); }, `${a.marks} ${a.breed}`));
  S.events.forEach(e => {
    const f = findCat(e.cat), tab = e.type === 'sale' && e.status !== 'voided' && canSeeSale(e) ? 'sold' : 'events';
    const price = tab === 'sold' && e.price ? `${ugx(e.price)} · ` : '';
    add(tab === 'sold' ? 'Sold animal' : 'Livestock event', `${EVENT_TYPES[e.type].label}: ${e.qty} ${f.cat.name}`, `${fmtDay(e.date)} · ${price}${tab === 'sold' ? e.buyer || '' : e.note}`, () => { ui.section = f.sec.id; ui.livTab = tab; go('livestock'); }, `${f.sec.name} ${e.note} ${tab === 'sold' ? `${e.buyer || ''} sale` : ''}`);
  });
  S.sick.forEach(s => add('Sick animal', `${sickTitle(s)}: ${s.problem}`, s.treatment, () => { ui.section = s.sec; ui.livTab = 'sick'; go('livestock'); }, `${s.signs || ''} ${sectionById(s.sec)?.name || ''}`));
  S.reports.forEach(r => add('Daily report', `${sectionById(r.sec).name}, ${fmtLong(r.date)}`, `${r.comments} ${r.treatments}`, () => { ui.section = r.sec; ui.livTab = 'reports'; go('livestock'); }));
  S.schedules.forEach(s => add('Health', s.name, `${fmtDay(s.next)} · ${s.product}`, () => go('health')));
  S.plots.forEach(p => add('Land', `${p.name}: ${p.use}`, `${p.acres} acres · ${p.status}`, () => { ui.prodTab = 'land'; go('production'); }));
  S.products.forEach(p => add('Price', `${p.name}: ${ugx(p.price)} per ${p.unit}`, 'Production', () => { ui.prodTab = 'milk'; go('production'); }));
  if (can('see_finance')) S.ledger.forEach(e => add('Money', `${e.cat}: ${e.desc}`, `${ugx(e.amount)} · ${fmtDay(e.date)}`, () => { go('money', { fin: { period: 'all', cat: 'all', type: 'all', status: 'all' } }); openFinance(e.id); }, e.txId));
  S.payments.filter(p => can('see_payroll') || p.worker === S.meId).forEach(p => add('Payment', `${nameOf(p.worker)}: ${p.period}`, `${ugx(p.amount)} · ${fmtDay(p.paidOn)}`, () => { go('people', { peopleTab: 'pay' }); openPayment(p.id); }, p.txId));
  S.users.forEach(u => add('Person', u.name, ROLES[u.role].label, () => { go('people', { peopleTab: 'team' }); openPerson(u.id); }, `${u.phone} ${u.email}`));
  S.tasks.forEach(t => add('Job', t.title, `${nameOf(t.assignee)} · due ${fmtDay(t.due)}`, () => { go('tasks'); openTask(t.id); }, t.notes));
  S.inventory.forEach(i => add('Equipment', i.name, `${i.counted} of ${i.expected} ${i.unit} · ${i.location}`, () => { ui.invCat = 'all'; go('equipment'); openItem(i.id); }));
  visibleDocs().forEach(d => add('Document', d.title, `${d.cat} · ${fmtLong(isoDay(d.ts))}`, () => { go('library'); openDoc(d.id); }, d.note));
  myChannels().forEach(c => S.messages.filter(x => x.ch === c.id).forEach(x => add('Chat', x.text.slice(0, 80), `${firstName(x.by)} in ${c.dm ? 'a private chat' : c.name}`, () => { ui.chat.ch = c.id; go('chat'); })));
  return items;
}
function runSearch(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), pop = $('#search-pop');
  if (!words.length) { pop.hidden = true; searchHits = []; return; }
  const hits = buildIndex().filter(i => words.every(w => i.hay.includes(w))).map(i => ({ ...i, score: words.reduce((a, w) => a + (i.title.toLowerCase().includes(w) ? 2 : 1), 0) })).sort((a, b) => b.score - a.score);
  const counts = {}; searchHits = hits.filter(h => (counts[h.type] = (counts[h.type] || 0) + 1) <= 4).slice(0, 24);
  pop.hidden = false;
  pop.innerHTML = searchHits.length ? searchHits.map((h, i) => `<button data-act="search.go" data-i="${i}"><span class="tag">${esc(h.type)}</span><span class="grow"><b>${esc(h.title)}</b><br><small class="muted">${esc(h.sub)}</small></span></button>`).join('') : `<p class="muted pad">Nothing found for “${esc(q)}”.</p>`;
}
document.addEventListener('input', e => { if (e.target.id === 'search-input') runSearch(e.target.value); });
document.addEventListener('keydown', e => {
  if (e.target.id === 'search-input') { if (e.key === 'Enter' && searchHits[0]) { e.preventDefault(); Acts['search.go']({ i: 0 }); } if (e.key === 'Escape') { e.target.value = ''; runSearch(''); e.target.blur(); } return; }
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && ui.authed) { e.preventDefault(); Acts['search.open'](); }
  if (e.key === 'Escape') closeOverlay();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('tr.click[data-act]')) { e.preventDefault(); e.target.click(); }
});
document.addEventListener('click', e => { if (!e.target.closest('.search') && !e.target.closest('[data-act="search.open"]')) { const p = $('#search-pop'); if (p) p.hidden = true; } });
Acts['search.open'] = () => { const i = $('#search-input'); if (!i) return; $('.topbar').classList.add('searching'); i.focus(); if (i.value) runSearch(i.value); };
Acts['search.go'] = d => { const h = searchHits[+d.i]; if (!h) return; const i = $('#search-input'); if (i) { i.value = ''; i.blur(); } $('#search-pop').hidden = true; $('.topbar')?.classList.remove('searching'); h.run(); };
document.addEventListener('focusout', e => { if (e.target.id === 'search-input') setTimeout(() => $('.topbar')?.classList.remove('searching'), 250); });

/* ---------- sign-in: Google, or email and password with a confirmed email. Invite only. ---------- */
const appUrl = () => location.origin + location.pathname;
/* The name as a wordmark: OON, with the marigold dot in the second O, and "The Village Farm" under it. */
const brandMark = (big = false) => `<div class="brand ${big ? 'big' : ''}" aria-label="${esc(NOO.name)}"><span class="wm" aria-hidden="true"><span class="o">O</span><span class="o o2">O</span>N</span><small aria-hidden="true">The Village Farm</small></div>`;

function renderLogin() {
  const a = ui.auth, step = a.step, err = a.error ? `<p class="form-error" role="alert">${esc(a.error)}</p>` : '';
  const back = `<button class="link back" data-act="auth.step" data-k="choose">← Back to sign in</button>`;
  let inner = '';
  if (step === 'loading') inner = `<h2>Opening your farm…</h2><p class="muted">Loading the latest records.</p>`;
  if (step === 'choose') inner = `<h2>Sign in to your farm</h2><button class="btn google" data-act="auth.google">${ico('lock', 18)} Continue with Google <small>no password</small></button>
    ${NOO.passwordSignIn ? `<div class="or"><span>or use your email</span></div>
    <form data-auth="signin">${field('Email', inp('email', { type: 'email', required: true, value: a.email || '' }))}${field('Password', inp('password', { type: 'password', required: true }))}${err}<button class="btn primary wide-btn">Sign in</button></form>
    <p class="links"><button class="link" data-act="auth.step" data-k="forgot">Forgot password?</button><button class="link" data-act="auth.step" data-k="signup">First time? Set a password</button></p>` : err}
    <p class="muted small">${ico('shield', 14)} New here? Sign in with Google and the owner will approve you. Nobody sees farm records until then.</p>`;
  if (step === 'signup') inner = `${back}<h2>Set your password</h2><p class="muted small">Use the email the owner invited. We will send you a link to confirm it is yours.</p><form data-auth="signup">${field('Email', inp('email', { type: 'email', required: true, value: a.email || '' }))}${field('Password (8 or more characters)', inp('password', { type: 'password', required: true }))}${field('Type it again', inp('again', { type: 'password', required: true }))}${err}<button class="btn primary wide-btn">Create my sign-in</button></form>`;
  if (step === 'confirm') inner = `${back}<h2>Check your email</h2><p>We sent a link to <b>${esc(a.email)}</b>. Open it on this phone to confirm your email, then you are in.</p><p class="muted small">No email after a few minutes? Look in Spam, or go back and try again.</p>`;
  if (step === 'forgot') inner = `${back}<h2>Reset your password</h2><form data-auth="forgot">${field('Email', inp('email', { type: 'email', required: true, value: a.email || '' }))}${err}<button class="btn primary wide-btn">Send reset link</button></form>`;
  if (step === 'sent') inner = `${back}<h2>Check your email</h2><p>If <b>${esc(a.email)}</b> belongs to the farm, a reset link is on its way. Open it on this phone.</p>`;
  if (step === 'reset') inner = `<h2>Choose a new password</h2><form data-auth="reset">${field('New password', inp('password', { type: 'password', required: true }))}${field('Type it again', inp('again', { type: 'password', required: true }))}${err}<button class="btn primary wide-btn">Save password</button></form>`;
  if (step === 'waiting') inner = `<h2>Waiting for approval</h2><p>You asked to join the farm as <b>${esc(a.email)}</b>. The owner has been told, and will add you to the team.</p><p class="muted small">You will get in as soon as they approve you. This page checks again whenever you come back to it.</p><button class="btn primary wide-btn" data-act="auth.retry">Check again</button><button class="btn ghost wide-btn" data-act="app.signout">Use another account</button>`;
  if (step === 'declined') inner = `<h2>Not accepted</h2><p>The farm did not accept the request from <b>${esc(a.email)}</b>. If you think this is a mistake, please speak to the owner.</p><button class="btn primary wide-btn" data-act="app.signout">Sign out</button>`;
  if (step === 'uninvited') inner = `<h2>Not on the farm yet</h2><p><b>${esc(a.email)}</b> was not invited. Ask the farm owner to add this exact email, then sign in again.</p><button class="btn primary wide-btn" data-act="app.signout">Sign out</button>`;
  if (step === 'removed') inner = `<h2>Access removed</h2><p>This account was removed from the farm. If you think this is a mistake, please speak to the owner.</p><button class="btn primary wide-btn" data-act="app.signout">Sign out</button>`;
  if (step === 'details') { const m = me(); inner = `<h2>Confirm your details</h2><p class="muted">Welcome to the farm. Please check your name and phone. Everyone on the farm sees them in jobs, payments and chat.</p>
    <form data-auth="details">${field('Your full name', inp('name', { value: m.name === m.email.split('@')[0] ? '' : m.name, required: true, ph: 'First and last name' }))}${field('Your phone number', inp('phone', { type: 'tel', value: m.phone || '', required: true, ph: '+256 7XX XXX XXX' }), 'Used for SMS if you do not use a smartphone.')}
    ${check('smartphone', 'I use a smartphone', m.smartphone)}${err}<button class="btn primary wide-btn">Save and continue</button></form><p class="links"><button class="link" data-act="app.signout">Not you? Sign out</button></p>`; }
  if (step === 'error') inner = `<h2>Could not open the farm</h2><p>${esc(a.error || '')}</p><button class="btn primary wide-btn" data-act="auth.retry">Try again</button>`;
  $('#app').innerHTML = `<div class="login"><div class="login-art" aria-hidden="true"><div class="giant">OON</div><div class="glass g1"><b>Livestock</b><small>counted from records</small></div><div class="glass g2"><b>Milk</b><small>litres and money</small></div><div class="glass g3"><b>Proof</b><small>photo-checked work</small></div></div>
  <main class="login-card">${brandMark(true)}${inner}</main></div>`;
}
Acts['auth.step'] = d => { ui.auth = { step: d.k, email: ui.auth.email }; renderLogin(); };
Acts['auth.retry'] = () => boot();
Acts['auth.google'] = async () => {
  /* replace(), not a normal jump: the sign-in page is not left behind for the back button to return to */
  const { data, error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appUrl(), skipBrowserRedirect: true } });
  if (error) { ui.auth = { step: 'choose', error: plainError(error) }; renderLogin(); return; }
  location.replace(data.url);
};
const AUTH_ERRORS = [
  [/Invalid login credentials/i, 'Email or password is not right. If you always use Google, tap “Continue with Google”.'],
  [/Email not confirmed/i, 'Please open the link we emailed you to confirm your email first.'],
  [/already registered|already been registered/i, 'This email already has a password. Sign in, or use “Forgot password?”.'],
  [/rate limit|too many/i, 'Too many tries. Please wait a few minutes and try again.'],
];
const authMessage = err => (AUTH_ERRORS.find(([re]) => re.test(err?.message || '')) || [null, plainError(err)])[1];
document.addEventListener('submit', async e => {
  const kind = e.target.dataset?.auth; if (!kind) return;
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target).entries()), email = (f.email || '').trim().toLowerCase();
  const fail = msg => { ui.auth = { ...ui.auth, email: email || ui.auth.email, error: msg }; renderLogin(); };
  const button = $('button.primary', e.target); if (button) button.disabled = true;
  if (kind === 'signin') {
    const { error } = await sb.auth.signInWithPassword({ email, password: f.password });
    if (error) return fail(authMessage(error));
  }
  if (kind === 'signup') {
    if (f.password.length < 8) return fail('Please use 8 or more characters.');
    if (f.password !== f.again) return fail('The two passwords are not the same.');
    const { error } = await sb.auth.signUp({ email, password: f.password, options: { emailRedirectTo: appUrl() } });
    if (error) return fail(authMessage(error));
    ui.auth = { step: 'confirm', email }; renderLogin();
  }
  if (kind === 'forgot') {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
    if (error) return fail(authMessage(error));
    ui.auth = { step: 'sent', email }; renderLogin();
  }
  if (kind === 'details') {
    const { error } = await sb.rpc('confirm_my_details', { p_full_name: f.name, p_phone: f.phone, p_has_smartphone: !!e.target.elements.smartphone?.checked });
    if (error) return fail(plainError(error));
    const { data } = await sb.auth.getSession();
    if (data.session) enter(data.session);
    return;
  }
  if (kind === 'reset') {
    if (f.password.length < 8) return fail('Please use 8 or more characters.');
    if (f.password !== f.again) return fail('The two passwords are not the same.');
    const { error } = await sb.auth.updateUser({ password: f.password });
    if (error) return fail(authMessage(error));
    toast('Password saved.', 'ok');
    const { data } = await sb.auth.getSession();
    if (data.session) enter(data.session); else { ui.auth = { step: 'choose' }; renderLogin(); }
  }
});
document.addEventListener('pointermove', e => {
  const art = $('.login-art'); if (!art) return;
  art.style.setProperty('--mx', ((e.clientX / innerWidth) - 0.5).toFixed(3)); art.style.setProperty('--my', ((e.clientY / innerHeight) - 0.5).toFixed(3));
});

/* ---------- start ---------- */
/* Open the farm for a signed-in account: load what this person may see, then keep it live. */
let entering = null;
async function enter(session) {
  if (entering) return entering;
  entering = (async () => {
    ui.auth = { step: 'loading' }; renderLogin();
    try {
      S = await loadAll(session.user.id); PERMS = S.permList; ui.offline = false;
    } catch (err) {
      const copy = isNetworkError(err) ? await Snapshot.get(session.user.id) : null;
      if (!copy) { ui.auth = { step: 'error', error: isNetworkError(err) ? 'No signal, and this phone has no saved copy of the farm yet. Open the app once with a signal.' : plainError(err) }; renderLogin(); return; }
      S = shape(copy.raw); S.loadedAt = copy.at; PERMS = S.permList; ui.offline = true;
    }
    await Outbox.load();
    const m = me();
    if (!m || m.status !== 'active') {
      const ask = S.joinRequests.find(r => r.id === session.user.id);   // signed in without an invite: their own request
      const step = m ? 'removed' : ask?.status === 'declined' ? 'declined' : ask ? 'waiting' : 'uninvited';
      ui.auth = { step, email: session.user.email }; S = null; renderLogin(); return;
    }
    if (!m.confirmed) { ui.auth = { step: 'details' }; renderLogin(); return; }   // everyone writes their own name and phone first
    const asked = location.hash.slice(1);   // app shortcuts open a section directly, for example #chat
    const animalLinkHash = location.hash.startsWith('#animal/') ? location.hash : null;   // a scanned farm ear tag
    ui.authed = true; ui.view = asked && allowed(asked) ? asked : 'home'; ui.auth = { step: 'choose' };
    AppHistory.start(ui.view);
    $('#app').innerHTML = ''; render();
    markDelivered(); startLive(); Outbox.flush();
    if (animalLinkHash) openAnimalFromLink(animalLinkHash);
    setTimeout(() => Install.showCard(), 2500);   // after the home screen has settled, never on top of sign-in
  })().finally(() => { entering = null; });
  return entering;
}
function leave() {
  Install.hideCard(); stopLive(); S = null; ui.authed = false; ui.auth = { step: 'choose' }; closeOverlay(); $('#app').innerHTML = ''; renderLogin();
}
async function boot() {
  const { data } = await sb.auth.getSession();
  if (ui.auth.step === 'reset') return;
  if (data.session) await enter(data.session); else { ui.auth = { step: 'choose' }; renderLogin(); }
}
/* Supabase advises not to call it again inside this callback, so the work runs just after it. */
sb.auth.onAuthStateChange((event, session) => setTimeout(() => {
  if (event === 'PASSWORD_RECOVERY') { ui.authed = false; ui.auth = { step: 'reset' }; renderLogin(); return; }
  if (event === 'SIGNED_IN' && session && !ui.authed && ui.auth.step !== 'reset') enter(session);
  if (event === 'SIGNED_OUT') leave();
}, 0));
boot();
window.addEventListener('focus', () => {
  if (ui.authed) { markDelivered(); reloadSoon(); }
  else if (ui.auth.step === 'waiting') boot();   // approved while away: let them straight in
});

/* Install as an app + work offline. Only possible when served over https (or localhost), not from a file. */
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(err => console.warn('Offline support is off:', err.message)));
}
