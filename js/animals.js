'use strict';
/* Each animal with its ear tag (see migration 0013).
   Groups keep the counts; a tagged animal belongs to one group and has its own history, gathered from the records
   that name it: how it arrived, its moves between groups, sickness, its calves, and how it left.
   Tags are read with the camera (Scanner) or typed. The farm's own printed tags are QR codes holding a link to the
   animal, so any phone camera opens it in the app. */

const ANIMAL_STATUS = { on_farm: ['On the farm', 'ok'], sold: ['Sold', 'acc'], died: ['Died', 'bad'], gone: ['Left the farm', 'mute'], cancelled: ['Record cancelled', 'mute'] };
const SEX = { f: 'Female', m: 'Male' };
const animalById = id => S.animals.find(a => a.id === id);
const animalByTag = tag => S.animals.find(a => a.tag === normTag(tag) && a.status === 'on_farm');
const onFarm = (filter = () => true) => S.animals.filter(a => a.status === 'on_farm' && filter(a));
const taggedIn = catId => onFarm(a => a.cat === catId).length;
const openSick = a => S.sick.find(s => s.animalId === a.id && s.status !== 'recovered');
const tagLabel = a => `${a.tag}${a.name ? ` · ${a.name}` : ''}`;

/* "3 years 2 months", "5 months", "12 days" from the birth date. */
function ageText(born) {
  if (!born) return '';
  const days = -diffDays(born);
  if (days < 60) return `${days} ${plural(days, 'day')}`;
  const months = Math.floor(days / 30.44), y = Math.floor(months / 12), m = months % 12;
  return y ? `${y} ${plural(y, 'year')}${m ? ` ${m} ${plural(m, 'month')}` : ''}` : `${months} ${plural(months, 'month')}`;
}

/* ---------- the list, on the Livestock page ---------- */
function animalsPanel(sec) {
  const all = S.animals.filter(a => a.sec === sec.id), here = all.filter(a => a.status === 'on_farm');
  const show = ui.animalShow || 'on_farm', group = ui.animalGroup || 'all';
  const list = all.filter(a => (show === 'on_farm' ? a.status === 'on_farm' : a.status !== 'on_farm' && a.status !== 'cancelled') && (group === 'all' || a.cat === group))
    .sort((a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true }));
  const total = sectionTotal(sec);
  const tools = `<div class="bar-actions">${btn(`${ico('scan', 16)} Scan a tag`, 'animal.scan', {}, 'primary sm')}
    ${can('add_records') ? btn(`${ico('tag', 16)} Tag an animal`, 'animal.add', {}, 'sm') + btn(`${ico('move', 16)} Move between groups`, 'animal.move', {}, 'ghost sm') : ''}
    ${here.length ? btn(`${ico('print', 16)} Print tags`, 'animal.print', {}, 'ghost sm') : ''}</div>`;
  const note = `<p class="muted small">${here.length} of ${total} ${esc(sec.name.toLowerCase())} have tags. Untagged animals are still counted in their groups.</p>`;
  const filters = `<div class="filters">${chips([['all', 'All groups'], ...sec.cats.map(c => [c.id, `${c.name} (${taggedIn(c.id)})`])], group, 'animal.group')}
    ${chips([['on_farm', 'On the farm'], ['left', 'Left the farm']], show, 'animal.show')}
    <input type="search" class="search-in" placeholder="Find a tag or name" aria-label="Find a tag or name" data-filter="#animal-cards"></div>`;
  const cards = list.length ? `<div class="cards animals" id="animal-cards">${list.map(animalCard).join('')}</div>`
    : empty(show === 'on_farm' ? 'No tagged animals here yet' : 'None have left', show === 'on_farm' && can('add_records') ? 'Tap "Tag an animal" or scan a tag to start.' : '');
  return tools + note + filters + cards;
}

function animalCard(a) {
  const c = findCat(a.cat)?.cat, sick = openSick(a), st = ANIMAL_STATUS[a.status];
  return `<button class="acard" data-act="animal.open" data-id="${a.id}" data-search="${esc(`${a.tag} ${a.name} ${a.marks}`.toLowerCase())}">
    ${a.photo ? photo(a.photo, a.tag, 'thumb') : `<span class="atag-ph" aria-hidden="true">${ico('tag', 22)}</span>`}
    <span class="grow"><b class="atag">${esc(a.tag)}</b>${a.name ? ` <span>${esc(a.name)}</span>` : ''}<br>
    <small class="muted">${esc(c?.name || '')}${a.sex ? ` · ${SEX[a.sex]}` : ''}${a.born ? ` · ${ageText(a.born)}` : ''}</small></span>
    ${a.status !== 'on_farm' ? badge(st[0], st[1]) : sick ? badge('Sick', 'bad') : ''}</button>`;
}

/* Typing in a list's search box hides the cards that do not match, without redrawing the page (the keyboard stays open). */
document.addEventListener('input', e => {
  const box = e.target.dataset?.filter && $(e.target.dataset.filter); if (!box) return;
  const q = e.target.value.trim().toLowerCase();
  [...box.children].forEach(c => { c.hidden = q && !(c.dataset.search || '').includes(q); });
});

Acts['animal.group'] = d => { ui.animalGroup = d.k; render(); };
Acts['animal.show'] = d => { ui.animalShow = d.k; render(); };

/* ---------- one animal ---------- */
function openAnimal(id) {
  const a = animalById(id); if (!a) return;
  const f = findCat(a.cat), mother = a.mother && animalById(a.mother), calves = S.animals.filter(x => x.mother === a.id && x.status !== 'cancelled');
  const sick = openSick(a), st = ANIMAL_STATUS[a.status], here = a.status === 'on_farm';
  const facts = [['Group', `${f?.sec.name || ''} · ${f?.cat.name || ''}`], ['Sex', SEX[a.sex] || '—'], ['Born', a.born ? `${fmtLong(a.born)} (${ageText(a.born)})` : '—'],
    ['Mother', mother ? `<button class="link" data-act="animal.open" data-id="${mother.id}">${esc(tagLabel(mother))}</button>` : '—'],
    ['Breed', esc(a.breed) || '—'], ['How to tell it apart', esc(a.marks) || '—'], ['Tagged', `${esc(fmtStamp(a.ts))} by ${esc(nameOf(a.by))}`]];
  const acts = here ? [
    can('edit_records') ? btn(`${ico('edit', 14)} Edit`, 'animal.edit', { id: a.id }, 'ghost') : '',
    can('add_records') ? btn(`${ico('move', 14)} Move`, 'animal.move', { id: a.id }, 'ghost') : '',
    can('add_records') && !sick ? btn(`${ico('alert', 14)} Sick`, 'animal.sick', { id: a.id }, 'ghost') : '',
    can('add_records') ? btn('Sold, died or left', 'animal.leave', { id: a.id }, 'ghost') : '',
    btn(`${ico('print', 14)} Print tag`, 'animal.print', { id: a.id }, 'ghost')].join('') : '';
  openDrawer(`Animal ${a.tag}`, `<div class="animal-head">${a.photo ? zoomable(a.photo, `${a.tag} ${a.name}`, 'large') : ''}
      <div><b class="atag big">${esc(a.tag)}</b>${a.name ? `<span class="aname">${esc(a.name)}</span>` : ''}<br>${badge(st[0], st[1])} ${sick ? badge(`Sick: ${esc(sick.problem)}`, 'bad') : ''} ${editedBadge(a)}</div></div>
    <dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
    ${a.note ? `<p>${esc(a.note)}</p>` : ''}
    ${calves.length ? `<h4 class="sub">Calves (${calves.length})</h4><div class="chips">${calves.map(c => `<button class="chip" data-act="animal.open" data-id="${c.id}">${esc(tagLabel(c))}</button>`).join('')}</div>` : ''}
    <h4 class="sub">History</h4>${animalTimeline(a)}
    ${historyHtml(a)}
    <div class="drawer-actions">${acts}</div>`);
}
Acts['animal.open'] = d => openAnimal(d.id);

/* Everything that happened to this animal, newest first, from the records that name it. */
function animalTimeline(a) {
  const items = [];
  const ev = a.arrived && S.events.find(e => e.id === a.arrived);
  if (ev) items.push([ev.date, `${ev.type === 'birth' ? 'Born' : 'Bought'} into ${findCat(ev.cat)?.cat.name || ''}${ev.status === 'voided' ? ' (record cancelled)' : ''}`, ev.type === 'birth' ? 'ok' : 'info']);
  items.push([isoDay(a.ts), `Tagged ${a.tag} by ${nameOf(a.by)}`, 'mute']);
  S.moves.filter(m => m.animalIds.includes(a.id)).forEach(m => items.push([m.date, `Moved from ${findCat(m.from)?.cat.name} to ${findCat(m.to)?.cat.name}${m.reason ? `: ${m.reason}` : ''}${m.status === 'voided' ? ' (cancelled)' : ''}`, 'info']));
  S.sick.filter(s => s.animalId === a.id).forEach(s => items.push([s.since, `Sick: ${s.problem}. Treatment: ${s.treatment} (${SICK_STATUS[s.status][0].toLowerCase()})`, s.status === 'recovered' ? 'ok' : 'bad']));
  S.animals.filter(x => x.mother === a.id && x.status !== 'cancelled').forEach(c => items.push([c.born || isoDay(c.ts), `Gave birth to ${tagLabel(c)}`, 'ok']));
  S.events.filter(e => e.animalIds.includes(a.id)).forEach(e => items.push([e.date, `${EVENT_TYPES[e.type].label}${e.note ? `: ${e.note}` : ''}${e.status === 'voided' ? ` (cancelled: ${e.voidReason})` : ''}`, EVENT_TYPES[e.type].tone]));
  items.sort((x, y) => y[0].localeCompare(x[0]));
  return `<ul class="timeline">${items.map(([d, t, tone]) => `<li class="${tone}"><small class="muted">${esc(fmtDay(d))}</small><span>${esc(t)}</span></li>`).join('')}</ul>`;
}

/* ---------- tag an animal ---------- */
/* A tag box with a camera button beside it: the scanned tag fills the box. */
const tagInput = (name, o = {}) => `<div class="tag-in">${inp(name, { ...o, ph: o.ph || 'e.g. UG 001' })}<button type="button" class="btn ghost" data-act="animal.scanInto" data-k="${name}" aria-label="Scan the tag">${ico('scan', 18)}</button></div>`;
Acts['animal.scanInto'] = async d => {
  const tag = await Scanner.scan(); if (!tag) return;
  const box = $(`#modal-form [name="${d.k}"]`); if (box) { box.value = tag; box.dispatchEvent(new Event('input', { bubbles: true })); }
};

function animalForm(sec, a, presetTag = '') {
  const cats = sec.cats.map(c => [c.id, `${c.name} (${taggedIn(c.id)} of ${catCount(c)} tagged)`]);
  const mother = a?.mother && animalById(a.mother);
  return `${row2(field('Ear tag number', tagInput('tag', { value: a?.tag || presetTag, required: true })), a ? field('Group', `<input value="${esc(findCat(a.cat)?.cat.name)}" disabled>`, 'Change the group with Move.') : field('Group', sel('cat', cats, ui.animalGroup && ui.animalGroup !== 'all' ? ui.animalGroup : undefined)))}
    ${row2(field('Name (optional)', inp('name', { value: a?.name || '', ph: 'Nalongo' })), field('Sex', sel('sex', [['', 'Not sure'], ['f', 'Female'], ['m', 'Male']], a?.sex || '')))}
    ${row2(field('Born (optional)', inp('born', { type: 'date', value: a?.born || '', max: today() })), field("Mother's tag (optional)", tagInput('mother', { value: mother?.tag || '' })))}
    ${row2(field('Breed (optional)', inp('breed', { value: a?.breed || '', ph: 'Ankole, Friesian, cross…' })), field('How to tell it apart (optional)', inp('marks', { value: a?.marks || '', ph: 'Colour, horns, marks' })))}
    ${fileIn('photo', a?.photo ? 'New photo (optional)' : 'Photo (optional)', { one: true })}
    ${field('Note (optional)', area('note', a?.note || '', { rows: 2 }))}`;
}

Acts['animal.add'] = (d = {}) => {
  const sec = sectionById(ui.section);
  openModal({
    title: `Tag an animal: ${sec.name}`, body: `${animalForm(sec, null, d.tag || '')}<p class="muted small">The animal must already be counted in its group. For a new calf or a bought animal, record the birth or purchase and write its tag there.</p>`, submit: 'Save the tag',
    onSubmit: async (f, files) => (await record('register_animal', {
      p_tag: f.tag, p_category: f.cat, p_name: f.name, p_sex: f.sex || null, p_born_on: f.born || null, p_mother_tag: f.mother, p_breed: f.breed, p_marks: f.marks, p_note: f.note,
    }, { files: { p_photo: { area: 'animals', list: files.photo || [], one: true } }, label: `Tag ${normTag(f.tag)}`, ok: `Tag ${normTag(f.tag)} saved.` })).ok || false,
  });
};

Acts['animal.edit'] = d => {
  const a = animalById(d.id), sec = sectionById(a.sec);
  openModal({
    title: `Edit ${a.tag}`, body: animalForm(sec, a) + lockNote('The old values stay in the change history.'),
    onSubmit: async (f, files) => {
      const paths = await tryUpload('animals', files.photo || []); if (paths === null) return false;
      return (await act('edit_animal', { p_id: a.id, p_tag: f.tag, p_name: f.name, p_sex: f.sex || null, p_born_on: f.born || null, p_mother_tag: f.mother,
        p_breed: f.breed, p_marks: f.marks, p_note: f.note, p_photo: paths[0] || null }, 'Saved. The change is recorded.')).ok || false;
    },
  });
};

/* ---------- scan: find the animal, or tag a new one ---------- */
Acts['animal.scan'] = async () => {
  const tag = await Scanner.scan(); if (!tag) return;
  showAnimalByTag(tag);
};
function showAnimalByTag(tag) {
  const a = animalByTag(tag) || S.animals.filter(x => x.tag === normTag(tag)).sort((x, y) => y.ts.localeCompare(x.ts))[0];
  if (a) { if (a.sec) ui.section = a.sec; openAnimal(a.id); return; }
  if (!can('add_records')) { toast(`No animal has tag ${normTag(tag)}.`, 'bad'); return; }
  confirmBox({ title: `Tag ${normTag(tag)} is new`, text: 'No animal on the farm has this tag yet. Tag an animal with it now?', confirm: 'Tag an animal',
    onYes: () => { setTimeout(() => Acts['animal.add']({ tag: normTag(tag) }), 0); return true; } });
}

/* ---------- move between groups ---------- */
/* Tagged animals in the "from" group can be ticked; then the number is how many are ticked. */
const tickList = (catId, chosen = []) => {
  const list = onFarm(a => a.cat === catId).sort((x, y) => x.tag.localeCompare(y.tag, undefined, { numeric: true }));
  return list.length ? `<div class="tick-list">${list.map(a => `<label class="check"><input type="checkbox" name="animal" value="${a.id}" ${chosen.includes(a.id) ? 'checked' : ''}> <span>${esc(tagLabel(a))}</span></label>`).join('')}</div>
    <button type="button" class="link" data-act="animal.scanTick">${ico('scan', 14)} Scan tags to tick them</button>` : '<p class="muted small">No tagged animals in this group.</p>';
};
const tickedAnimals = () => $$('#modal-form input[name="animal"]:checked').map(i => i.value);
Acts['animal.scanTick'] = async () => {
  const tag = await Scanner.scan(); if (!tag) return;
  const box = $$('#modal-form input[name="animal"]').find(i => animalById(i.value)?.tag === tag);
  if (box) { box.checked = true; toast(`${tag} ticked.`, 'ok'); } else toast(`${tag} is not in this group.`, 'bad');
};
Changes['animal.from'] = v => { const t = $('#tick-part'); if (t) t.innerHTML = tickList(v); };

Acts['animal.move'] = d => {
  const a = d?.id && animalById(d.id), sec = sectionById(a?.sec || ui.section);
  const from = a?.cat || sec.cats.find(c => catCount(c) > 0)?.id || sec.cats[0]?.id;
  const cats = sec.cats.map(c => [c.id, `${c.name} (${catCount(c)})`]);
  openModal({
    title: a ? `Move ${a.tag}` : `Move animals: ${sec.name}`, submit: 'Move',
    body: `${row2(field('From', sel('from', cats, from, { change: 'animal.from' })), field('To', sel('to', cats, sec.cats.find(c => c.id !== from)?.id)))}
      ${row2(field('Date', inp('date', { type: 'date', value: today(), max: today(), required: true })), field('Why', sel('reason', ['Grown up', 'Weaned', 'Mixed up when counted', 'Other'], 'Grown up')))}
      ${field('Tagged animals moving', `<div id="tick-part">${tickList(from, a ? [a.id] : [])}</div>`)}
      ${field('Or how many (untagged)', inp('qty', { type: 'number', min: 1, ph: 'Only if none are ticked' }))}
      <p class="muted small">Both group counts change together. Tagged animals keep their history.</p>`,
    onSubmit: async f => {
      const ids = tickedAnimals(), qty = ids.length || Math.floor(num(f.qty));
      if (!qty) { toast('Tick the animals, or write how many.', 'bad'); return false; }
      return (await record('move_animals', { p_from: f.from, p_to: f.to, p_qty: qty, p_date: f.date, p_reason: f.reason, p_animal_ids: ids },
        { label: `Move ${qty} from ${findCat(f.from)?.cat.name} to ${findCat(f.to)?.cat.name}`, ok: 'Moved. Both counts are updated.' })).ok || false;
    },
  });
};

/* ---------- sick, or leaving: the usual forms, with the animal chosen ---------- */
Acts['animal.sick'] = d => { const a = animalById(d.id); ui.section = a.sec; Acts['liv.sick.add']({ animal: a.id }); };
Acts['animal.leave'] = d => { const a = animalById(d.id); ui.section = a.sec; Acts['liv.event']({ animal: a.id }); };

/* ---------- printed tags ---------- */
/* A sheet of QR tags with the tag number in big letters, to print and fix on collars or boards.
   Scanning one with any phone camera opens the animal in the app. */
Acts['animal.print'] = async d => {
  const list = d?.id ? [animalById(d.id)] : onFarm(a => a.sec === ui.section && (!ui.animalGroup || ui.animalGroup === 'all' || a.cat === ui.animalGroup))
    .sort((x, y) => x.tag.localeCompare(y.tag, undefined, { numeric: true }));
  if (!list.length) return;
  try { await loadScript('js/vendor/qrcode-generator-1.4.4.js'); } catch { toast('The QR maker could not load. Check your connection.', 'bad'); return; }
  const w = window.open('', '_blank');
  if (!w) { toast('Your browser blocked the new tab. Allow pop-ups for this site.', 'bad'); return; }
  const qr = text => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); };
  w.document.write(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Ear tags · ${esc(NOO.shortName)}</title>
<style>body{font:12px system-ui,sans-serif;margin:16px;color:#17221C}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(52mm,1fr));gap:4mm}
.t{border:1px dashed #999;border-radius:3mm;padding:3mm;text-align:center;break-inside:avoid}.t svg{width:36mm;height:36mm}.n{font:800 20px Georgia,serif;letter-spacing:.04em;margin-top:1mm}
.s{color:#555}.noprint{margin:0 0 12px;padding:10px 14px;background:#FAEFD6;border-radius:10px}@media print{.noprint{display:none}}</style></head><body>
<div class="noprint">${list.length} ${plural(list.length, 'tag')}. Print on sticker paper or card, cut along the lines, and cover with clear tape against rain. <button onclick="print()">Print</button></div>
<div class="grid">${list.map(a => `<div class="t">${qr(animalLink(a.tag))}<div class="n">${esc(a.tag)}</div><div class="s">${esc([a.name, findCat(a.cat)?.cat.name].filter(Boolean).join(' · '))}</div><div class="s">${esc(NOO.name)}</div></div>`).join('')}</div></body></html>`);
  w.document.close();
};

/* A link to an animal (from a scanned farm tag) opens it once the farm has loaded. */
function openAnimalFromLink(hash = location.hash) {
  const m = hash.match(/^#animal\/(.+)$/); if (!m || !ui.authed) return false;
  showAnimalByTag(decodeURIComponent(m[1]));
  return true;
}
window.addEventListener('hashchange', () => { if (openAnimalFromLink()) history.replaceState(history.state, '', `${location.pathname}#${ui.view}`); });
