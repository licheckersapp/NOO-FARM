'use strict';
/* The one place that holds data, permissions, the audit log and shared calculations. */

const STORE_KEY = 'noo-farm-prototype-v2';
let S = null;

/* Screen state (which tab, which filter). Not saved. */
const ui = {
  authed: false, auth: { step: 'choose' }, view: 'home', search: '',
  section: 'cattle', livTab: 'healthy',
  calMonth: ymd(new Date()).slice(0, 7), prodTab: 'milk',
  fin: { period: 'month', cat: 'all', type: 'all', status: 'all' },
  peopleTab: 'team', taskScope: 'all', invCat: 'all', docCat: 'all', chat: { ch: 'general', last: {}, drafts: {}, reply: null, picker: null },
  audit: { who: 'all', q: '' }, hideBanner: false,
};

function loadState() {
  try { const raw = localStorage.getItem(STORE_KEY); if (raw) { const s = JSON.parse(raw); if (s && s.v === 1) return s; } } catch (e) { /* private mode */ }
  return seedState();
}
function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* storage full or blocked: the demo still works */ } }
function resetDemo() { try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ } S = seedState(); }

/* ---------- who is acting ---------- */
const userById = id => S.users.find(u => u.id === id);
const me = () => userById(S.meId);
const nameOf = id => userById(id)?.name || 'Someone';
const firstName = id => nameOf(id).split(' ')[0];
const can = (perm, u = me()) => !!u && u.status === 'active' && !!u.perms[perm];
const activeUsers = () => S.users.filter(u => u.status === 'active');
const approvers = () => activeUsers().filter(u => u.perms.approve_finance);

/* ---------- audit trail and notices ---------- */
function log(action, entity, summary, detail) {
  S.audit.unshift({ id: uid('a'), ts: nowIso(), by: S.meId, action, entity, summary, detail });
}
function notify(toIds, text, go) {
  [].concat(toIds).forEach(id => {
    if (!id || id === S.meId || !userById(id) || userById(id).status !== 'active') return;
    S.notes.unshift({ id: uid('n'), ts: nowIso(), to: id, from: S.meId, text, go, read: false, sms: userById(id).smartphone === false });
  });
}

/* Edits are allowed but never silent: each change keeps old value, new value, who and when. */
const showVal = v => (v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k} ${x ? 'yes' : 'no'}`).join(', ') : v);
function applyEdit(rec, patch, entity, summary, labels = {}, formats = {}) {
  const changes = [];
  for (const [k, to] of Object.entries(patch)) {
    const from = rec[k];
    if (JSON.stringify(from ?? '') !== JSON.stringify(to ?? '')) { const f = formats[k] || showVal; changes.push({ field: k, label: labels[k] || k, from: f(from), to: f(to) }); rec[k] = to; }
  }
  if (!changes.length) return false;
  (rec.edits ||= []).push({ ts: nowIso(), by: S.meId, changes });
  log('edited', entity, `${summary}: ${changes.map(c => `${c.label} ${c.from ?? '—'} → ${c.to ?? '—'}`).join('; ')}`, changes);
  return true;
}
const editedBadge = rec => (rec.edits?.length ? `<span class="badge mute" title="Last edited by ${esc(nameOf(rec.edits.at(-1).by))}">${ico('edit', 12)} Edited ${rec.edits.length}×</span>` : '');
function historyHtml(rec) {
  if (!rec.edits?.length) return '';
  return `<h4 class="sub">Change history</h4><ul class="hist">${rec.edits.slice().reverse().map(e => `<li><b>${esc(nameOf(e.by))}</b> <span class="muted">${fmtStamp(e.ts)}</span><br>${e.changes.map(c => `${esc(c.label)}: <s>${esc(c.from || '—')}</s> → <b>${esc(c.to || '—')}</b>`).join('<br>')}</li>`).join('')}</ul>`;
}

/* ---------- livestock maths (counts are derived, never typed in) ---------- */
const sectionById = id => S.sections.find(s => s.id === id);
function findCat(catId) { for (const sec of S.sections) { const cat = sec.cats.find(c => c.id === catId); if (cat) return { sec, cat }; } return null; }
const evDelta = e => (e.status === 'voided' ? 0 : EVENT_TYPES[e.type].sign * e.qty);
const catCount = cat => cat.base + sum(S.events.filter(e => e.cat === cat.id), evDelta);
/* Sick animals are recorded per group, so "healthy" is worked out from the count, never typed. */
const sickNow = cat => sum(S.sick.filter(s => s.cat === cat.id && s.status !== 'recovered'), s => s.qty || 1);
const healthyCount = cat => Math.max(0, catCount(cat) - sickNow(cat));
/* A sale's price, buyer and photos are for everyone only if the owner chose to share that sale. */
const VIS_LABEL = { team: 'Everyone on the farm', owner: 'Owner side only' };
const canSeeSale = e => e.vis === 'team' || isTop(me().role) || e.by === S.meId;
const sectionTotal = sec => sum(sec.cats, catCount);
const totalAnimals = () => sum(S.sections, sectionTotal);
function youngCat(sec, sex) {
  const young = sec.cats.filter(c => c.young);
  return young.find(c => c.sex === sex) || young.find(c => !c.sex) || null;
}

/* ---------- production ---------- */
const milkLitres = m => (m ? num(m.am) + num(m.pm) : 0);
const lastDays = n => Array.from({ length: n }, (_, i) => addDays(today(), i - n + 1));
const milkOn = day => S.milk.find(m => m.date === day);
const avgMilk = n => { const v = lastDays(n).map(d => milkLitres(milkOn(d))).filter(Boolean); return v.length ? sum(v) / v.length : 0; };
const productById = id => S.products.find(p => p.id === id);

/* ---------- money ---------- */
const liveLedger = () => S.ledger.filter(e => e.status !== 'voided');
const approvedLedger = () => S.ledger.filter(e => e.status === 'approved');
const isLate = e => (new Date(e.createdAt) - parseYmd(e.date)) / 864e5 > 2;
const moneyNeedsCheck = () => !can('approve_finance');
function totalsFor(list) {
  const inn = sum(list.filter(e => e.type === 'in'), e => e.amount);
  const out = sum(list.filter(e => e.type === 'out'), e => e.amount);
  return { inn, out, bal: inn - out };
}
function monthKey(offset) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + offset); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }

/* ---------- health calendar ---------- */
const dueState = s => { const n = diffDays(s.next); return n < 0 ? 'overdue' : n <= 3 ? 'soon' : 'later'; };

/* ---------- what needs attention (home page + bell) ---------- */
function attention() {
  const u = me(), out = [];
  const add = (tone, text, view, patch = {}) => out.push({ tone, text, view, patch });
  if (can('approve_finance')) {
    const n = S.ledger.filter(e => e.status === 'pending').length;
    if (n) add('warn', `${n} money ${plural(n, 'record')} waiting for your check`, 'money', { fin: { period: 'all', cat: 'all', type: 'all', status: 'pending' } });
  }
  const back = S.ledger.filter(e => e.status === 'queried' && e.by === u.id).length;
  if (back) add('bad', `${back} money ${plural(back, 'record')} sent back to you to fix`, 'money', { fin: { period: 'all', cat: 'all', type: 'all', status: 'queried' } });
  if (can('verify_tasks')) {
    const n = S.tasks.filter(t => t.status === 'review' && t.submittedBy !== u.id).length;
    if (n) add('warn', `${n} finished ${plural(n, 'job')} to check`, 'tasks');
  }
  const mine = S.tasks.filter(t => t.assignee === u.id && t.status === 'todo');
  const sentBack = mine.filter(t => t.backNote).length;
  if (sentBack) add('bad', `${sentBack} of your jobs were sent back`, 'tasks', { taskScope: 'mine' });
  const dueToday = mine.filter(t => !t.backNote && t.due <= today()).length;
  if (dueToday) add('info', `${dueToday} of your jobs ${plural(dueToday, 'is', 'are')} due today`, 'tasks', { taskScope: 'mine' });
  const awaiting = S.payments.filter(p => p.worker === u.id && p.status === 'recorded');
  if (awaiting.length) add('warn', `Please confirm you received ${awaiting.length} ${plural(awaiting.length, 'payment')}`, 'people', { peopleTab: 'pay' });
  if (can('see_payroll')) {
    const stale = S.payments.filter(p => p.status === 'recorded' && (Date.now() - new Date(p.recordedAt)) / 864e5 > 3).length;
    if (stale) add('warn', `${stale} ${plural(stale, 'payment')} not confirmed by the worker yet`, 'people', { peopleTab: 'pay' });
  }
  const over = S.schedules.filter(s => dueState(s) === 'overdue').length;
  if (over) add('bad', `${over} health ${plural(over, 'job is', 'jobs are')} overdue`, 'health');
  const soon = S.schedules.filter(s => dueState(s) === 'soon').length;
  if (soon) add('info', `${soon} health ${plural(soon, 'job')} due in the next 3 days`, 'health');
  const sick = sum(S.sick.filter(s => s.status !== 'recovered'), s => s.qty || 1);
  if (sick) add('warn', `${sick} sick ${plural(sick, 'animal')} under care`, 'livestock', { livTab: 'sick' });
  const short = S.inventory.filter(i => i.counted < i.expected).length;
  if (short) add('warn', `${short} equipment or stock ${plural(short, 'item is', 'items are')} below the expected count`, 'equipment');
  const expiring = S.inventory.filter(i => i.expiry && diffDays(i.expiry) <= 30).length;
  if (expiring) add('warn', `${expiring} ${plural(expiring, 'medicine')} expiring within 30 days`, 'equipment', { invCat: 'Medicines' });
  return out;
}
