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
  const head = pageHead('Livestock', 'Counts are worked out from recorded events, so nobody can type a wrong total.', actions + dlButton(ui.livTab === 'sick' ? 'sick' : ui.livTab === 'reports' ? 'reports' : 'livestock'));
  const secChips = `<div class="chips sections">${S.sections.map(s => `<button class="chip big ${s.id === sec.id ? 'on' : ''}" data-act="liv.pick" data-k="${s.id}"><span>${s.icon}</span> ${esc(s.name)} <b>${showTotal(s)}</b></button>`).join('')}</div>`;
  const counter = c => (c.counted
    ? `<div class="counter"><small>${esc(c.name)}</small><b class="num">${catCount(c)}</b></div>`
    : `<div class="counter todo"><small>${esc(c.name)}</small><b class="num">—</b><span class="tiny-note">Not counted yet</span></div>`);
  const counters = `<div class="counters">${sec.cats.map(counter).join('')}<div class="counter total"><small>Total ${esc(sec.name)}</small><b class="num">${showTotal(sec)}</b>${sectionCounted(sec) && top ? `<button class="link tiny on-dark" data-act="liv.count">Correct a count</button>` : ''}</div></div>`;
  const uncounted = sec.cats.filter(c => !c.counted);
  const countNote = !sec.cats.length ? `<div class="notice info">${ico('alert', 18)}<span>${esc(sec.name)} has no groups yet.</span></div>`
    : !uncounted.length ? ''
    : top ? `<div class="notice warn">${ico('alert', 18)}<span><b>${uncounted.length === sec.cats.length ? `The ${esc(sec.name.toLowerCase())} have not been counted yet.` : `${uncounted.length} ${plural(uncounted.length, 'group is', 'groups are')} not counted yet.`}</b> Count them once. After that, births, deaths and sales keep the numbers right by themselves.</span>${btn('Record the head count', 'liv.count', {}, 'sm primary')}</div>`
    : `<div class="notice info">${ico('alert', 18)}<span>Waiting for the owner to record the first head count of the ${esc(sec.name.toLowerCase())}.</span></div>`;
  const nudge = needReport && can('add_records') ? `<div class="notice warn">${ico('alert', 18)}<span>No daily report for ${esc(sec.name)} today yet.</span>${btn('Write it now', 'liv.report', {}, 'sm')}</div>` : '';

  let panel = '';
  if (ui.livTab === 'animals') panel = animalsPanel(sec);
  else if (ui.livTab === 'healthy') panel = healthyPanel(sec, sick);
  else if (ui.livTab === 'sick') {
    panel = `${can('add_records') ? `<div class="bar-actions">${btn(`${ico('plus', 16)} Add a sick animal`, 'liv.sick.add', {}, 'sm')}</div>` : ''}${sick.length ? `<div class="cards">${sick.map(sickCard).join('')}</div>` : empty('No sick animals', 'Good news.')}`;
  } else if (ui.livTab === 'sold') panel = soldPanel(sec, sales, top);
  else if (ui.livTab === 'events') {
    panel = events.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th>What happened</th><th>Group</th><th class="r">How many</th><th>Note</th><th>By</th><th></th></tr></thead><tbody>${events.map(e => { const t = EVENT_TYPES[e.type], f = findCat(e.cat); const void_ = e.status === 'voided'; return `<tr class="${void_ ? 'void' : ''}"><td>${esc(fmtDay(e.date))}</td><td>${badge(t.label, t.tone)}${void_ ? ' ' + badge('Cancelled', 'bad') : ''}</td><td>${esc(f.cat.name)}</td><td class="r"><b>${t.sign > 0 ? '+' : '−'}${e.qty}</b></td><td class="note">${esc(e.note)}${e.price && canSeeSale(e) ? `<br><small class="muted">${ugx(e.price)}</small>` : ''}${void_ ? `<br><small class="bad-t">Reason: ${esc(e.voidReason)}</small>` : ''}</td><td>${person(e.by)}</td><td class="r">${editedBadge(e)}${!void_ && can('edit_records') ? `<button class="icon-btn sm" data-act="liv.event.edit" data-id="${e.id}" aria-label="Edit">${ico('edit', 16)}</button>` : ''}${!void_ && can('void_records') ? `<button class="icon-btn sm" data-act="liv.event.void" data-id="${e.id}" aria-label="Cancel record">${ico('ban', 16)}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No events yet', 'Births, deaths, sales and purchases will show here.');
  } else panel = reports.length ? `<div class="cards">${reports.map(r => reportCard(r)).join('')}</div>` : empty('No daily reports yet', '');

  const tabItems = [['animals', `Animals with tags (${onFarm(a => a.sec === sec.id).length})`], ['healthy', `Healthy (${healthyN})`], ['sick', `Sick (${sickN})`], ['sold', `Sold (${sales.length})`], ['events', 'Births, deaths, sales'], ['reports', `Daily reports (${reports.length})`]];
  return `${head}${secChips}${countNote}${counters}${nudge}${tabs(tabItems, ui.livTab, 'liv.tab')}<div class="panel">${panel}</div>`;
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
  ${s.signs ? `<p class="small"><span class="muted">Signs:</span> ${esc(s.signs)}</p>` : ''}<p><b>Treatment:</b> ${esc(s.treatment)}</p>${voicePlayer(s.voice)}${mapLink(s.lat, s.lng, 'Where it was found')}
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
  ${r.photos?.length ? `<div class="thumbs">${r.photos.map(p => zoomable(p, 'Report photo')).join('')}</div>` : ''}${voicePlayer(r.voice)}${mapLink(r.lat, r.lng, 'Where it was sent from')}
  ${can('edit_records') ? `<div class="card-actions">${btn(`${ico('edit', 14)} Edit`, 'liv.report.edit', { id: r.id }, 'sm ghost')}</div>` : ''}${historyHtml(r)}</article>`;
}

/* ---------- actions ---------- */
Acts['liv.pick'] = d => { ui.section = d.k; render(); };
Acts['liv.tab'] = d => { ui.livTab = d.k; render(); };

Acts['liv.sec.add'] = () => openModal({
  title: 'New livestock section',
  body: `${field('Name', inp('name', { required: true, ph: 'For example: Pigs, Rabbits, Ducks' }))}${field('Icon (one emoji)', inp('icon', { value: '🐾' }))}${field('Groups inside it', inp('cats', { required: true, ph: 'Boars, Sows, Piglets' }), 'Separate with commas. Each group starts at 0; record purchases or births to add animals, or ask the owner to set a starting count.')}`,
  onSubmit: async d => {
    const groups = d.cats.split(',').map(x => x.trim()).filter(Boolean).map(name => ({ name, count: 0, young: /kid|lamb|calf|calves|chick|poult|piglet|kit|cub|duckling/i.test(name) }));
    const r = await act('add_section', { p_name: d.name, p_icon: d.icon, p_groups: groups }, 'Section added.');
    if (!r.ok) return false;
    ui.section = r.data;
  },
});

/* Head count (owner side): how many animals are in each group today. The first count needs no reason; a correction does.
   After that, births, deaths and sales keep every number right by themselves. */
Acts['liv.count'] = () => {
  const sec = sectionById(ui.section);
  const anyCounted = sec.cats.some(c => c.counted);
  openModal({
    title: `Head count: ${sec.name}`, submit: 'Save head count',
    body: `<p class="muted small">Count the animals in each group today and type the numbers. Leave a box empty if you have not counted that group yet.</p>
      <div class="count-list">${sec.cats.map(c => `<label class="count-row"><span><b>${esc(c.name)}</b><small class="muted">${c.counted ? `Now ${catCount(c)}` : 'Not counted yet'}</small></span><input class="mini-in" type="number" min="0" inputmode="numeric" name="c_${c.id}" value="${c.counted ? catCount(c) : ''}" aria-label="${esc(c.name)}"></label>`).join('')}</div>
      ${anyCounted ? field('Why are you changing a count? (needed only when correcting)', area('reason', '', { rows: 2, ph: 'Recount on 1 December with Kato' })) : ''}`,
    onSubmit: async d => {
      const counts = sec.cats.filter(c => d['c_' + c.id] !== '' && d['c_' + c.id] !== undefined)
        .map(c => ({ category: c.id, count: Math.floor(num(d['c_' + c.id])), counted: c.counted, now: catCount(c) }))
        .filter(x => !x.counted || x.count !== x.now);
      if (!counts.length) { toast('Nothing to save: type at least one new number.', 'bad'); return false; }
      if (counts.some(x => x.counted) && (d.reason || '').trim().length < 3) { toast('Please write why a count is being corrected.', 'bad'); return false; }
      return (await act('record_head_count', { p_counts: counts.map(({ category, count }) => ({ category, count })), p_reason: d.reason || '' }, 'Head count saved.')).ok || false;
    },
  });
};

function salePart(e) {
  const seeIt = !e || canSeeSale(e);
  return `<div id="sale-part" ${e?.type === 'sale' ? '' : 'hidden'}>${field('Who bought it (optional)', inp('buyer', { value: seeIt ? e?.buyer || '' : '', ph: 'Name or place' }))}
  ${e ? '' : fileIn('photos', 'Photos of the animals sold', { multiple: true, hint: 'A clear photo of each animal lets the owner see what was sold.' })}
  ${isTop(me().role) ? field('Who can see this sale?', sel('vis', [['owner', `${VIS_LABEL.owner} (private)`], ['team', VIS_LABEL.team]], e?.vis || 'owner'), 'Sharing shows the photos, price and buyer to everyone on the farm. You can change it later.') : lockNote('Only the owner side sees the price and photos of a sale until the owner shares it.')}</div>`;
}
/* a: a tagged animal this record is about (opened from the animal), so the form starts on its group and it is ticked. */
function eventForm(sec, e, a) {
  const cats = sec.cats.map(c => [c.id, `${c.name} (now ${catCount(c)})`]);
  const types = Object.entries(EVENT_TYPES).map(([k, v]) => [k, v.label]);
  const moneyOK = can('add_finance') && !e;
  const type = e?.type || (a ? 'sale' : 'birth'), cat = e?.cat || a?.cat || sec.cats[0]?.id;
  return `${row2(field('What happened', sel('type', types, type, { change: 'liv.type' })), field('Which group', sel('cat', cats, cat, { change: 'liv.cat' })))}
  ${e ? '' : `<div id="tag-part">${eventTagPart(type, cat, a ? [a.id] : [])}</div>`}
  ${row2(field('How many', inp('qty', { type: 'number', min: 1, value: e?.qty || 1, required: true })), field('Date', inp('date', { type: 'date', value: e?.date || today(), max: today(), required: true }), 'A past date is allowed. It will show as a late entry.'))}
  ${field('Note (for a death, write the cause)', area('note', e?.note || '', { rows: 2 }))}
  ${moneyOK ? `<div id="money-part" hidden>${row2(field('Total amount (UGX)', inp('price', { type: 'number', min: 0, inputmode: 'numeric' }), 'Adds a money record automatically.'), field('Transaction ID', inp('tx'), 'From the mobile money or bank message.'))}</div>` : ''}${salePart(e)}`;
}
Changes['liv.type'] = v => { const m = $('#money-part'); if (m) m.hidden = !['sale', 'purchase'].includes(v); const p = $('#sale-part'); if (p) p.hidden = v !== 'sale'; refreshTagPart(); };
Changes['liv.cat'] = () => refreshTagPart();
/* Which tagged animals left (sale, death, out), or the tags of animals that arrived (birth, purchase). */
function eventTagPart(type, catId, chosen = []) {
  if (EVENT_TYPES[type].sign < 0) return taggedIn(catId) ? field('Tagged animals that left (optional)', tickList(catId, chosen), 'If you tick animals, the number is how many are ticked.') : '';
  return `${field(type === 'birth' ? 'Tags for the newborns (optional)' : 'Tags for the new animals (optional)', inp('newTags', { ph: 'UG 120, UG 121' }), 'Separate several tags with commas.')}
    ${type === 'birth' && onFarm(a => findCat(a.cat)?.sec.id === findCat(catId)?.sec.id && a.sex !== 'm').length ? field("Mother's tag (optional)", tagInput('mother')) : ''}`;
}
function refreshTagPart() { const t = $('#tag-part'), f = $('#modal-form'); if (t && f) t.innerHTML = eventTagPart(f.type.value, f.cat.value); }

Acts['liv.event'] = (opt = {}) => {
  const a = opt.animal && animalById(opt.animal), sec = sectionById(a?.sec || ui.section);
  openModal({
    title: a ? `${a.tag}: sold, died or left` : `Record an event: ${sec.name}`, body: eventForm(sec, null, a),
    onSubmit: async (d, files) => {
      const ids = EVENT_TYPES[d.type].sign < 0 ? tickedAnimals() : [];
      const qty = ids.length || Math.max(1, Math.floor(num(d.qty))), cat = findCat(d.cat)?.cat;
      if (EVENT_TYPES[d.type].sign < 0 && !cat?.counted) { toast(`“${cat?.name}” is not counted yet. The owner records the head count first.`, 'bad'); return false; }
      const r = await record('add_livestock_event', {
        p_category: d.cat, p_type: d.type, p_qty: qty, p_date: d.date, p_note: d.note, p_price: num(d.price) || null, p_tx: d.tx || '',
        p_buyer: d.buyer || '', p_visibility: d.vis || 'owner', p_animal_ids: ids,
        p_new_tags: EVENT_TYPES[d.type].sign > 0 ? String(d.newTags || '').split(',').map(normTag).filter(Boolean) : [], p_mother_tag: d.mother || '',
      }, { files: { p_photos: { area: 'sales', list: d.type === 'sale' ? files.photos || [] : [], stamped: true } },
        label: `${EVENT_TYPES[d.type].label}: ${qty} ${cat?.name || ''}`, ok: d.type === 'sale' ? 'Sale saved. The count is updated.' : 'Saved. The count is updated.' });
      return r.ok || false;
    },
  });
};

Acts['liv.event.edit'] = d => {
  const e = S.events.find(x => x.id === d.id), sec = findCat(e.cat).sec;
  openModal({
    title: 'Edit event', body: eventForm(sec, e) + lockNote('The old values stay in the change history.'),
    onSubmit: async f => (await act('edit_livestock_event', {
      p_id: e.id, p_category: f.cat, p_type: f.type, p_qty: Math.max(1, Math.floor(num(f.qty))), p_date: f.date, p_note: f.note,
      p_buyer: f.type === 'sale' && canSeeSale(e) ? f.buyer || '' : null, p_visibility: f.vis || null,
    }, 'Saved. The change is recorded.')).ok || false,
  });
};
Acts['liv.sale.share'] = async d => {
  const e = S.events.find(x => x.id === d.id); if (!e || !isTop(me().role)) return;
  const to = e.vis === 'team' ? 'owner' : 'team';
  const r = await act('edit_livestock_event', { p_id: e.id, p_category: e.cat, p_type: e.type, p_qty: e.qty, p_date: e.date, p_note: e.note, p_buyer: null, p_visibility: to },
    to === 'team' ? 'Shared. Everyone on the farm can see this sale.' : 'Now private. Only the owner side can see it.');
  if (r.ok) render();
};
Acts['liv.sale.photo'] = d => {
  const e = S.events.find(x => x.id === d.id), c = findCat(e.cat).cat;
  openModal({
    title: `Add photos: ${e.qty} ${c.name} sold`, body: fileIn('photos', 'Photos', { multiple: true }),
    onSubmit: async (f, files) => {
      if (!files.photos?.length) { toast('Choose at least one photo.', 'bad'); return false; }
      const paths = await tryUpload('sales', files.photos); if (!paths) return false;
      return (await act('add_sale_photos', { p_event: e.id, p_paths: paths }, 'Photos added.')).ok || false;
    },
  });
};
Acts['liv.event.void'] = d => {
  askReason({ title: 'Cancel this record?', text: 'The record stays visible but no longer counts. The animal count goes back.', confirm: 'Cancel record',
    onDone: async (_, note) => (await act('void_livestock_event', { p_id: d.id, p_reason: note }, 'Record cancelled.')).ok || false });
};

/* ----- sick animals ----- */
function sickForm(sec, s, a) {
  const cats = sec.cats.map(c => [c.id, `${c.name} (${healthyCount(c)} healthy)`]);
  const tagged = onFarm(x => x.sec === sec.id && !openSick(x)).sort((x, y) => x.tag.localeCompare(y.tag, undefined, { numeric: true }));
  if (a) return `<input type="hidden" name="animalId" value="${a.id}"><p><b class="atag">${esc(a.tag)}</b> ${esc(a.name)} · ${esc(findCat(a.cat)?.cat.name)}</p>${sickFields(s)}`;
  return `${s ? '' : `${tagged.length ? field('Tagged animal (optional)', sel('animalId', [['', 'Not tagged, or several animals'], ...tagged.map(x => [x.id, tagLabel(x)])], ''), 'Choosing one fills in its group.') : ''}
    ${row2(field('Which group', sel('cat', cats)), field('How many animals', inp('qty', { type: 'number', min: 1, value: 1, required: true }), 'Use more than 1 if they have the same sickness.'))}`}
  ${field('Name or ear tag (optional)', inp('animal', { value: s?.animal || '', ph: 'Ear tag 14, or “the brown cow”' }))}${sickFields(s)}`;
}
function sickFields(s) {
  return `
  ${field('What is wrong? (the disease)', inp('problem', { value: s?.problem || '', required: true, ph: 'Foot rot, ECF, mastitis…', list: 'diseases' }), 'Choose from the list or write your own. If you are not sure, write what you see.')}
  <datalist id="diseases">${DISEASES.map(d => `<option value="${esc(d)}">`).join('')}</datalist>
  ${field('What you can see (signs)', area('signs', s?.signs || '', { rows: 2, ph: 'Limping, not eating, watery eye…' }))}
  ${field('Treatment given', inp('treatment', { value: s?.treatment || '', required: true, ph: 'Penicillin…' }))}
  ${field('Status', sel('status', Object.entries(SICK_STATUS).map(([k, v]) => [k, v[0]]), s?.status || 'treating'))}
  ${fileIn('photos', s ? 'Add a new photo (shows how it is getting on)' : 'Photo of the sick animal', { multiple: true, hint: 'Take it in daylight, close enough to see the problem.' })}
  ${s ? '' : voiceField('voice', 'Voice note: say what you see')}
  ${s ? '' : gpsField('Helps find the animal again, and shows where it fell sick.')}`;
}
Acts['liv.sick.add'] = (opt = {}) => {
  const a = opt.animal && animalById(opt.animal), sec = sectionById(a?.sec || ui.section);
  openModal({
    title: a ? `${a.tag} is sick` : `Add a sick animal: ${sec.name}`, body: sickForm(sec, null, a),
    onSubmit: async (d, files) => {
      const tagged = d.animalId && animalById(d.animalId);   // a tagged animal: the farm fills in its group and counts one
      const r = await record('add_sick_case', { p_category: tagged ? tagged.cat : d.cat, p_qty: tagged ? 1 : Math.max(1, Math.floor(num(d.qty))), p_animal: d.animal || '', p_problem: d.problem,
        p_signs: d.signs, p_treatment: d.treatment, p_status: d.status, p_animal_id: d.animalId || null, ...gpsArgs(d) }, { files: { p_photos: { area: 'sick', list: files.photos || [] }, p_voice: { area: 'voice', list: files.voice || [], one: true } },
        label: `Sick: ${tagged ? tagged.tag : d.animal || findCat(d.cat)?.cat?.name || 'animal'}, ${d.problem}`, ok: 'Added. It now counts as under care, not healthy.' });
      if (!r.ok) return false;
      ui.livTab = 'sick';
    },
  });
};
Acts['liv.sick.edit'] = d => {
  const s = S.sick.find(x => x.id === d.id), sec = sectionById(s.sec);
  openModal({
    title: `Update: ${sickTitle(s)}`, body: sickForm(sec, s) + lockNote('Changes are saved with your name and the time.'),
    onSubmit: async (f, files) => {
      return (await record('update_sick_case', { p_id: s.id, p_animal: f.animal, p_problem: f.problem, p_signs: f.signs, p_treatment: f.treatment, p_status: f.status },
        { files: { p_new_photos: { area: 'sick', list: files.photos || [] } }, label: `Update: ${sickTitle(s)}`, ok: 'Saved. The change is recorded.' })).ok || false;
    },
  });
};
/* A photo of healthy animals goes to the Photos library, tagged with the section. */
Acts['liv.photo'] = () => {
  const sec = sectionById(ui.section);
  openModal({
    title: `Add photos: ${sec.name}`, body: `${field('Title', inp('title', { value: `${sec.name}, ${fmtDay(today())}`, required: true }))}${fileIn('photo', 'Photos')}${field('Note (optional)', inp('note', { ph: 'All looking healthy' }))}<p class="muted small">They also show in Photos and documents.</p>`,
    onSubmit: async (d, files) => {
      if (!files.photo?.length) { toast('Choose a photo.', 'bad'); return false; }
      return addDocuments(files.photo, { title: d.title, cat: 'Farm photos', section: sec.id, priv: false, note: d.note });
    },
  });
};

/* ----- daily report (the paper form) ----- */
/* The section's most recent report: a new report starts with the same feeding. */
const lastReport = secId => S.reports.filter(x => x.sec === secId).sort((a, b) => b.date.localeCompare(a.date))[0];
function reportForm(sec, r) {
  const c = r?.checks || { kraal: true, clean: true, calves: true, feed: true };
  return `<p class="muted small">Today’s counts are filled in for you: <b>${sectionTotal(sec)} ${esc(sec.name.toLowerCase())}</b>. Births, deaths and sales are recorded as events so the total is always right.</p>
  ${row2(r ? field('Date', `<p class="static">${esc(fmtLong(r.date))}</p>`) : field('Date', inp('date', { type: 'date', value: today(), max: today(), required: true })), field('Pasture / feeding', sel('pasture', ['Pasture available', 'Hay or concentrate fed', 'Zero grazing', 'No feed available'], r?.pasture || lastReport(sec.id)?.pasture)))}
  ${r ? '' : row2(field('Births today: males', inp('bm', { type: 'number', min: 0, value: 0 })), field('Births today: females', inp('bf', { type: 'number', min: 0, value: 0 })))}
  <fieldset class="checks"><legend>Done today</legend>${check('kraal', 'Kraal swept', c.kraal)}${check('clean', 'Cleanliness', c.clean)}${check('calves', 'Calf check', c.calves)}${check('feed', 'Feed-out hours kept', c.feed)}${check('water', 'Water available', r ? r.water : true)}</fieldset>
  ${field('Treatment given', area('treatments', r?.treatments || '', { rows: 3, ph: 'Which animal, which medicine, for what.' }))}${field('Comments', area('comments', r?.comments || '', { rows: 3, ph: 'Anything the owner should know.' }))}
  ${r ? '' : fileIn('photos', 'Photos (optional)', { multiple: true })}
  ${r ? '' : voiceField('voice', 'Voice note (optional)')}
  ${r ? '' : gpsField()}`;
}
Acts['liv.report'] = () => {
  const sec = sectionById(ui.section);
  openModal({
    title: `Daily report: ${sec.name}`, body: reportForm(sec), wide: true, submit: 'Send report',
    onSubmit: async (d, files) => {
      const r = await record('add_daily_report', { p_section: sec.id, p_date: d.date, p_births_m: Math.max(0, Math.floor(num(d.bm))), p_births_f: Math.max(0, Math.floor(num(d.bf))),
        p_treatments: d.treatments, p_checks: { kraal: d.kraal, clean: d.clean, calves: d.calves, feed: d.feed }, p_pasture: d.pasture, p_water: d.water,
        p_comments: d.comments, ...gpsArgs(d) }, { files: { p_photos: { area: 'reports', list: files.photos || [] }, p_voice: { area: 'voice', list: files.voice || [], one: true } }, label: `Daily report: ${sec.name}, ${fmtDay(d.date)}`, ok: 'Report sent.' });
      if (!r.ok) return false;
      ui.livTab = 'reports';
    },
  });
};
Acts['liv.report.edit'] = d => {
  const r = S.reports.find(x => x.id === d.id), sec = sectionById(r.sec);
  openModal({
    title: 'Edit daily report', body: reportForm(sec, r) + lockNote('Edits are saved with your name and the time.'), wide: true,
    onSubmit: async f => (await act('edit_daily_report', { p_id: r.id, p_treatments: f.treatments, p_checks: { kraal: f.kraal, clean: f.clean, calves: f.calves, feed: f.feed },
      p_pasture: f.pasture, p_water: f.water, p_comments: f.comments }, 'Saved. The change is recorded.')).ok || false,
  });
};
