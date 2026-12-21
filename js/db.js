'use strict';
/* The connection to the farm's database (Supabase).
   - Reading: everything the signed-in person is allowed to see is loaded into `S`, shaped for the screens.
     The database itself decides what each person may see (row level security), so nothing private ever reaches a phone that should not have it.
   - Writing: every change calls a checked database function (`act`). The screens never write tables directly.
   - Live: when anyone changes something, the database tells every open app, which reloads.
   The project address and key are in config.js. */

const sb = supabase.createClient(NOO.url, NOO.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } });

/* ---------- reading ---------- */
async function selectAll(table, columns = '*', order = null) {
  const rows = [], page = 1000;
  for (let from = 0; ; from += page) {
    let q = sb.from(table).select(columns).range(from, from + page - 1);
    if (order) q = q.order(order[0], { ascending: order[1] !== 'desc' });
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < page) return rows;
  }
}

/* Signed links for private photos. Each link works for a few hours, then the next reload makes a fresh one. */
const fileLinks = new Map();
async function signPaths(paths) {
  const need = [...new Set(paths.filter(p => p && !fileLinks.has(p)))];
  for (let i = 0; i < need.length; i += 100) {
    const { data } = await sb.storage.from(NOO.bucket).createSignedUrls(need.slice(i, i + 100), 6 * 3600);
    (data || []).forEach(r => { if (r.signedUrl) fileLinks.set(r.path, r.signedUrl); });
  }
}
const fileUrl = path => (path ? fileLinks.get(path) || null : null);

/* Old values in change history can be ids; show names instead. */
function showValue(v) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (Array.isArray(v)) return v.map(showValue).join(', ');
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k} ${showValue(x)}`).join(', ');
  const s = String(v);
  if (S?.users) { const u = S.users.find(x => x.id === s); if (u) return u.name; }
  if (S?.sections) { const c = findCat(s); if (c) return c.cat.name; }
  if (VIS_LABEL[s]) return VIS_LABEL[s];
  return s;
}
const mapEdits = list => (list || []).map(e => ({ ts: e.at, by: e.by, changes: (e.changes || []).filter(c => c.label).map(c => ({ ...c, from: c.from, to: c.to })) }));

/* Turn database rows into the shapes the screens use. */
function shape(raw) {
  const out = { meId: raw.meId, settings: raw.settings, loadedAt: raw.loadedAt };
  out.permList = raw.permissions.sort((a, b) => a.sort - b.sort).map(p => ({ k: p.key, g: p.grp, label: p.label, hint: p.hint, locked: p.locked_roles, mgr: p.manager_default, wkr: p.worker_default }));
  const overrides = {};
  raw.user_perms.forEach(r => { (overrides[r.user_id] ||= {})[r.perm] = r.allowed; });
  out.users = raw.profiles.map(p => ({
    id: p.id, name: p.full_name, handle: p.handle, role: p.role, email: p.email, phone: p.phone || '', job: p.job_title || '',
    smartphone: p.has_smartphone, wage: p.wage || 0, since: p.started_on, status: p.status, confirmed: p.details_confirmed, edits: mapEdits(p.edits),
    removal: p.status === 'removed' ? { reason: p.removed_reason, note: '', ts: p.removed_at, by: p.removed_by } : null,
    perms: permsFor(out.permList, p.role, overrides[p.id] || {}), custom: overrides[p.id] || {},
  }));
  out.joinRequests = raw.join_requests.map(r => ({ id: r.user_id, email: r.email, name: r.google_name || r.email, ts: r.requested_at, status: r.status, by: r.decided_by, at: r.decided_at, reason: r.reason }));
  out.invites = raw.invites.filter(i => !i.accepted_at && !i.cancelled_at).map(i => ({ id: i.id, email: i.email, name: i.full_name || i.email, role: i.role, ts: i.created_at, by: i.invited_by }));

  const catsBySec = {};
  raw.categories.sort((a, b) => a.sort - b.sort).forEach(c => (catsBySec[c.section_id] ||= []).push({ id: c.id, name: c.name, base: c.opening_count ?? 0, counted: c.opening_count !== null, young: c.young, sex: c.sex, edits: mapEdits(c.edits) }));
  out.sections = raw.sections.sort((a, b) => a.sort - b.sort).map(s => ({ id: s.id, name: s.name, icon: s.icon, cats: catsBySec[s.id] || [] }));
  const secOfCat = Object.fromEntries(raw.categories.map(c => [c.id, c.section_id]));

  const sales = Object.fromEntries(raw.sale_details.map(d => [d.event_id, d]));
  out.events = raw.livestock_events.map(e => {
    const d = sales[e.id];
    return {
      id: e.id, ts: e.created_at, date: e.event_date, cat: e.category_id, type: e.type, qty: e.qty, note: e.note, by: e.created_by,
      status: e.status, voidReason: e.void_reason, vis: e.visibility, ledgerId: e.ledger_id, edits: mapEdits([...(e.edits || []), ...(d?.edits || [])]),
      price: d?.price ?? null, buyer: d?.buyer || '', photos: (d?.photos || []).map(p => fileUrl(p.path)).filter(Boolean), detailsVisible: !!d,
      animalIds: e.animal_ids || [],
    };
  });
  out.sick = raw.sick_cases.map(s => ({
    id: s.id, sec: secOfCat[s.category_id], cat: s.category_id, qty: s.qty, animal: s.animal, animalId: s.animal_id, problem: s.problem, signs: s.signs, treatment: s.treatment,
    since: s.since, status: s.status, by: s.created_by, photos: (s.photos || []).map(p => ({ data: fileUrl(p.path), ts: p.at, by: p.by })).filter(p => p.data), voice: fileUrl(s.voice_path), lat: s.lat, lng: s.lng, edits: mapEdits(s.edits),
  }));
  out.animals = raw.animals.map(a => ({
    id: a.id, tag: a.tag, name: a.name, cat: a.category_id, sec: secOfCat[a.category_id], sex: a.sex, born: a.born_on, mother: a.mother_id, breed: a.breed,
    marks: a.marks, photo: fileUrl(a.photo_path), note: a.note, status: a.status, arrived: a.arrived_event, left: a.left_event, leftOn: a.left_on,
    by: a.created_by, ts: a.created_at, edits: mapEdits(a.edits),
  }));
  out.places = raw.farm_places.filter(p => p.status === 'ok').map(p => ({ id: p.id, name: p.name, kind: p.kind, lat: p.lat, lng: p.lng, note: p.note, by: p.created_by, ts: p.created_at, edits: mapEdits(p.edits) }));
  const lists = raw.checklists.map(l => ({ id: l.id, title: l.title, about: l.about, sec: l.section_id, items: l.items || [], status: l.status, by: l.created_by, ts: l.created_at, edits: mapEdits(l.edits) }));
  out.checklists = lists.filter(l => l.status === 'active');
  out.oldLists = Object.fromEntries(lists.map(l => [l.id, l]));   // put-away lists still name their old records
  out.checkRuns = raw.checklist_runs.map(r => ({ id: r.id, list: r.checklist_id, date: r.run_date, items: r.items || [], answers: r.answers || {}, problems: r.problems, note: r.note, status: r.status, by: r.created_by, ts: r.created_at }));
  out.moves = raw.group_moves.map(m => ({
    id: m.id, from: m.from_category, to: m.to_category, sec: secOfCat[m.from_category], qty: m.qty, date: m.move_date, reason: m.reason,
    animalIds: m.animal_ids || [], status: m.status, voidReason: m.void_reason, by: m.created_by, ts: m.created_at,
  }));
  out.reports = raw.daily_reports.map(r => ({
    id: r.id, sec: r.section_id, date: r.report_date, ts: r.created_at, by: r.created_by, snapshot: { total: r.total_at_report }, birthsM: r.births_m, birthsF: r.births_f,
    treatments: r.treatments, checks: r.checks || {}, pasture: r.pasture, water: r.water, comments: r.comments,
    photos: (r.photos || []).map(p => fileUrl(p.path)).filter(Boolean), voice: fileUrl(r.voice_path), lat: r.lat, lng: r.lng, edits: mapEdits(r.edits),
  }));
  const lastDone = {};
  raw.health_done.forEach(h => { if (!lastDone[h.schedule_id] || h.done_on > lastDone[h.schedule_id]) lastDone[h.schedule_id] = h.done_on; });
  out.schedules = raw.health_schedules.filter(s => s.active).map(s => ({
    id: s.id, sec: s.section_id, type: s.kind, name: s.name, product: s.product, every: s.every_days, next: s.next_due, last: lastDone[s.id] || null,
    time: (s.due_time || '').slice(0, 5), notify: s.notify || [], edits: mapEdits(s.edits),
  }));
  out.healthDone = raw.health_done;
  out.milk = raw.milk_records.filter(m => m.status === 'ok').map(m => ({ id: m.id, date: m.record_date, am: num(m.am), pm: num(m.pm), cows: m.cows, note: m.note, by: m.created_by, edits: mapEdits(m.edits) }));
  const history = {};
  raw.price_history.forEach(h => (history[h.product_id] ||= []).push({ ts: h.changed_at, price: h.price, by: h.changed_by }));
  out.products = raw.products.map(p => ({ id: p.id, name: p.name, unit: p.unit, price: p.price, perDay: num(p.per_day), history: (history[p.id] || []).sort((a, b) => a.ts.localeCompare(b.ts)), edits: mapEdits(p.edits) }));
  out.plots = raw.land_plots.map(p => ({ id: p.id, name: p.name, use: p.use, acres: num(p.acres), planted: p.planted || '', harvest: p.harvest || '', status: p.state, edits: mapEdits(p.edits) }));
  out.ledger = raw.ledger.map(e => ({
    id: e.id, type: e.kind, cat: e.category, amount: e.amount, date: e.entry_date, desc: e.description, by: e.created_by, txId: e.tx_id,
    receipts: (e.receipt_paths || []).map(fileUrl).filter(Boolean), createdAt: e.created_at, status: e.status, reviewNote: e.review_note,
    reviewedBy: e.reviewed_by, reviewedAt: e.reviewed_at, evId: e.event_id, payId: e.payment_id, voidReason: e.void_reason, edits: mapEdits(e.edits),
  }));
  out.payments = raw.payments.map(p => ({
    id: p.id, worker: p.worker_id, amount: p.amount, paidOn: p.paid_on, time: (p.paid_time || '').slice(0, 5), period: p.period, method: p.method, txId: p.tx_id,
    note: p.note, recordedAt: p.created_at, by: p.created_by, status: p.status, confirmedAt: p.confirmed_at, confirmedBy: p.confirmed_by, confirmMode: p.confirm_mode,
    proofs: (p.proxy_photos || []).map(fileUrl).filter(Boolean), signature: fileUrl(p.signature_path), disputeNote: p.dispute_reason, matchedBy: p.matched_by, matchedAt: p.matched_at, voidReason: p.void_reason, edits: mapEdits(p.edits),
  }));
  const proofs = {};
  raw.task_proofs.forEach(x => (proofs[x.task_id] ||= []).push({ id: x.id, kind: x.kind, data: fileUrl(x.path), by: x.uploaded_by, onBehalf: x.on_behalf_of, ts: x.created_at, lat: x.lat, lng: x.lng }));
  out.tasks = raw.tasks.filter(t => t.status !== 'cancelled').map(t => ({
    id: t.id, title: t.title, notes: t.notes, assignee: t.assignee, by: t.created_by, due: t.due, priority: t.priority, status: t.status, repeat: t.repeat,
    requireProof: t.require_proof, proof: (proofs[t.id] || []).filter(p => p.data), submittedBy: t.submitted_by, submittedAt: t.submitted_at,
    backNote: t.sent_back_note || '', verifiedBy: t.verified_by, verifiedAt: t.verified_at, edits: mapEdits(t.edits),
  }));
  const issued = {};
  raw.inventory_issues.filter(i => !i.returned_at).forEach(i => (issued[i.item_id] ||= []).push({ id: i.id, user: i.person, qty: num(i.qty), ts: i.issued_at, note: i.note, signature: fileUrl(i.signature_path) }));
  out.inventory = raw.inventory_items.map(i => ({
    id: i.id, name: i.name, cat: i.category, unit: i.unit, expected: num(i.expected), counted: num(i.counted), location: i.location, condition: i.condition,
    expiry: i.expiry || '', checkedAt: i.checked_at, checkedBy: i.checked_by, issued: issued[i.id] || [], edits: mapEdits(i.edits),
  }));
  out.docs = raw.documents.map(d => ({
    id: d.id, title: d.title, cat: d.category, kind: d.mime.startsWith('image/') ? 'image' : 'file', data: fileUrl(d.path), path: d.path, mime: d.mime,
    sec: d.section_id, priv: d.private, note: d.note, by: d.created_by, ts: d.created_at, status: d.status === 'archived' ? 'voided' : 'ok', voidReason: d.archive_reason, edits: mapEdits(d.edits),
  }));
  out.channels = raw.channels;
  out.channelMembers = raw.channel_members;
  const receipts = {}, reactions = {};
  raw.message_receipts.forEach(r => { const x = (receipts[r.message_id] ||= { delivered: {}, seen: {} }); x.delivered[r.user_id] = r.delivered_at; if (r.seen_at) x.seen[r.user_id] = r.seen_at; });
  raw.message_reactions.forEach(r => { ((reactions[r.message_id] ||= {})[r.emoji] ||= []).push(r.user_id); });
  out.messages = raw.messages.map(m => ({
    id: m.id, ch: m.channel_id, by: m.sender, ts: m.created_at, text: m.body, img: fileUrl(m.image_path), voice: fileUrl(m.voice_path), replyTo: m.reply_to, mentions: m.mentions || [],
    reactions: reactions[m.id] || {}, delivered: receipts[m.id]?.delivered || {}, seen: receipts[m.id]?.seen || {},
  }));
  out.notes = raw.notifications.filter(n => !n.cleared_at).map(n => ({ id: n.id, ts: n.created_at, to: n.to_user, text: n.text, go: n.target, read: !!n.read_at, sms: n.sms }));
  out.audit = raw.audit_log.map(a => ({ id: a.id, ts: a.at, by: a.actor, action: a.action, entity: a.entity, summary: a.summary }));
  return out;
}

/* What a person may do: the owner side has everything, locked permissions are never allowed, otherwise the owner's choice or the role's default. */
function permsFor(list, role, custom) {
  return Object.fromEntries(list.map(p => [p.k, isTop(role) ? true : p.locked.includes(role) ? false : (p.k in custom ? custom[p.k] : role === 'manager' ? p.mgr : p.wkr)]));
}

const LOAD = [
  ['farm_settings'], ['permissions'], ['profiles'], ['user_perms'], ['invites'], ['join_requests', '*', ['requested_at', 'desc']], ['sections'], ['categories'],
  ['livestock_events', '*', ['event_date', 'desc']], ['sale_details'], ['animals', '*', ['tag', 'asc']], ['group_moves', '*', ['move_date', 'desc']], ['sick_cases', '*', ['since', 'desc']], ['daily_reports', '*', ['report_date', 'desc']],
  ['health_schedules'], ['health_done'], ['products'], ['price_history'], ['milk_records', '*', ['record_date', 'asc']], ['land_plots'],
  ['ledger', '*', ['entry_date', 'desc']], ['payments', '*', ['paid_on', 'desc']], ['tasks'], ['task_proofs'], ['inventory_items'], ['inventory_issues'],
  ['documents', '*', ['created_at', 'desc']], ['channels'], ['channel_members'], ['messages', '*', ['created_at', 'asc']], ['message_receipts'], ['message_reactions'],
  ['farm_places', '*', ['name', 'asc']], ['checklists', '*', ['title', 'asc']], ['checklist_runs', '*', ['created_at', 'desc']], ['notifications', '*', ['created_at', 'desc']], ['audit_log', '*', ['at', 'desc']],
];
const PHOTO_PATHS = raw => [
  ...raw.sale_details.flatMap(d => (d.photos || []).map(p => p.path)), ...raw.sick_cases.flatMap(s => (s.photos || []).map(p => p.path)),
  ...raw.daily_reports.flatMap(r => (r.photos || []).map(p => p.path)), ...raw.task_proofs.map(x => x.path), ...raw.documents.map(d => d.path),
  ...raw.messages.map(m => m.image_path), ...raw.animals.map(a => a.photo_path), ...raw.ledger.flatMap(e => e.receipt_paths || []), ...raw.payments.flatMap(p => p.proxy_photos || []),
  ...[...raw.sick_cases, ...raw.daily_reports, ...raw.messages].map(x => x.voice_path), ...[...raw.payments, ...raw.inventory_issues].map(x => x.signature_path),
];

async function loadAll(meId) {
  const results = await Promise.all(LOAD.map(([t, cols, order]) => selectAll(t, cols || '*', order || null)));
  const raw = Object.fromEntries(LOAD.map(([t], i) => [t, results[i]]));
  raw.meId = meId; raw.loadedAt = new Date().toISOString();
  raw.settings = raw.farm_settings[0] || { farm_name: NOO.name, approval_limit: null };
  await signPaths(PHOTO_PATHS(raw));
  if (raw.profiles.some(p => p.id === meId && p.status === 'active')) Snapshot.save(meId, raw);   // members only: opens the app with no signal
  return shape(raw);
}

/* Reload after a change. Several changes close together cause one reload. */
let reloadTimer = null, reloading = null;
async function reload() {
  if (!S?.meId) return;
  if (reloading) { await reloading; }
  reloading = loadAll(S.meId)
    .then(next => { S = next; PERMS = S.permList; if (ui.offline) { ui.offline = false; if (ui.authed) updateChrome(); } })
    .catch(err => { if (isNetworkError(err)) { ui.offline = true; if (ui.authed) updateChrome(); } else toast(`Could not refresh: ${err.message}`, 'bad'); })
    .finally(() => { reloading = null; });
  await reloading;
}
function reloadSoon() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(async () => {
    if (document.querySelector('#overlay .modal')) { reloadSoon(); return; }   // never redraw under an open form
    await reload(); keepScrollRender();
  }, 700);
}
function keepScrollRender() { const y = window.scrollY, m = $('#msgs'), my = m?.scrollTop, atBottom = m && m.scrollHeight - m.scrollTop - m.clientHeight < 40; render(); window.scrollTo(0, y); const n = $('#msgs'); if (n) n.scrollTop = atBottom ? n.scrollHeight : my; }

let liveChannel = null;
function startLive() {
  if (liveChannel) return;
  liveChannel = sb.channel('farm-live').on('postgres_changes', { event: '*', schema: 'public' }, () => reloadSoon()).subscribe();
}
function stopLive() { if (liveChannel) { sb.removeChannel(liveChannel); liveChannel = null; } }

/* ---------- writing ---------- */
/* Database errors come back in plain words already; this only tidies technical ones. */
function plainError(err) {
  const m = err?.message || String(err);
  if (/JWT|session/i.test(m)) return 'Your sign-in has expired. Please sign in again.';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'No internet connection. Please try again when you have signal.';
  if (/permission denied|row-level security/i.test(m)) return 'You are not allowed to do this.';
  return m.replace(/^.*?ERROR:\s*/, '');
}

/* Run a checked database action. Returns { ok, data }. On failure shows the reason and keeps the form open. */
async function act(fn, args = {}, okMessage = '') {
  const { data, error } = await sb.rpc(fn, args);
  if (error) { toast(plainError(error), 'bad'); return { ok: false }; }
  await reload();
  if (okMessage) toast(okMessage, 'ok');
  return { ok: true, data };
}

/* Upload photos or files into the person's own folder. Photos are made smaller first so they load fast on a farm connection.
   Uploads go three at a time: faster than one by one, gentle on a weak phone signal.
   Paths come back in the order the files were chosen. Several files show a running count. */
const UPLOAD_AT_ONCE = 3;
async function uploadOne(area, f) {
  const isImage = f.type.startsWith('image/');
  const body = isImage ? await (await fetch(await shrinkImage(f))).blob() : f;
  const ext = isImage ? 'jpg' : (f.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `${area}/${S.meId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from(NOO.bucket).upload(path, body, { contentType: isImage ? 'image/jpeg' : f.type || 'application/octet-stream', upsert: false });
  if (error) throw new Error(`Upload failed: ${plainError(error)}`);
  return path;
}
async function uploadFiles(area, files = []) {
  const paths = new Array(files.length);
  let next = 0, done = 0;
  const progress = files.length > 1 ? toast(`Uploading 0 of ${files.length} photos…`, '', { stay: true }) : null;
  const worker = async () => {
    while (next < files.length) {
      const i = next++;
      paths[i] = await uploadOne(area, files[i]);
      if (progress) progress.textContent = `Uploading ${++done} of ${files.length} photos…`;
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(UPLOAD_AT_ONCE, files.length) }, worker)); }
  finally { progress?.dismiss(); }
  return paths;
}
/* Upload, and show a message instead of breaking if it fails. Returns null on failure. */
async function tryUpload(area, files) {
  try { return await uploadFiles(area, files); } catch (e) { toast(e.message, 'bad'); return null; }
}
