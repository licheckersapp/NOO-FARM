'use strict';
/* App shell: sign-in, navigation, search, notifications and the "view as" demo switch. */

const NAV = [
  ['home', 'Home', 'home'], ['livestock', 'Livestock', 'paw'], ['health', 'Health calendar', 'calendar'], ['production', 'Production', 'drop'],
  ['money', 'Money', 'coins', () => can('see_finance')], ['people', 'People', 'users'], ['tasks', 'Jobs', 'check'], ['equipment', 'Equipment', 'box'],
  ['library', 'Photos and documents', 'image'], ['chat', 'Chat', 'chat'], ['audit', 'Audit trail', 'shield', () => can('see_audit')],
];
const TABS = ['home', 'livestock', 'tasks', 'chat'];
const allowed = id => { const n = NAV.find(x => x[0] === id); return !!n && (!n[3] || n[3]()); };
const navItems = () => NAV.filter(n => !n[3] || n[3]());

function navBadge(id) {
  const m = me();
  if (id === 'money') return can('approve_finance') ? S.ledger.filter(e => e.status === 'pending').length : S.ledger.filter(e => e.status === 'queried' && e.by === m.id).length;
  if (id === 'tasks') return (can('verify_tasks') ? S.tasks.filter(t => t.status === 'review' && t.submittedBy !== m.id).length : 0) + S.tasks.filter(t => t.assignee === m.id && t.status === 'todo' && t.due <= today()).length;
  if (id === 'chat') return sum(myChannels(), c => unread(c.id));
  if (id === 'people') return S.payments.filter(p => p.worker === m.id && p.status === 'recorded').length;
  if (id === 'health') return S.schedules.filter(s => dueState(s) === 'overdue').length;
  return 0;
}

/* ---------- navigation ---------- */
function go(view, patch) {
  if (patch) Object.entries(patch).forEach(([k, v]) => { ui[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...ui[k], ...v } : v; });
  ui.view = view; closeOverlay(); render(); window.scrollTo(0, 0);
}
Acts.nav = d => go(d.view);

function openTarget(t) {
  if (!t) return;
  if (t.ch) { ui.chat.ch = t.ch; ui.chat.pane = 'thread'; ui.chat.reply = null; ui.chat.picker = null; }
  if (t.sec) ui.section = t.sec;
  if (t.tab) ui.livTab = t.tab;
  go(t.view);
  if (!t.open) return;
  if (t.view === 'money') openFinance(t.open);
  else if (t.view === 'tasks') openTask(t.open);
  else if (t.view === 'people') (String(t.open).startsWith('pay_') ? openPayment(t.open) : openPerson(t.open));
}

/* ---------- shell ---------- */
function buildShell() {
  const m = me();
  $('#app').innerHTML = `<div class="shell">
  <aside class="side"><div class="brand"><span class="wm">N<span class="o">O</span><span class="o o2">O</span></span><small>Farm</small></div><nav id="nav" aria-label="Main"></nav>
    <div class="side-foot"><label class="viewas"><small>Demo: view the app as</small><select id="viewas" data-change="app.viewas" aria-label="View the app as">${activeUsers().map(u => `<option value="${u.id}" ${u.id === m.id ? 'selected' : ''}>${esc(u.name)} · ${esc(ROLES[u.role].label)}</option>`).join('')}</select></label></div></aside>
  <div class="main-wrap"><header class="topbar"><button class="icon-btn menu" data-act="app.more" aria-label="Menu">${ico('menu')}</button>
    <div class="search"><span class="s-ico">${ico('search', 18)}</span><input id="search-input" type="search" placeholder="Search animals, money, people, jobs…  ( / )" autocomplete="off" aria-label="Search everything"><div id="search-pop" class="search-pop" hidden></div></div>
    <button class="icon-btn s-toggle" data-act="search.open" aria-label="Search">${ico('search')}</button>
    <button class="icon-btn bell" data-act="app.bell" aria-label="Notifications">${ico('bell')}<b class="pip" id="bell-pip" hidden></b></button>
    <button class="me-chip" data-act="app.me" aria-label="Account">${avatar(m.id, 34)}</button></header>
  <div class="banner" id="banner"><span>${ico('eye', 16)} <b>Prototype.</b> Sample data. Changes stay in this browser only.</span><span><button class="link" data-act="app.reset">Reset demo</button><button class="icon-btn sm" data-act="app.banner" aria-label="Hide">${ico('x', 14)}</button></span></div>
  <main id="main" tabindex="-1"></main></div><nav class="bottom-tabs" id="tabs" aria-label="Quick"></nav></div>`;
}
function updateChrome() {
  $('#nav').innerHTML = navItems().map(([id, label, icon]) => { const n = navBadge(id); return `<button class="nav-item ${ui.view === id ? 'on' : ''}" data-act="nav" data-view="${id}" ${ui.view === id ? 'aria-current="page"' : ''}>${ico(icon)}<span>${esc(label)}</span>${n ? `<b class="pip">${n}</b>` : ''}</button>`; }).join('');
  $('#tabs').innerHTML = TABS.filter(allowed).map(id => { const n = NAV.find(x => x[0] === id); const c = navBadge(id); return `<button class="${ui.view === id ? 'on' : ''}" data-act="nav" data-view="${id}">${ico(n[2], 22)}<span>${esc(n[1].split(' ')[0])}</span>${c ? `<b class="pip">${c}</b>` : ''}</button>`; }).join('') + `<button class="${TABS.includes(ui.view) ? '' : 'on'}" data-act="app.more">${ico('more', 22)}<span>More</span></button>`;
  const unreadN = S.notes.filter(n => n.to === S.meId && !n.read).length;
  const pip = $('#bell-pip'); pip.hidden = !unreadN; pip.textContent = unreadN;
  $('#banner').hidden = ui.hideBanner;
}
function render() {
  if (!ui.authed) { renderLogin(); return; }
  if (!$('#main')) buildShell();
  if (!allowed(ui.view)) ui.view = 'home';
  updateChrome();
  $('#main').innerHTML = Views[ui.view]();
  document.title = `${NAV.find(n => n[0] === ui.view)[1]} · NOO Farm`;
  if (ui.view === 'home') animateCounters($('#main'));
  if (ui.view === 'production' && ui.prodTab === 'calc') calcUpdate();
  if (ui.view === 'chat') { const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight; }
}

Changes['app.viewas'] = id => { S.meId = id; markDelivered(); save(); buildShell(); toast(`Now viewing as ${nameOf(id)}`); render(); };
Acts['app.more'] = () => openDrawer('Menu', `<ul class="menu-list">${navItems().map(([id, label, icon]) => `<li><button data-act="nav" data-view="${id}">${ico(icon)}<span>${esc(label)}</span>${navBadge(id) ? `<b class="pip">${navBadge(id)}</b>` : ''}</button></li>`).join('')}</ul><label class="viewas mobile"><small>Demo: view the app as</small><select data-change="app.viewas">${activeUsers().map(u => `<option value="${u.id}" ${u.id === S.meId ? 'selected' : ''}>${esc(u.name)} · ${esc(ROLES[u.role].label)}</option>`).join('')}</select></label>`);
Acts['app.banner'] = () => { ui.hideBanner = true; $('#banner').hidden = true; };
Acts['app.reset'] = () => { resetDemo(); ui.authed = false; ui.auth = { step: 'choose' }; closeOverlay(); render(); toast('Demo reset to the starting sample data.'); };
Acts['app.signout'] = () => { closeOverlay(); ui.authed = false; ui.auth = { step: 'choose' }; render(); };
Acts['app.me'] = () => { const m = me(); openDrawer(m.name, `<p>${badge(ROLES[m.role].label, isTop(m.role) ? 'acc' : 'mute')}</p><p class="muted">${esc(ROLES[m.role].blurb)}</p><dl class="facts"><dt>Email</dt><dd>${esc(m.email)}</dd><dt>Phone</dt><dd>${esc(m.phone)}</dd></dl><div class="drawer-actions">${btn(`${ico('logout', 16)} Sign out`, 'app.signout', {}, 'ghost')}${btn('Reset demo data', 'app.reset', {}, 'ghost')}</div>`); };

/* ---------- notifications ---------- */
Acts['app.bell'] = () => {
  const mine = S.notes.filter(n => n.to === S.meId).slice(0, 30);
  const sms = can('assign_tasks') || can('pay_workers') ? S.notes.filter(n => n.sms && n.from === S.meId).slice(0, 5) : [];
  openDrawer('Notifications', `${mine.length ? `<ul class="notes">${mine.map(n => `<li><button class="${n.read ? '' : 'unread'}" data-act="note.go" data-id="${n.id}"><span>${esc(n.text)}</span><small class="muted">${esc(fmtStamp(n.ts))}</small></button></li>`).join('')}</ul>` : empty('No notifications', '')}
  ${sms.length ? `<h4 class="sub">${ico('phone', 14)} Sent by SMS to people without smartphones (demo)</h4><ul class="notes sms">${sms.map(n => `<li><span>To ${esc(nameOf(n.to))}: ${esc(n.text)}</span></li>`).join('')}</ul>` : ''}`);
  S.notes.forEach(n => { if (n.to === S.meId) n.read = true; }); save(); updateChrome();
};
Acts['note.go'] = d => { const n = S.notes.find(x => x.id === d.id); closeOverlay(); openTarget(n?.go); };

/* ---------- search ---------- */
let searchHits = [];
function buildIndex() {
  const items = [], add = (type, title, sub, run, extra = '') => items.push({ type, title, sub, run, hay: `${title} ${sub} ${extra}`.toLowerCase() });
  S.sections.forEach(sec => {
    add('Livestock', `${sec.icon} ${sec.name}`, `${sectionTotal(sec)} animals`, () => { ui.section = sec.id; go('livestock'); });
    sec.cats.forEach(c => add('Livestock', `${c.name} (${sec.name})`, `${catCount(c)} now`, () => { ui.section = sec.id; go('livestock'); }));
  });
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

/* ---------- sign-in (demo of: Google, email, verification, reset) ---------- */
function signIn(id, how) {
  S.meId = id; ui.authed = true; ui.view = 'home'; ui.auth = { step: 'choose' }; markDelivered();
  log('signed in', 'Account', `${nameOf(id)} signed in${how ? ' with ' + how : ''}.`); save();
  $('#app').innerHTML = ''; render(); toast(`Welcome, ${firstName(id)}.`);
}
const DEMO_CODE = '123456';
function renderLogin() {
  const a = ui.auth, step = a.step, err = a.error ? `<p class="form-error" role="alert">${esc(a.error)}</p>` : '';
  const back = `<button class="link back" data-act="auth.step" data-k="choose">← Back to sign in</button>`;
  let inner = '';
  if (step === 'choose') inner = `<h2>Sign in to your farm</h2><button class="btn google" data-act="auth.step" data-k="google">${ico('lock', 18)} Continue with Google <small>no password</small></button><div class="or"><span>or use your email</span></div>
    <form data-auth="signin">${field('Email', inp('email', { type: 'email', required: true, ph: 'kato@noo.farm' }))}${field('Password', inp('password', { type: 'password', required: true }))}${err}<button class="btn primary wide-btn">Sign in</button></form>
    <p class="links"><button class="link" data-act="auth.step" data-k="forgot">Forgot password?</button><button class="link" data-act="auth.step" data-k="signup">Create account</button></p>
    <p class="muted small">${ico('shield', 14)} Invite only. Only people the owner added can get in.</p>`;
  if (step === 'google') inner = `${back}<h2>Choose a Google account</h2><p class="muted small">In the real app Google signs you in, and the app never sees a password.</p><ul class="acct">${S.users.filter(u => u.status === 'active').map(u => `<li><button data-act="auth.google" data-id="${u.id}">${avatar(u.id, 36)}<span><b>${esc(u.name)}</b><br><small class="muted">${esc(u.email)}</small></span></button></li>`).join('')}</ul>`;
  if (step === 'signup') inner = `${back}<h2>Create your account</h2><p class="muted small">You can only join if the owner invited your email.</p><form data-auth="signup">${field('Full name', inp('name', { required: true }))}${field('Email', inp('email', { type: 'email', required: true, ph: 'sarah@noo.farm' }))}${field('Password (8 or more characters)', inp('password', { type: 'password', required: true }))}${err}<button class="btn primary wide-btn">Create account</button></form>`;
  if (step === 'verify') inner = `${back}<h2>Check your email</h2><p>We sent a 6-digit code to <b>${esc(a.email)}</b>. Type it to confirm that this email is yours.</p><form data-auth="verify">${field('6-digit code', inp('code', { required: true, ph: '123456', inputmode: 'numeric' }), `Demo: the code is ${DEMO_CODE}.`)}${err}<button class="btn primary wide-btn">Confirm email</button></form>`;
  if (step === 'forgot') inner = `${back}<h2>Reset your password</h2><form data-auth="forgot">${field('Email', inp('email', { type: 'email', required: true }))}${err}<button class="btn primary wide-btn">Send reset link</button></form>`;
  if (step === 'sent') inner = `${back}<h2>Check your email</h2><p>If <b>${esc(a.email)}</b> is on the farm, a reset link is on its way. For safety, we say this either way.</p><button class="btn primary wide-btn" data-act="auth.step" data-k="reset">Demo: open the link in the email</button>`;
  if (step === 'reset') inner = `${back}<h2>Choose a new password</h2><form data-auth="reset">${field('New password', inp('password', { type: 'password', required: true }))}${field('Type it again', inp('again', { type: 'password', required: true }))}${err}<button class="btn primary wide-btn">Save password</button></form>`;
  const demo = ['u_dad', 'u_dev', 'u_kato', 'u_sarah', 'u_moses'].map(id => `<button class="chip" data-act="auth.google" data-id="${id}">${esc(firstName(id))} <small>${esc(ROLES[userById(id).role].label)}</small></button>`).join('');
  $('#app').innerHTML = `<div class="login"><div class="login-art" aria-hidden="true"><div class="giant">NOO</div><div class="glass g1"><b>${totalAnimals()}</b><small>animals</small></div><div class="glass g2"><b>${milkLitres(milkOn(today())) || avgMilk(3).toFixed(0)} L</b><small>milk today</small></div><div class="glass g3"><b>Confirmed</b><small>north pasture slashed</small></div></div>
  <main class="login-card"><div class="brand big"><span class="wm">N<span class="o">O</span><span class="o o2">O</span></span><small>Farm</small></div>${inner}${step === 'choose' ? `<div class="demo"><small>Prototype shortcut: try as</small><div class="chips">${demo}</div></div>` : ''}</main></div>`;
}
Acts['auth.step'] = d => { ui.auth = { step: d.k, email: ui.auth.email }; renderLogin(); };
Acts['auth.google'] = d => signIn(d.id, 'Google');
document.addEventListener('submit', e => {
  const kind = e.target.dataset?.auth; if (!kind) return;
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target).entries()), a = ui.auth, fail = msg => { ui.auth = { ...a, error: msg }; renderLogin(); };
  const user = f.email ? S.users.find(u => u.email.toLowerCase() === f.email.trim().toLowerCase()) : null;
  if (kind === 'signin') {
    if (!user) return fail('This email was not invited by the farm owner.');
    if (user.status === 'removed') return fail('This account has been removed. Please ask the owner.');
    return signIn(user.id, 'email');
  }
  if (kind === 'signup') {
    if (!user) return fail('This email was not invited. Please ask the owner to add you first.');
    if (user.status === 'removed') return fail('This account has been removed.');
    if (f.password.length < 8) return fail('Please use 8 or more characters for the password.');
    ui.auth = { step: 'verify', email: user.email, userId: user.id }; return renderLogin();
  }
  if (kind === 'verify') { if (f.code.trim() !== DEMO_CODE) return fail('That code is not right. Try again.'); return signIn(a.userId, 'a confirmed email'); }
  if (kind === 'forgot') { ui.auth = { step: 'sent', email: f.email.trim() }; return renderLogin(); }
  if (kind === 'reset') {
    if (f.password.length < 8) return fail('Please use 8 or more characters.');
    if (f.password !== f.again) return fail('The two passwords are not the same.');
    ui.auth = { step: 'choose' }; renderLogin(); toast('Password changed. Please sign in.', 'ok');
  }
});
document.addEventListener('pointermove', e => {
  const art = $('.login-art'); if (!art) return;
  art.style.setProperty('--mx', ((e.clientX / innerWidth) - 0.5).toFixed(3)); art.style.setProperty('--my', ((e.clientY / innerHeight) - 0.5).toFixed(3));
});

/* ---------- start ---------- */
S = loadState();
render();

/* Install as an app + work offline. Only possible when served over https (or localhost), not from a file. */
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(err => console.warn('Offline support is off:', err.message)));
}
