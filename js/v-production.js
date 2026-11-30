'use strict';
/* Production: milk records, prices and the projection calculator, and land / crops. */

Views.production = () => {
  const body = ui.prodTab === 'milk' ? milkTab() : ui.prodTab === 'calc' ? calcTab() : landTab();
  return `${pageHead('Production', 'What the farm makes, what it sells for, and what it could earn.')}${tabs([['milk', 'Milk and prices'], ['calc', 'Calculator'], ['land', 'Land and crops']], ui.prodTab, 'prod.tab')}<div class="panel">${body}</div>`;
};
Acts['prod.tab'] = d => { ui.prodTab = d.k; render(); };

/* ---------- milk ---------- */
function milkTab() {
  const days = lastDays(14), vals = days.map(d => milkLitres(milkOn(d)));
  const milk = productById('p_milk');
  const rows = S.milk.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14);
  const week = sum(lastDays(7), d => milkLitres(milkOn(d)));
  return `<div class="grid3"><div class="card stat"><small>Average per day (7 days)</small><b class="num">${avgMilk(7).toFixed(1)} L</b></div><div class="card stat"><small>Milk this week</small><b class="num">${week} L</b></div>
  <div class="card stat"><small>Price now</small><b class="num">${ugx(milk.price)} <em>per ${esc(milk.unit)}</em></b>${can('set_prices') ? btn('Change price', 'prod.price', { id: milk.id }, 'sm ghost') : lockNote('Only people with price permission can change it.')}</div></div>
  <section class="card"><div class="tile-head"><h3>Litres per day, last 14 days</h3>${can('add_records') ? btn(`${ico('plus', 16)} Add milk record`, 'milk.add', {}, 'primary sm') : ''}</div>${barChart(vals, days.map(d => fmtDay(d).split(' ').slice(1).join(' ')), { hi: 13, fmt: v => v + ' L' })}</section>
  <div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th class="r">Morning</th><th class="r">Evening</th><th class="r">Total</th><th class="r">Cows milked</th><th class="r">Per cow</th><th>By</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(fmtDay(r.date))}</td><td class="r">${r.am} L</td><td class="r">${r.pm} L</td><td class="r"><b>${milkLitres(r)} L</b></td><td class="r">${r.cows}</td><td class="r">${(milkLitres(r) / Math.max(1, r.cows)).toFixed(1)} L</td><td>${person(r.by)}</td><td class="r">${editedBadge(r)}${can('edit_records') ? `<button class="icon-btn sm" data-act="milk.edit" data-id="${r.id}" aria-label="Edit">${ico('edit', 16)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
  ${milk.history.length ? `<p class="muted small">Price history: ${milk.history.slice().reverse().map(h => `${ugx(h.price)} (from ${esc(fmtLong(isoDay(h.ts)))})`).join(' → ')}</p>` : ''}`;
}
function milkForm(r) {
  return `${field('Date', inp('date', { type: 'date', value: r?.date || today(), max: today(), required: true }))}${row2(field('Morning (litres)', inp('am', { type: 'number', min: 0, step: '0.1', value: r?.am ?? '', required: true })), field('Evening (litres)', inp('pm', { type: 'number', min: 0, step: '0.1', value: r?.pm ?? '', required: true })))}${field('Cows milked', inp('cows', { type: 'number', min: 1, value: r?.cows || 12, required: true }))}`;
}
Acts['milk.add'] = () => openModal({
  title: 'Add milk record', body: milkForm(),
  onSubmit: d => {
    if (S.milk.some(m => m.date === d.date)) { toast('A milk record for this date already exists. Edit it instead.', 'bad'); return false; }
    S.milk.push({ id: uid('m'), date: d.date, am: num(d.am), pm: num(d.pm), cows: Math.floor(num(d.cows)), by: S.meId, edits: [] });
    log('created', 'Milk', `Milk ${fmtLong(d.date)}: ${num(d.am) + num(d.pm)} litres from ${Math.floor(num(d.cows))} cows.`); save(); toast('Saved.');
  },
});
Acts['milk.edit'] = d => {
  const r = S.milk.find(x => x.id === d.id);
  openModal({ title: 'Edit milk record', body: milkForm(r) + lockNote('The old numbers stay in the change history.'), onSubmit: f => { applyEdit(r, { am: num(f.am), pm: num(f.pm), cows: Math.floor(num(f.cows)) }, 'Milk', `Edited milk of ${fmtLong(r.date)}`, { am: 'Morning', pm: 'Evening', cows: 'Cows' }); save(); toast('Saved. The change is recorded.'); } });
};
Acts['prod.price'] = d => {
  const p = productById(d.id);
  openModal({ title: `Price of ${p.name}`, body: `${field(`New price per ${p.unit} (UGX)`, inp('price', { type: 'number', min: 1, value: p.price, required: true }))}<p class="muted small">The old price (${ugx(p.price)}) stays in the price history.</p>`, onSubmit: f => { setPrice(p, num(f.price)); } });
};
function setPrice(p, price) {
  if (price === p.price) return;
  log('changed', 'Price', `${p.name} price changed from ${ugx(p.price)} to ${ugx(price)}.`);
  p.history.push({ ts: nowIso(), price, by: S.meId }); p.price = price; save(); toast('Price updated.');
}

/* ---------- calculator ---------- */
function calcTab() {
  const costs = sum(approvedLedger().filter(e => e.type === 'out' && e.date > addDays(today(), -30)), e => e.amount);
  const rows = S.products.map(p => `<tr data-p="${p.id}"><td><b>${esc(p.name)}</b><br><small class="muted">per ${esc(p.unit)}</small></td>
    <td><input class="mini-in" type="number" min="0" step="0.1" value="${p.perDay}" data-calc="q" aria-label="${esc(p.name)} per day"></td>
    <td><input class="mini-in" type="number" min="0" step="100" value="${p.price}" data-calc="p" aria-label="${esc(p.name)} price" ${can('set_prices') ? '' : 'disabled'}></td>
    <td class="r" data-o="day"></td><td class="r" data-o="week"></td><td class="r" data-o="month"></td><td class="r" data-o="year"></td></tr>`).join('');
  return `<p class="muted">Change the numbers to see what the farm could earn. Nothing is saved until you press Save.</p>
  <div class="table-wrap"><table class="tbl calc" id="calc"><thead><tr><th>Product</th><th>Amount per day</th><th>Price (UGX)</th><th class="r">Per day</th><th class="r">Per week</th><th class="r">Per month</th><th class="r">Per year</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td colspan="3"><b>Total income</b></td><td class="r" data-t="day"></td><td class="r" data-t="week"></td><td class="r" data-t="month"></td><td class="r" data-t="year"></td></tr></tfoot></table></div>
  <div class="grid3"><div class="card stat"><small>Spent in the last 30 days (checked records)</small><b class="num">${ugx(costs)}</b></div><div class="card stat"><small>Left per month after recent spending</small><b class="num" id="calc-profit">—</b></div><div class="card stat"><small>Left per year, same pace</small><b class="num" id="calc-profit-y">—</b></div></div>
  <p class="muted small">Month = 30 days, year = 365 days. “Left” = income above minus the last 30 days of spending. Animal sales are not in this projection, so the real balance can be higher. Example: 30 litres × UGX 800 = UGX 24,000 a day.</p>
  <div class="bar-actions">${can('set_prices') ? btn('Save these amounts and prices', 'calc.save', {}, 'primary') : lockNote('You can try numbers, but only people with price permission can save them.')}${can('set_prices') ? btn(`${ico('plus', 14)} Add a product`, 'calc.product', {}, 'ghost') : ''}</div>`;
}
function calcUpdate() {
  const tbl = $('#calc'); if (!tbl) return;
  const tot = { day: 0, week: 0, month: 0, year: 0 };
  $$('tbody tr', tbl).forEach(tr => {
    const q = num($('[data-calc=q]', tr).value), p = num($('[data-calc=p]', tr).value), day = q * p;
    const v = { day, week: day * 7, month: day * 30, year: day * 365 };
    Object.entries(v).forEach(([k, x]) => { $(`[data-o=${k}]`, tr).textContent = ugx(x); tot[k] += x; });
  });
  Object.entries(tot).forEach(([k, x]) => { $(`[data-t=${k}]`, tbl).innerHTML = `<b>${ugx(x)}</b>`; });
  const costs = sum(approvedLedger().filter(e => e.type === 'out' && e.date > addDays(today(), -30)), e => e.amount);
  $('#calc-profit').textContent = ugx(tot.month - costs); $('#calc-profit-y').textContent = ugx(tot.year - (costs / 30) * 365);
}
document.addEventListener('input', e => { if (e.target.dataset?.calc) calcUpdate(); });
Acts['calc.save'] = () => {
  $$('#calc tbody tr').forEach(tr => { const p = productById(tr.dataset.p); p.perDay = num($('[data-calc=q]', tr).value); const np = num($('[data-calc=p]', tr).value); if (np > 0) setPrice(p, np); });
  log('changed', 'Calculator', 'Saved new daily amounts for the projection.'); save(); toast('Saved.');
};
Acts['calc.product'] = () => openModal({
  title: 'Add a product', body: `${field('Name', inp('name', { required: true, ph: 'Goat milk, Honey, Manure…' }))}${row2(field('Sold per', inp('unit', { required: true, ph: 'litre, kg, tray' })), field('Price (UGX)', inp('price', { type: 'number', min: 1, required: true })))}${field('Typical amount per day', inp('perDay', { type: 'number', min: 0, step: '0.1', value: 1 }))}`,
  onSubmit: d => { S.products.push({ id: uid('p'), name: d.name.trim(), unit: d.unit.trim(), price: num(d.price), perDay: num(d.perDay), history: [{ ts: nowIso(), price: num(d.price), by: S.meId }], edits: [] }); log('created', 'Product', `Added product “${d.name.trim()}” at ${ugx(num(d.price))}.`); save(); toast('Product added.'); },
});

/* ---------- land and crops ---------- */
function landTab() {
  const acres = sum(S.plots, p => p.acres);
  return `<div class="bar-actions"><b>${acres} acres in total</b>${can('add_records') ? btn(`${ico('plus', 16)} Add a plot`, 'plot.add', {}, 'primary sm') : ''}</div>
  <div class="cards">${S.plots.map(p => `<article class="card"><div class="tile-head"><h4>${esc(p.name)}</h4>${badge(esc(p.status), p.status === 'Needs slashing' ? 'warn' : 'ok')}</div><p class="big-s"><b>${p.acres}</b> acres · ${esc(p.use)}</p><p class="muted small">${p.planted ? `Planted ${esc(fmtLong(p.planted))}` : 'No planting date'}${p.harvest ? ` · harvest about ${esc(fmtLong(p.harvest))} (${esc(rel(diffDays(p.harvest)))})` : ''}</p>${editedBadge(p)}${can('edit_records') ? `<div class="card-actions">${btn(`${ico('edit', 14)} Edit`, 'plot.edit', { id: p.id }, 'sm ghost')}</div>` : ''}</article>`).join('')}</div>`;
}
function plotForm(p) {
  return `${row2(field('Plot name', inp('name', { value: p?.name || '', required: true })), field('What is on it', inp('use', { value: p?.use || '', required: true, ph: 'Maize, beans, grazing…' })))}${row2(field('Acres', inp('acres', { type: 'number', min: 0, step: '0.1', value: p?.acres ?? '', required: true })), field('Status', sel('status', ['Growing', 'Harvesting', 'Resting', 'Needs slashing', 'Needs planting'], p?.status || 'Growing')))}${row2(field('Planted on', inp('planted', { type: 'date', value: p?.planted || '' })), field('Expected harvest', inp('harvest', { type: 'date', value: p?.harvest || '' })))}`;
}
Acts['plot.add'] = () => openModal({ title: 'Add a plot', body: plotForm(), onSubmit: d => { S.plots.push({ id: uid('l'), name: d.name.trim(), use: d.use.trim(), acres: num(d.acres), status: d.status, planted: d.planted, harvest: d.harvest, edits: [] }); log('created', 'Land', `Added plot “${d.name.trim()}” (${num(d.acres)} acres).`); save(); toast('Plot added.'); } });
Acts['plot.edit'] = d => {
  const p = S.plots.find(x => x.id === d.id);
  openModal({ title: 'Edit plot', body: plotForm(p) + lockNote('Changes are saved with your name.'), onSubmit: f => { applyEdit(p, { name: f.name.trim(), use: f.use.trim(), acres: num(f.acres), status: f.status, planted: f.planted, harvest: f.harvest }, 'Land', `Edited plot “${p.name}”`, { name: 'Name', use: 'Use', acres: 'Acres', status: 'Status', planted: 'Planted', harvest: 'Harvest' }); save(); toast('Saved. The change is recorded.'); } });
};
