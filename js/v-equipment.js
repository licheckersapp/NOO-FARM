'use strict';
/* Equipment and stock: what should be on the farm, what was counted, and who has what. */

const invState = i => (i.counted < i.expected ? ['bad', `Short by ${i.expected - i.counted}`] : i.counted > i.expected ? ['info', `${i.counted - i.expected} extra`] : ['ok', 'OK']);
const expiryBadge = i => { if (!i.expiry) return ''; const n = diffDays(i.expiry); return n < 0 ? badge('Expired', 'bad') : n <= 30 ? badge(`Expires ${rel(n)}`, 'warn') : ''; };

Views.equipment = () => {
  const cat = ui.invCat;
  const items = S.inventory.filter(i => cat === 'all' || i.cat === cat);
  const short = S.inventory.filter(i => i.counted < i.expected).length;
  const acts = can('manage_inventory') ? `${btn(`${ico('check', 16)} Count stock`, 'inv.check', {}, 'primary')}${btn(`${ico('plus', 16)} Add item`, 'inv.add', {}, 'ghost')}` : '';
  return `${pageHead('Equipment and stock', 'What should be on the farm, what was last counted, and who is holding what.', acts)}
  ${short ? `<div class="notice warn">${ico('alert', 18)}<span><b>${short}</b> ${plural(short, 'item is', 'items are')} below the expected count.</span></div>` : ''}
  ${chips([['all', 'Everything'], ...INV_CATS.map(c => [c, c])], cat, 'inv.cat')}
  <div class="table-wrap"><table class="tbl"><thead><tr><th>Item</th><th>Kept at</th><th class="r">Should be</th><th class="r">Counted</th><th>Status</th><th>Last counted</th></tr></thead><tbody>${items.map(i => { const [tone, label] = invState(i); const away = sum(i.issued, x => x.qty); return `<tr class="click" data-act="inv.open" data-id="${i.id}" tabindex="0"><td><b>${esc(i.name)}</b> ${editedBadge(i)}${away ? `<br><small class="muted">${away} with ${esc(i.issued.map(x => firstName(x.user)).join(', '))}</small>` : ''}${i.condition !== 'Good' ? `<br><small class="warn-t">${esc(i.condition)}</small>` : ''}</td><td>${esc(i.location)}</td><td class="r">${i.expected} ${esc(i.unit)}</td><td class="r"><b>${i.counted}</b></td><td>${badge(label, tone)} ${expiryBadge(i)}</td><td>${esc(fmtLong(isoDay(i.checkedAt)))}<br><small class="muted">${esc(firstName(i.checkedBy))}</small></td></tr>`; }).join('')}</tbody></table></div>`;
};
Acts['inv.cat'] = d => { ui.invCat = d.k; render(); };
Acts['inv.open'] = d => openItem(d.id);

function openItem(id) {
  const i = S.inventory.find(x => x.id === id); if (!i) return;
  const [tone, label] = invState(i);
  openDrawer(i.name, `<p>${badge(label, tone)} ${expiryBadge(i)} ${editedBadge(i)}</p>
  <dl class="facts"><dt>Should be</dt><dd>${i.expected} ${esc(i.unit)}</dd><dt>Last counted</dt><dd>${i.counted} on ${esc(fmtStamp(i.checkedAt))} by ${esc(nameOf(i.checkedBy))}</dd><dt>Kept at</dt><dd>${esc(i.location)}</dd><dt>Condition</dt><dd>${esc(i.condition)}</dd>${i.expiry ? `<dt>Expires</dt><dd>${esc(fmtLong(i.expiry))}</dd>` : ''}</dl>
  <h4 class="sub">Who has it</h4>${i.issued.length ? `<ul class="mini">${i.issued.map((x, k) => `<li><span class="grow">${person(x.user)} · ${x.qty} ${esc(i.unit)}<br><small class="muted">since ${esc(fmtLong(isoDay(x.ts)))}${x.note ? ' · ' + esc(x.note) : ''}</small></span>${can('manage_inventory') ? btn('Returned', 'inv.return', { id, k }, 'sm ghost') : ''}</li>`).join('')}</ul>` : '<p class="muted">Nobody. It is all in the store.</p>'}${historyHtml(i)}
  <div class="drawer-actions">${can('manage_inventory') ? btn('Give to someone', 'inv.issue', { id }, 'primary') : ''}${can('edit_records') || can('manage_inventory') ? btn(`${ico('edit', 14)} Edit`, 'inv.edit', { id }, 'ghost') : ''}</div>`);
}
function itemForm(i) {
  return `${field('Item name', inp('name', { value: i?.name || '', required: true, ph: 'Slashers' }))}${row2(field('Group', sel('cat', INV_CATS, i?.cat || 'Tools')), field('Kept at', inp('location', { value: i?.location || '', required: true, ph: 'Tool store' })))}
  ${row2(field('How many there should be', inp('expected', { type: 'number', min: 0, value: i?.expected ?? '', required: true })), field('Unit', inp('unit', { value: i?.unit || 'pcs', required: true })))}
  ${row2(field('Condition', inp('condition', { value: i?.condition || 'Good' })), field('Expiry date (medicines)', inp('expiry', { type: 'date', value: i?.expiry || '' })))}`;
}
Acts['inv.add'] = () => openModal({
  title: 'Add equipment or stock', body: itemForm(),
  onSubmit: d => { S.inventory.push({ id: uid('i'), name: d.name.trim(), cat: d.cat, expected: num(d.expected), counted: num(d.expected), unit: d.unit.trim(), location: d.location.trim(), condition: d.condition.trim() || 'Good', issued: [], checkedAt: nowIso(), checkedBy: S.meId, expiry: d.expiry, edits: [] }); log('created', 'Equipment', `Added ${num(d.expected)} ${d.unit.trim()} of ${d.name.trim()}.`); save(); toast('Added.'); },
});
Acts['inv.edit'] = d => {
  const i = S.inventory.find(x => x.id === d.id);
  openModal({ title: `Edit ${i.name}`, body: itemForm(i) + lockNote('Changes are saved with your name.'), onSubmit: f => { applyEdit(i, { name: f.name.trim(), cat: f.cat, location: f.location.trim(), expected: num(f.expected), unit: f.unit.trim(), condition: f.condition.trim(), expiry: f.expiry }, 'Equipment', `Edited ${i.name}`, { name: 'Name', cat: 'Group', location: 'Kept at', expected: 'Should be', unit: 'Unit', condition: 'Condition', expiry: 'Expiry' }); save(); toast('Saved. The change is recorded.'); } });
};
Acts['inv.issue'] = d => {
  const i = S.inventory.find(x => x.id === d.id);
  openModal({ title: `Give ${i.name} to someone`, submit: 'Give', body: `${field('Who', sel('user', activeUsers().filter(u => u.role !== 'developer').map(u => [u.id, u.name])))}${field(`How many (${i.unit})`, inp('qty', { type: 'number', min: 1, value: 1, required: true }))}${field('Note', inp('note', { ph: 'For slashing the north pasture' }))}`,
    onSubmit: f => { i.issued.push({ user: f.user, qty: num(f.qty), ts: nowIso(), note: f.note.trim() }); log('issued', 'Equipment', `Gave ${num(f.qty)} ${i.name} to ${nameOf(f.user)}.`); notify(f.user, `You were given ${num(f.qty)} ${i.unit} of ${i.name}. Please return after use.`, { view: 'equipment' }); save(); toast('Recorded.'); } });
};
Acts['inv.return'] = d => { const i = S.inventory.find(x => x.id === d.id), x = i.issued[+d.k]; i.issued.splice(+d.k, 1); log('returned', 'Equipment', `${nameOf(x.user)} returned ${x.qty} ${i.name}.`); save(); toast('Marked as returned.'); openItem(i.id); render(); };

/* A stock count: type what you see, the app compares it with what should be there. */
Acts['inv.check'] = () => openModal({
  title: 'Count stock', wide: true, submit: 'Save count',
  body: `<p class="muted">Walk through the stores and type how many you see. Items that do not match will be flagged and saved in the audit trail.</p><div class="table-wrap"><table class="tbl count"><thead><tr><th>Item</th><th>Kept at</th><th class="r">Should be</th><th>You counted</th></tr></thead><tbody>${S.inventory.map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.location)}</td><td class="r">${i.expected} ${esc(i.unit)}</td><td><input class="mini-in" type="number" min="0" name="c_${i.id}" value="${i.counted}" aria-label="Counted ${esc(i.name)}"></td></tr>`).join('')}</tbody></table></div>`,
  onSubmit: d => {
    let diffs = 0;
    S.inventory.forEach(i => {
      const c = num(d['c_' + i.id]); i.checkedAt = nowIso(); i.checkedBy = S.meId;
      if (c !== i.counted) { applyEdit(i, { counted: c }, 'Equipment', `Stock count of ${i.name}`, { counted: 'Counted' }); }
      if (c !== i.expected) diffs++;
    });
    log('counted', 'Equipment', `Stock count finished. ${diffs ? `${diffs} ${plural(diffs, 'item does', 'items do')} not match.` : 'Everything matches.'}`);
    if (diffs) notify(approvers().map(u => u.id), `Stock count: ${diffs} ${plural(diffs, 'item does', 'items do')} not match.`, { view: 'equipment' });
    save(); toast(diffs ? `${diffs} ${plural(diffs, 'item')} flagged.` : 'Everything matches.');
  },
});
