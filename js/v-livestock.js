'use strict';
/* Livestock: sections, counts that come only from recorded events, sick animals, and the daily report
   (the paper form, made clearer). */

const DISEASES = ['ECF (East Coast fever)', 'Foot rot', 'Mastitis', 'Eye infection', 'Mange', 'Pneumonia', 'Worms', 'Foot and mouth disease', 'Lumpy skin disease', 'Heartwater', 'Anaplasmosis', 'Bloat', 'Diarrhoea', 'Newcastle disease', 'Coccidiosis', 'Fowl pox'];
const SICK_STATUS = { treating: ['Under treatment', 'warn'], recovering: ['Recovering', 'info'], recovered: ['Recovered', 'ok'] };
const noPhoto = () => `<div class="photo ph">${ico('image', 28)}<span>No photo yet</span></div>`;
const sickTitle = s => { const c = findCat(s.cat)?.cat; return [c ? c.name : 'Animal', s.animal].filter(Boolean).join(' · ') + ((s.qty || 1) > 1 ? ` ×${s.qty}` : ''); };

Views.livestock = () => {
  const sec = sectionById(ui.section) || S.sections[0];
  ui.section = sec.id;
  const total = sectionTotal(sec), top = isTop(me().role);
  const inSec = e => findCat(e.cat)?.sec.id === sec.id;
  const events = S.events.filter(inSec).sort((a, b) => b.date.localeCompare(a.date) || b.ts.localeCompare(a.ts));
  const sick = S.sick.filter(s => s.sec === sec.id).sort((a, b) => (a.status === 'recovered') - (b.status === 'recovered') || b.since.localeCompare(a.since));
  const sales = events.filter(e => e.type === 'sale' && e.status !== 'voided' && canSeeSale(e));
  const reports = S.reports.filter(r => r.sec === sec.id).sort((a, b) => b.date.localeCompare(a.date));
  const needReport = !reports.some(r => r.date === today());
  const healthyN = sum(sec.cats, healthyCount), sickN = sum(sec.cats, sickNow);

  const actions = can('add_records') ? `${btn(`${ico('plus', 16)} Daily report`, 'liv.report', {}, 'primary')}${btn('Record birth, death or sale', 'liv.event', {})}${btn('New section', 'liv.sec.add', {}, 'ghost')}` : '';
  const head = pageHead('Livestock', 'Counts are worked out from recorded events, so nobody can type a wrong total.', actions);
  const secChips = `<div class="chips sections">${S.sections.map(s => `<button class="chip big ${s.id === sec.id ? 'on' : ''}" data-act="liv.pick" data-k="${s.id}"><span>${s.icon}</span> ${esc(s.name)} <b>${sectionTotal(s)}</b></button>`).join('')}</div>`;
  const counters = `<div class="counters">${sec.cats.map(c => `<div class="counter"><small>${esc(c.name)}</small><b class="num">${catCount(c)}</b></div>`).join('')}<div class="counter total"><small>Total ${esc(sec.name)}</small><b class="num">${total}</b></div></div>`;
  const nudge = needReport && can('add_records') ? `<div class="notice warn">${ico('alert', 18)}<span>No daily report for ${esc(sec.name)} today yet.</span>${btn('Write it now', 'liv.report', {}, 'sm')}</div>` : '';

  let panel = '';
  if (ui.livTab === 'healthy') panel = healthyPanel(sec, sick);
  else if (ui.livTab === 'sick') {
    panel = `${can('add_records') ? `<div class="bar-actions">${btn(`${ico('plus', 16)} Add a sick animal`, 'liv.sick.add', {}, 'sm')}</div>` : ''}${sick.length ? `<div class="cards">${sick.map(sickCard).join('')}</div>` : empty('No sick animals', 'Good news.')}`;
  } else if (ui.livTab === 'sold') panel = soldPanel(sec, sales, top);
  else if (ui.livTab === 'events') {
    panel = events.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th>What happened</th><th>Group</th><th class="r">How many</th><th>Note</th><th>By</th><th></th></tr></thead><tbody>${events.map(e => { const t = EVENT_TYPES[e.type], f = findCat(e.cat); const void_ = e.status === 'voided'; return `<tr class="${void_ ? 'void' : ''}"><td>${esc(fmtDay(e.date))}</td><td>${badge(t.label, t.tone)}${void_ ? ' ' + badge('Cancelled', 'bad') : ''}</td><td>${esc(f.cat.name)}</td><td class="r"><b>${t.sign > 0 ? '+' : '−'}${e.qty}</b></td><td class="note">${esc(e.note)}${e.price && canSeeSale(e) ? `<br><small class="muted">${ugx(e.price)}</small>` : ''}${void_ ? `<br><small class="bad-t">Reason: ${esc(e.voidReason)}</small>` : ''}</td><td>${person(e.by)}</td><td class="r">${editedBadge(e)}${!void_ && can('edit_records') ? `<button class="icon-btn sm" data-act="liv.event.edit" data-id="${e.id}" aria-label="Edit">${ico('edit', 16)}</button>` : ''}${!void_ && can('void_records') ? `<button class="icon-btn sm" data-act="liv.event.void" data-id="${e.id}" aria-label="Cancel record">${ico('ban', 16)}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No events yet', 'Births, deaths, sales and purchases will show here.');
  } else panel = reports.length ? `<div class="cards">${reports.map(r => reportCard(r)).join('')}</div>` : empty('No daily reports yet', '');

  const tabItems = [['healthy', `Healthy (${healthyN})`], ['sick', `Sick (${sickN})`], ['sold', `Sold (${sales.length})`], ['events', 'Births, deaths, sales'], ['reports', `Daily reports (${reports.length})`]];
  return `${head}${secChips}${counters}${nudge}${tabs(tabItems, ui.livTab, 'liv.tab')}<div class="panel">${panel}</div>`;
};

/* Healthy = the group's count minus the animals under treatment. It is worked out, never typed. */
function healthyPanel(sec, sick) {
  const photos = S.docs.filter(d => d.sec === sec.id && d.kind === 'image' && !d.priv).sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 6);
  const recovered = sick.filter(s => s.status === 'recovered').slice(0, 4);
  const cards = sec.cats.map(c => { const t = catCount(c), s = sickNow(c), h = healthyCount(c), pct = t ? Math.round((h / t) * 100) : 100;
    return `<article class="card health"><small class="muted">${esc(c.name)}</small><b class="big num">${h}</b><span class="muted small">healthy, out of ${t}</span><div class="hbar" role="img" aria-label="${pct} percent healthy"><i style="width:${pct}%"></i></div>${s ? `<button class="link" data-act="liv.tab" data-k="sick">${s} under care. See them</button>` : '<span class="pos small">None sick</span>'}</article>`; }).join('');
  return `<div class="cards health-grid">${cards}</div>
  <div class="bar-actions"><h4 class="sub grow">Recent photos of ${esc(sec.name.toLowerCase())}</h4>${can('add_records') ? btn(`${ico('camera', 16)} Add a photo`, 'liv.photo', {}, 'sm') : ''}</div>
  ${photos.length ? `<div class="gallery small">${photos.map(d => `<figure class="gcard">${zoomable(d.data, d.title)}<figcaption class="small"><b>${esc(d.title)}</b><br><span class="muted">${esc(fmtLong(isoDay(d.ts)))} · ${esc(firstName(d.by))}</span></figcaption></figure>`).join('')}</div>` : empty('No photos yet', 'A photo of healthy animals lets the owner see how they look.')}
  ${recovered.length ? `<h4 class="sub">Recently recovered</h4><ul class="plain">${recovered.map(s => `<li>${badge('Recovered', 'ok')} ${esc(sickTitle(s))}: ${esc(s.problem)}</li>`).join('')}</ul>` : ''}`;
}

function sickCard(s) {
  const [stLabel, stTone] = SICK_STATUS[s.status], photos = s.photos || [], last = photos.at(-1);
  return `<article class="card sick ${s.status}">${last ? `<div class="sick-photo">${zoomable(last.data, `Photo of ${sickTitle(s)}`)}<small class="muted">Latest photo, ${esc(fmtDay(isoDay(last.ts)))}</small>${photos.length > 1 ? `<div class="thumbs mini">${photos.slice(0, -1).map(p => zoomable(p.data, 'Earlier photo')).join('')}</div>` : ''}</div>` : noPhoto()}
  <div class="tile-head"><h4>${esc(sickTitle(s))}</h4>${badge(stLabel, stTone)}</div>
  <p class="disease"><span class="muted small">What is wrong</span><br><b>${esc(s.problem)}</b></p>
  ${s.signs ? `<p class="small"><span class="muted">Signs:</span> ${esc(s.signs)}</p>` : ''}<p><b>Treatment:</b> ${esc(s.treatment)}</p>
  <p class="muted small">Since ${esc(fmtDay(s.since))} · noted by ${esc(firstName(s.by))} ${editedBadge(s)}</p>
  ${can('edit_records') ? `<div class="card-actions">${btn('Update or add photo', 'liv.sick.edit', { id: s.id }, 'sm ghost')}</div>` : ''}${historyHtml(s)}</article>`;
}

/* Sold animals: a photo, the price and the buyer. The owner chooses whether everyone on the farm can see a sale. */
function soldPanel(sec, sales, top) {
  const year = sales.filter(e => e.date.slice(0, 4) === today().slice(0, 4)), money = sum(year, e => e.price || 0);
  const summary = `<div class="counters"><div class="counter"><small>Animals sold this year</small><b class="num">${sum(year, e => e.qty)}</b></div>${money ? `<div class="counter"><small>Money from these sales</small><b class="num">${esc(ugx(money))}</b></div>` : ''}</div>`;
  const cards = sales.map(e => { const c = findCat(e.cat).cat, ph = e.photos || [];
    return `<article class="card sale">${ph.length ? `<div class="sale-photo">${zoomable(ph[0], `${e.qty} ${c.name} sold`)}${ph.length > 1 ? `<div class="thumbs mini">${ph.slice(1).map(p => zoomable(p, 'Another photo of the sale')).join('')}</div>` : ''}</div>` : noPhoto()}
    <div class="tile-head"><h4>${e.qty} ${esc(c.name)} sold</h4>${e.vis === 'team' ? badge('Shared with everyone', 'ok') : badge(`${ico('lock', 12)} Owner side only`, 'mute')}</div>
    ${e.price ? `<p class="price"><b>${esc(ugx(e.price))}</b>${e.qty > 1 ? ` <span class="muted small">(${esc(ugx(e.price / e.qty))} each)</span>` : ''}</p>` : '<p class="muted small">No price recorded.</p>'}
    <p class="small"><span class="muted">Sold on</span> ${esc(fmtDay(e.date))}${e.buyer ? ` · <span class="muted">Buyer:</span> ${esc(e.buyer)}` : ''}</p>${e.note ? `<p class="small muted">${esc(e.note)}</p>` : ''}
    <p class="muted small">Recorded by ${esc(firstName(e.by))} ${editedBadge(e)}</p>
    <div class="card-actions">${top ? btn(e.vis === 'team' ? `${ico('lock', 14)} Make private` : `${ico('eye', 14)} Share with everyone`, 'liv.sale.share', { id: e.id }, 'sm ghost') : ''}${can('edit_records') ? btn(`${ico('camera', 14)} Add photo`, 'liv.sale.photo', { id: e.id }, 'sm ghost') : ''}</div></article>`; }).join('');
  return `${top ? '' : '<p class="muted small">You see the sales the owner has shared, and the ones you recorded yourself.</p>'}${sales.length ? `${summary}<div class="cards">${cards}</div>` : empty('No sales to show', 'Record a sale with “Record birth, death or sale”. Add a photo so the animal is easy to remember.')}`;
}

function reportCard(r) {
  const done = [['kraal', 'Kraal swept'], ['clean', 'Cleanliness'], ['calves', 'Calf check'], ['feed', 'Feed-out hours']];
  return `<article class="card report"><div class="tile-head"><h4>${esc(fmtLong(r.date))}</h4><span>${editedBadge(r)} ${person(r.by)}</span></div>
  <div class="rep-nums"><span><b>${r.snapshot.total}</b><small>animals</small></span><span><b>${r.birthsM + r.birthsF}</b><small>births (${r.birthsM}M ${r.birthsF}F)</small></span></div>
  <ul class="ticks">${done.map(([k, l]) => `<li class="${r.checks[k] ? 'yes' : 'no'}">${r.checks[k] ? '✓' : '✕'} ${l}</li>`).join('')}<li class="${r.water ? 'yes' : 'no'}">${r.water ? '✓' : '✕'} Water available</li><li class="yes">${esc(r.pasture)}</li></ul>
  ${r.treatments ? `<p><b>Treatment:</b> ${esc(r.treatments)}</p>` : ''}${r.comments ? `<p class="quote">${esc(r.comments)}</p>` : ''}
  ${r.photos?.length ? `<div class="thumbs">${r.photos.map(p => photo(p, 'Report photo')).join('')}</div>` : ''}
  ${can('edit_records') ? `<div class="card-actions">${btn(`${ico('edit', 14)} Edit`, 'liv.report.edit', { id: r.id }, 'sm ghost')}</div>` : ''}${historyHtml(r)}</article>`;
}

/* ---------- actions ---------- */
Acts['liv.pick'] = d => { ui.section = d.k; render(); };
Acts['liv.tab'] = d => { ui.livTab = d.k; render(); };

Acts['liv.sec.add'] = () => openModal({
  title: 'New livestock section',
  body: `${field('Name', inp('name', { required: true, ph: 'For example: Pigs, Rabbits, Ducks' }))}${field('Icon (one emoji)', inp('icon', { value: '🐾' }))}${field('Groups inside it', inp('cats', { required: true, ph: 'Boars, Sows, Piglets' }), 'Separate with commas. You can mark the young ones later.')}`,
  onSubmit: d => {
    const id = slug(d.name) || uid('sec');
    if (S.sections.some(s => s.id === id)) { toast('A section with this name already exists.', 'bad'); return false; }
    const cats = d.cats.split(',').map(x => x.trim()).filter(Boolean).map(n => ({ id: `${id}-${slug(n)}`, name: n, base: 0, young: /kid|lamb|calf|calves|chick|poult|piglet|kit|cub|duckling/i.test(n) }));
    S.sections.push({ id, name: d.name.trim(), icon: d.icon || '🐾', cats });
    log('created', 'Section', `Added livestock section “${d.name.trim()}”.`); save(); ui.section = id; toast('Section added. Use “Record birth, death or sale” to add the animals.');
  },
});

const SALE_FORMATS = { vis: v => VIS_LABEL[v] || VIS_LABEL.owner };
const SALE_LABELS = { type: 'Type', cat: 'Group', qty: 'How many', date: 'Date', note: 'Note', buyer: 'Buyer', vis: 'Who can see it' };

function salePart(e) {
  const seeIt = !e || canSeeSale(e);
  return `<div id="sale-part" ${e?.type === 'sale' ? '' : 'hidden'}>${field('Who bought it (optional)', inp('buyer', { value: seeIt ? e?.buyer || '' : '', ph: 'Name or place' }))}
  ${e ? '' : fileIn('photos', 'Photos of the animals sold', { multiple: true, hint: 'A clear photo of each animal lets the owner see what was sold.' })}
  ${isTop(me().role) ? field('Who can see this sale?', sel('vis', [['owner', `${VIS_LABEL.owner} (private)`], ['team', VIS_LABEL.team]], e?.vis || 'owner'), 'Sharing shows the photos, price and buyer to everyone on the farm. You can change it later.') : lockNote('Only the owner side sees the price and photos of a sale until the owner shares it.')}</div>`;
}
function eventForm(sec, e) {
  const cats = sec.cats.map(c => [c.id, `${c.name} (now ${catCount(c)})`]);
  const types = Object.entries(EVENT_TYPES).map(([k, v]) => [k, v.label]);
  const moneyOK = can('add_finance') && !e;
  return `${row2(field('What happened', sel('type', types, e?.type || 'birth', { change: 'liv.type' })), field('Which group', sel('cat', cats, e?.cat)))}
  ${row2(field('How many', inp('qty', { type: 'number', min: 1, value: e?.qty || 1, required: true })), field('Date', inp('date', { type: 'date', value: e?.date || today(), max: today(), required: true }), 'A past date is allowed. It will show as a late entry.'))}
  ${field('Note (for a death, write the cause)', area('note', e?.note || '', { rows: 2 }))}
  ${moneyOK ? `<div id="money-part" hidden>${row2(field('Total amount (UGX)', inp('price', { type: 'number', min: 0, inputmode: 'numeric' }), 'Adds a money record automatically.'), field('Transaction ID', inp('tx'), 'From the mobile money or bank message.'))}</div>` : ''}${salePart(e)}`;
}
Changes['liv.type'] = v => { const m = $('#money-part'); if (m) m.hidden = !['sale', 'purchase'].includes(v); const p = $('#sale-part'); if (p) p.hidden = v !== 'sale'; };

const notifySaleShared = (e, who = S.meId) => notify(activeUsers().map(u => u.id), `${firstName(who)} shared a sale: ${e.qty} ${findCat(e.cat).cat.name} sold.`, { view: 'livestock', sec: findCat(e.cat).sec.id, tab: 'sold' });

Acts['liv.event'] = () => {
  const sec = sectionById(ui.section);
  openModal({
    title: `Record an event: ${sec.name}`, body: eventForm(sec),
    onSubmit: async (d, files) => {
      const cat = sec.cats.find(c => c.id === d.cat), qty = Math.max(1, Math.floor(num(d.qty)));
      if (d.type === 'death' && !d.note.trim()) { toast('Please write the cause of death.', 'bad'); return false; }
      const sign = EVENT_TYPES[d.type].sign;
      if (sign < 0 && qty > catCount(cat)) { toast(`There are only ${catCount(cat)} in “${cat.name}”.`, 'bad'); return false; }
      const ev = { id: uid('e'), ts: nowIso(), date: d.date, cat: cat.id, type: d.type, qty, note: d.note.trim(), by: S.meId, status: 'ok', edits: [] };
      if (d.type === 'sale') {
        ev.buyer = (d.buyer || '').trim();
        ev.vis = isTop(me().role) && d.vis === 'team' ? 'team' : 'owner';
        ev.photos = await Promise.all((files.photos || []).slice(0, 4).map(f => shrinkImage(f)));
      }
      const price = num(d.price);
      if (price > 0 && ['sale', 'purchase'].includes(d.type)) { ev.price = price; addLedger({ type: d.type === 'sale' ? 'in' : 'out', cat: d.type === 'sale' ? (INCOME_CATS.find(c => c.toLowerCase().startsWith(sec.name.toLowerCase().slice(0, 4))) || 'Other income') : 'Livestock purchase', amount: price, date: d.date, desc: `${EVENT_TYPES[d.type].label} ${qty} ${cat.name.toLowerCase()}`, txId: d.tx || '', ev: ev.id }); }
      S.events.push(ev);
      log('created', 'Livestock', `${EVENT_TYPES[d.type].label}: ${qty} ${cat.name} (${sec.name}).`);
      if (ev.vis === 'team') notifySaleShared(ev);
      save(); toast(d.type === 'sale' ? 'Sale saved. The count is updated.' : 'Saved. The count is updated.');
    },
  });
};

Acts['liv.event.edit'] = d => {
  const e = S.events.find(x => x.id === d.id), sec = findCat(e.cat).sec;
  openModal({
    title: 'Edit event', body: eventForm(sec, e) + lockNote('The old values stay in the change history.'),
    onSubmit: f => {
      const qty = Math.max(1, Math.floor(num(f.qty)));
      const oldCat = findCat(e.cat).cat, newCat = sec.cats.find(c => c.id === f.cat);
      const delta = EVENT_TYPES[f.type].sign * qty - EVENT_TYPES[e.type].sign * e.qty;
      if (newCat.id === oldCat.id && catCount(newCat) + delta < 0) { toast('That would make the count negative.', 'bad'); return false; }
      const patch = { type: f.type, cat: f.cat, qty, date: f.date, note: f.note.trim() };
      if (f.type === 'sale') {
        if (canSeeSale(e)) patch.buyer = (f.buyer || '').trim();
        if (isTop(me().role)) patch.vis = f.vis === 'team' ? 'team' : 'owner';
      }
      const wasShared = e.vis === 'team';
      applyEdit(e, patch, 'Livestock', `Edited ${EVENT_TYPES[e.type].label} (${sec.name})`, SALE_LABELS, SALE_FORMATS);
      if (!wasShared && e.vis === 'team') notifySaleShared(e);
      save(); toast('Saved. The change is recorded.');
    },
  });
};
Acts['liv.sale.share'] = d => {
  const e = S.events.find(x => x.id === d.id); if (!e || !isTop(me().role)) return;
  const to = e.vis === 'team' ? 'owner' : 'team', c = findCat(e.cat).cat;
  applyEdit(e, { vis: to }, 'Livestock', `Sale of ${e.qty} ${c.name}`, SALE_LABELS, SALE_FORMATS);
  if (to === 'team') notifySaleShared(e);
  save(); toast(to === 'team' ? 'Shared. Everyone on the farm can see this sale.' : 'Now private. Only the owner side can see it.'); render();
};
Acts['liv.sale.photo'] = d => {
  const e = S.events.find(x => x.id === d.id), c = findCat(e.cat).cat;
  openModal({
    title: `Add photos: ${e.qty} ${c.name} sold`, body: fileIn('photos', 'Photos', { multiple: true }),
    onSubmit: async (f, files) => {
      const added = await Promise.all((files.photos || []).slice(0, 4).map(x => shrinkImage(x)));
      if (!added.length) { toast('Choose at least one photo.', 'bad'); return false; }
      e.photos = [...(e.photos || []), ...added].slice(0, 8);
      log('edited', 'Livestock', `Added ${added.length} ${plural(added.length, 'photo')} to the sale of ${e.qty} ${c.name}.`); save(); toast('Photos added.');
    },
  });
};
Acts['liv.event.void'] = d => {
  const e = S.events.find(x => x.id === d.id);
  askReason({ title: 'Cancel this record?', text: 'The record stays visible but no longer counts. The animal count goes back.', confirm: 'Cancel record', onDone: (_, note) => { e.status = 'voided'; e.voidReason = note; e.voidBy = S.meId; log('voided', 'Livestock', `Cancelled ${EVENT_TYPES[e.type].label} of ${e.qty}. Reason: ${note}`); save(); toast('Record cancelled.'); } });
};

/* ----- sick animals ----- */
const toPhotos = (files = []) => Promise.all(files.slice(0, 3).map(async f => ({ data: await shrinkImage(f), ts: nowIso(), by: S.meId })));
function sickForm(sec, s) {
  const cats = sec.cats.map(c => [c.id, `${c.name} (${healthyCount(c)} healthy)`]);
  return `${s ? '' : row2(field('Which group', sel('cat', cats)), field('How many animals', inp('qty', { type: 'number', min: 1, value: 1, required: true }), 'Use more than 1 if they have the same sickness.'))}
  ${field('Name or ear tag (optional)', inp('animal', { value: s?.animal || '', ph: 'Ear tag 14, or “the brown cow”' }))}
  ${field('What is wrong? (the disease)', inp('problem', { value: s?.problem || '', required: true, ph: 'Foot rot, ECF, mastitis…', list: 'diseases' }), 'Choose from the list or write your own. If you are not sure, write what you see.')}
  <datalist id="diseases">${DISEASES.map(d => `<option value="${esc(d)}">`).join('')}</datalist>
  ${field('What you can see (signs)', area('signs', s?.signs || '', { rows: 2, ph: 'Limping, not eating, watery eye…' }))}
  ${field('Treatment given', inp('treatment', { value: s?.treatment || '', required: true, ph: 'Penicillin…' }))}
  ${field('Status', sel('status', Object.entries(SICK_STATUS).map(([k, v]) => [k, v[0]]), s?.status || 'treating'))}
  ${fileIn('photos', s ? 'Add a new photo (shows how it is getting on)' : 'Photo of the sick animal', { multiple: true, hint: 'Take it in daylight, close enough to see the problem.' })}`;
}
Acts['liv.sick.add'] = () => {
  const sec = sectionById(ui.section);
  openModal({
    title: `Add a sick animal: ${sec.name}`, body: sickForm(sec),
    onSubmit: async (d, files) => {
      const cat = sec.cats.find(c => c.id === d.cat), qty = Math.max(1, Math.floor(num(d.qty)));
      if (qty > healthyCount(cat)) { toast(`Only ${healthyCount(cat)} healthy in “${cat.name}”.`, 'bad'); return false; }
      const photos = await toPhotos(files.photos);
      S.sick.push({ id: uid('s'), sec: sec.id, cat: cat.id, qty, animal: d.animal.trim(), problem: d.problem.trim(), signs: d.signs.trim(), treatment: d.treatment.trim(), since: today(), status: d.status, by: S.meId, photos, edits: [] });
      log('created', 'Sick animal', `${qty} ${cat.name}: ${d.problem.trim()} (${sec.name}).`);
      notify(activeUsers().filter(u => isTop(u.role) || u.role === 'manager').map(u => u.id), `${firstName(S.meId)} reported a sick animal: ${cat.name}, ${d.problem.trim()}.`, { view: 'livestock', sec: sec.id, tab: 'sick' });
      save(); ui.livTab = 'sick'; toast('Added. It now counts as under care, not healthy.');
    },
  });
};
Acts['liv.sick.edit'] = d => {
  const s = S.sick.find(x => x.id === d.id), sec = sectionById(s.sec);
  openModal({
    title: `Update: ${sickTitle(s)}`, body: sickForm(sec, s) + lockNote('Changes are saved with your name and the time.'),
    onSubmit: async (f, files) => {
      const changed = applyEdit(s, { animal: f.animal.trim(), problem: f.problem.trim(), signs: f.signs.trim(), treatment: f.treatment.trim(), status: f.status }, 'Sick animal', `Updated ${sickTitle(s)}`, { animal: 'Name or tag', problem: 'What is wrong', signs: 'Signs', treatment: 'Treatment', status: 'Status' }, { status: v => SICK_STATUS[v]?.[0] || v });
      const added = await toPhotos(files.photos);
      if (added.length) { s.photos = [...(s.photos || []), ...added]; log('edited', 'Sick animal', `Added ${added.length} ${plural(added.length, 'photo')} for ${sickTitle(s)}.`); }
      save(); toast(changed || added.length ? 'Saved. The change is recorded.' : 'Nothing changed.');
    },
  });
};
/* A photo of healthy animals goes to the Photos library, tagged with the section. */
Acts['liv.photo'] = () => {
  const sec = sectionById(ui.section);
  openModal({
    title: `Add a photo: ${sec.name}`, body: `${field('Title', inp('title', { value: `${sec.name}, ${fmtDay(today())}`, required: true }))}${fileIn('photo', 'Photo')}${field('Note (optional)', inp('note', { ph: 'All looking healthy' }))}`,
    onSubmit: async (d, files) => {
      const f = files.photo?.[0]; if (!f) { toast('Choose a photo.', 'bad'); return false; }
      S.docs.push({ id: uid('d'), sec: sec.id, title: d.title.trim(), cat: 'Farm photos', kind: 'image', data: await shrinkImage(f), mime: 'image/jpeg', by: S.meId, ts: nowIso(), note: d.note.trim(), priv: false, edits: [] });
      log('created', 'Photo', `Added a photo: ${d.title.trim()} (${sec.name}).`); save(); toast('Photo added. It also shows in Photos and documents.');
    },
  });
};

/* ----- daily report (the paper form) ----- */
function reportForm(sec, r) {
  const c = r?.checks || { kraal: true, clean: true, calves: true, feed: true };
  return `<p class="muted small">Today’s counts are filled in for you: <b>${sectionTotal(sec)} ${esc(sec.name.toLowerCase())}</b>. Births, deaths and sales are recorded as events so the total is always right.</p>
  ${row2(field('Date', inp('date', { type: 'date', value: r?.date || today(), max: today(), required: true })), field('Pasture / feeding', sel('pasture', ['Pasture available', 'Hay or concentrate fed', 'Zero grazing', 'No feed available'], r?.pasture)))}
  ${r ? '' : row2(field('Births today: males', inp('bm', { type: 'number', min: 0, value: 0 })), field('Births today: females', inp('bf', { type: 'number', min: 0, value: 0 })))}
  <fieldset class="checks"><legend>Done today</legend>${check('kraal', 'Kraal swept', c.kraal)}${check('clean', 'Cleanliness', c.clean)}${check('calves', 'Calf check', c.calves)}${check('feed', 'Feed-out hours kept', c.feed)}${check('water', 'Water available', r ? r.water : true)}</fieldset>
  ${field('Treatment given', area('treatments', r?.treatments || '', { rows: 3, ph: 'Which animal, which medicine, for what.' }))}${field('Comments', area('comments', r?.comments || '', { rows: 3, ph: 'Anything the owner should know.' }))}
  ${r ? '' : fileIn('photos', 'Photos (optional)', { multiple: true })}`;
}
Acts['liv.report'] = () => {
  const sec = sectionById(ui.section);
  openModal({
    title: `Daily report: ${sec.name}`, body: reportForm(sec), wide: true, submit: 'Send report',
    onSubmit: async (d, files) => {
      const photos = await Promise.all((files.photos || []).slice(0, 4).map(f => shrinkImage(f)));
      const bm = Math.max(0, Math.floor(num(d.bm))), bf = Math.max(0, Math.floor(num(d.bf)));
      [['m', bm], ['f', bf]].forEach(([sex, n]) => { const c = youngCat(sec, sex); if (n && c) S.events.push({ id: uid('e'), ts: nowIso(), date: d.date, cat: c.id, type: 'birth', qty: n, note: 'From the daily report.', by: S.meId, status: 'ok', edits: [] }); });
      S.reports.push({ id: uid('r'), sec: sec.id, date: d.date, ts: nowIso(), by: S.meId, snapshot: { total: sectionTotal(sec) }, birthsM: bm, birthsF: bf, treatments: d.treatments.trim(), checks: { kraal: d.kraal, clean: d.clean, calves: d.calves, feed: d.feed }, pasture: d.pasture, water: d.water, comments: d.comments.trim(), photos, edits: [] });
      log('created', 'Daily report', `Daily report for ${sec.name}, ${fmtLong(d.date)}.`);
      notify(activeUsers().filter(u => isTop(u.role) || u.role === 'manager').map(u => u.id), `${firstName(S.meId)} sent the ${sec.name} daily report.`, { view: 'livestock' });
      save(); ui.livTab = 'reports'; toast('Report sent.');
    },
  });
};
Acts['liv.report.edit'] = d => {
  const r = S.reports.find(x => x.id === d.id), sec = sectionById(r.sec);
  openModal({
    title: 'Edit daily report', body: reportForm(sec, r) + lockNote('Edits are saved with your name and the time.'), wide: true,
    onSubmit: f => {
      applyEdit(r, { date: f.date, pasture: f.pasture, treatments: f.treatments.trim(), comments: f.comments.trim(), water: f.water, checks: { kraal: f.kraal, clean: f.clean, calves: f.calves, feed: f.feed } }, 'Daily report', `Edited report of ${fmtLong(r.date)}`, { date: 'Date', pasture: 'Pasture', treatments: 'Treatment', comments: 'Comments', water: 'Water', checks: 'Checklist' });
      save(); toast('Saved. The change is recorded.');
    },
  });
};
