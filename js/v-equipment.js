'use strict';
/* Equipment and stock: what should be on the farm, what was counted, and who has what. */

const invState = i => (i.counted < i.expected ? ['bad', `Short by ${i.expected - i.counted}`] : i.counted > i.expected ? ['info', `${i.counted - i.expected} extra`] : ['ok', 'OK']);
const expiryBadge = i => { if (!i.expiry) return ''; const n = diffDays(i.expiry); return n < 0 ? badge('Expired', 'bad') : n <= 30 ? badge(`Expires ${rel(n)}`, 'warn') : ''; };

Views.equipment = () => {
  const cat = ui.invCat;
  const items = S.inventory.filter(i => cat === 'all' || i.cat === cat);
  const short = S.inventory.filter(i => i.counted < i.expected).length;
  const acts = can('manage_inventory') ? `${btn(`${ico('check', 16)} Count stock`, 'inv.check', {}, 'primary')}${btn(`${ico('plus', 16)} Add item`, 'inv.add', {}, 'ghost')}` : '';
  return `${pageHead('Equipment and stock', 'What should be on the farm, what was last counted, and who is holding what.', acts + dlButton('equipment'))}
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
  <dl class="facts"><dt>Should be</dt><dd>${i.expected} ${esc(i.unit)}</dd><dt>Last counted</dt><dd>${i.counted} on ${esc(fmtStamp(i.checkedAt))} by ${esc(nameOf(i.checkedBy))}<br><small class="muted">The count includes what people have taken out.</small></dd><dt>Kept at</dt><dd>${esc(i.location)}</dd><dt>Condition</dt><dd>${esc(i.condition)}</dd>${i.expiry ? `<dt>Expires</dt><dd>${esc(fmtLong(i.expiry))}</dd>` : ''}</dl>
  <h4 class="sub">Who has it</h4>${i.issued.length ? `<ul class="mini">${i.issued.map(x => `<li><span class="grow">${person(x.user)} · ${x.qty} ${esc(i.unit)}<br><small class="muted">since ${esc(fmtLong(isoDay(x.ts)))}${x.note ? ' · ' + esc(x.note) : ''}</small>${signImage(x.signature, `Signed by ${firstName(x.user)}`)}</span>${can('manage_inventory') ? btn('Returned', 'inv.return', { id: x.id }, 'sm ghost') : ''}</li>`).join('')}</ul>` : '<p class="muted">Nobody. It is all in the store.</p>'}${historyHtml(i)}
  <div class="drawer-actions">${can('manage_inventory') ? btn('Give to someone', 'inv.issue', { id }, 'primary') : ''}${can('manage_inventory') ? btn(`${ico('edit', 14)} Edit`, 'inv.edit', { id }, 'ghost') : ''}</div>`);
}
function itemForm(i) {
  return `${field('Item name', inp('name', { value: i?.name || '', required: true, ph: 'Slashers' }))}${row2(field('Group', sel('cat', INV_CATS, i?.cat || 'Tools')), field('Kept at', inp('location', { value: i?.location || '', required: true, ph: 'Tool store' })))}
  ${row2(field('How many there should be', inp('expected', { type: 'number', min: 0, value: i?.expected ?? '', required: true })), field('Unit', inp('unit', { value: i?.unit || 'pcs', required: true })))}
  ${row2(field('Condition', inp('condition', { value: i?.condition || 'Good' })), field('Expiry date (medicines)', inp('expiry', { type: 'date', value: i?.expiry || '' })))}`;
}
const itemArgs = (d, id = null) => ({ p_id: id, p_name: d.name, p_category: d.cat, p_unit: d.unit, p_expected: num(d.expected), p_location: d.location, p_condition: d.condition, p_expiry: d.expiry || null });
Acts['inv.add'] = () => openModal({
  title: 'Add equipment or stock', body: itemForm(),
  onSubmit: async d => (await act('save_item', itemArgs(d), 'Added.')).ok || false,
});
Acts['inv.edit'] = d => {
  const i = S.inventory.find(x => x.id === d.id);
  openModal({ title: `Edit ${i.name}`, body: itemForm(i) + lockNote('Changes are saved with your name.'), onSubmit: async f => (await act('save_item', itemArgs(f, i.id), 'Saved. The change is recorded.')).ok || false });
};
Acts['inv.issue'] = d => {
  const i = S.inventory.find(x => x.id === d.id);
  openModal({ title: `Give ${i.name} to someone`, submit: 'Give', body: `${field('Who', sel('user', activeUsers().filter(u => u.role !== 'developer').map(u => [u.id, u.name])))}${field(`How many (${i.unit})`, inp('qty', { type: 'number', min: 1, value: 1, required: true }))}${field('Note', inp('note', { ph: 'For slashing the north pasture' }))}${signField('signature', 'Signature of the person taking it (optional)')}`,
    onSubmit: async (f, files) => (await record('issue_item', { p_id: i.id, p_person: f.user, p_qty: num(f.qty), p_note: f.note }, { files: { p_signature: { area: 'signatures', list: files.signature || [], one: true } }, label: `Gave ${num(f.qty)} ${i.unit} of ${i.name} to ${nameOf(f.user)}`, ok: 'Recorded.' })).ok || false });
};
Acts['inv.return'] = async d => {
  const item = S.inventory.find(i => i.issued.some(x => x.id === d.id));
  const r = await record('return_item', { p_issue: d.id }, { label: `Returned: ${item?.name || 'an item'}`, ok: 'Marked as returned.' });
  if (r.ok && !r.queued && item) openItem(item.id);
};

/* A stock count: type what you see, the app compares it with what should be there. */
/* A stock count: type what you find, including what people have taken out. Items that are missing are reported to the owner. */
Acts['inv.check'] = () => openModal({
  title: 'Count stock', wide: true, submit: 'Save count',
  body: `<p class="muted">Walk through the stores and type how many you find. Add what people have taken out (shown in the list). Missing items are reported to the owner.</p><div class="table-wrap"><table class="tbl count"><thead><tr><th>Item</th><th>Kept at</th><th class="r">Should be</th><th>Taken out</th><th>You counted</th></tr></thead><tbody>${S.inventory.map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.location)}</td><td class="r">${i.expected} ${esc(i.unit)}</td><td class="small">${i.issued.length ? esc(i.issued.map(x => `${x.qty} with ${firstName(x.user)}`).join(', ')) : '—'}</td><td><input class="mini-in" type="number" min="0" name="c_${i.id}" value="${i.counted}" aria-label="Counted ${esc(i.name)}"></td></tr>`).join('')}</tbody></table></div>`,
  onSubmit: async d => {
    let diffs = 0;
    for (const i of S.inventory) {
      const c = num(d['c_' + i.id]);
      const { error } = await sb.rpc('count_item', { p_id: i.id, p_counted: c, p_note: 'Stock count' });
      if (error) { toast(plainError(error), 'bad'); await reload(); return false; }
      if (c < i.expected) diffs++;
    }
    await reload();
    toast(diffs ? `${diffs} ${plural(diffs, 'item')} short. The owner has been told.` : 'Everything matches.', diffs ? '' : 'ok');
  },
});
