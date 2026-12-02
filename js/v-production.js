'use strict';
/* Production: milk records, prices and the projection calculator, and land / crops. */

Views.production = () => {
  const body = ui.prodTab === 'milk' ? milkTab() : ui.prodTab === 'calc' ? calcTab() : landTab();
  return `${pageHead('Production', 'What the farm makes, what it sells for, and what it could earn.', dlButton('milk'))}${tabs([['milk', 'Milk and prices'], ['calc', 'Calculator'], ['land', 'Land and crops']], ui.prodTab, 'prod.tab')}<div class="panel">${body}</div>`;
};
Acts['prod.tab'] = d => { ui.prodTab = d.k; render(); };

/* ---------- milk ---------- */
function milkTab() {
  const days = lastDays(14), vals = days.map(d => milkLitres(milkOn(d)));
  const milk = milkProduct();
  const rows = S.milk.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14);
  const week = sum(lastDays(7), d => milkLitres(milkOn(d)));
  return `<div class="grid3"><div class="card stat"><small>Average per day (7 days)</small><b class="num">${avgMilk(7).toFixed(1)} L</b></div><div class="card stat"><small>Milk this week</small><b class="num">${week} L</b></div>
  ${milk ? `<div class="card stat"><small>Price now</small><b class="num">${ugx(milk.price)} <em>per ${esc(milk.unit)}</em></b>${can('set_prices') ? btn('Change price', 'prod.price', { id: milk.id }, 'sm ghost') : lockNote('Only people with price permission can change it.')}</div>` : `<div class="card stat"><small>Milk price</small><b class="num">Not set</b>${can('set_prices') ? btn('Set the milk price', 'calc.product', { name: 'Milk', unit: 'litre' }, 'sm primary') : ''}</div>`}</div>
  <section class="card"><div class="tile-head"><h3>Litres per day, last 14 days</h3>${can('add_records') ? btn(`${ico('plus', 16)} Add milk record`, 'milk.add', {}, 'primary sm') + btn('Several days', 'milk.week', {}, 'ghost sm') : ''}</div>${barChart(vals, days.map(d => fmtDay(d).split(' ').slice(1).join(' ')), { hi: 13, fmt: v => v + ' L' })}</section>
  <div class="table-wrap"><table class="tbl"><thead><tr><th>Date</th><th class="r">Morning</th><th class="r">Evening</th><th class="r">Total</th><th class="r">Cows milked</th><th class="r">Per cow</th><th>By</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(fmtDay(r.date))}</td><td class="r">${r.am} L</td><td class="r">${r.pm} L</td><td class="r"><b>${milkLitres(r)} L</b></td><td class="r">${r.cows}</td><td class="r">${(milkLitres(r) / Math.max(1, r.cows)).toFixed(1)} L</td><td>${person(r.by)}</td><td class="r">${editedBadge(r)}${can('edit_records') ? `<button class="icon-btn sm" data-act="milk.edit" data-id="${r.id}" aria-label="Edit">${ico('edit', 16)}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
  ${milk?.history.length ? `<p class="muted small">Price history: ${milk.history.slice().reverse().map(h => `${ugx(h.price)} (from ${esc(fmtLong(isoDay(h.ts)))})`).join(' → ')}</p>` : ''}`;
}
/* The product named "Milk" drives the milk price and the calculator. */
const milkProduct = () => S.products.find(p => p.name.toLowerCase() === 'milk') || null;
function milkForm(r) {
  return `${field('Date', inp('date', { type: 'date', value: r?.date || nextMilkDay(), max: today(), required: true }))}${row2(field('Morning (litres)', inp('am', { type: 'number', min: 0, step: '0.1', value: r?.am ?? '', required: true })), field('Evening (litres)', inp('pm', { type: 'number', min: 0, step: '0.1', value: r?.pm ?? '', required: true })))}${field('Cows milked', inp('cows', { type: 'number', min: 1, value: r?.cows || lastMilkCows(), required: true }))}`;
}
const milkArgs = (d, id = null) => ({ p_id: id, p_date: d.date, p_am: num(d.am), p_pm: num(d.pm), p_cows: Math.floor(num(d.cows)) || null, p_note: d.note || '' });
Acts['milk.add'] = () => openModal({
  title: 'Add milk record', body: milkForm(),
  onSubmit: async d => (await record('save_milk', milkArgs(d), { label: `Milk for ${fmtDay(d.date)}: ${num(d.am) + num(d.pm)} litres` })).ok || false,
});
Acts['milk.edit'] = d => {
  const r = S.milk.find(x => x.id === d.id);
  openModal({ title: 'Edit milk record', body: milkForm(r) + lockNote('The old numbers stay in the change history.'),
    onSubmit: async f => (await act('save_milk', milkArgs(f, r.id), 'Saved. The change is recorded.')).ok || false });
};
Acts['prod.price'] = d => {
  const p = productById(d.id);
  openModal({ title: `Price of ${p.name}`, body: `${field(`New price per ${p.unit} (UGX)`, inp('price', { type: 'number', min: 1, value: p.price, required: true }))}<p class="muted small">The old price (${ugx(p.price)}) stays in the price history.</p>`,
    onSubmit: async f => (await act('save_product', { p_id: p.id, p_name: p.name, p_unit: p.unit, p_price: Math.round(num(f.price)), p_per_day: p.perDay }, 'Price updated.')).ok || false });
};

/* ---------- calculator ---------- */
function calcTab() {
  const costs = sum(approvedLedger().filter(e => e.type === 'out' && e.date > addDays(today(), -30)), e => e.amount);
  const rows = S.products.map(p => `<tr data-p="${p.id}"><td><b>${esc(p.name)}</b><br><small class="muted">per ${esc(p.unit)}</small></td>
    <td><input class="mini-in" type="number" min="0" step="0.1" value="${p.perDay}" data-calc="q" aria-label="${esc(p.name)} per day"></td>
    <td><input class="mini-in" type="number" min="0" step="100" value="${p.price}" data-calc="p" aria-label="${esc(p.name)} price" ${can('set_prices') ? '' : 'disabled'}></td>
    <td class="r" data-o="day"></td><td class="r" data-o="week"></td><td class="r" data-o="month"></td><td class="r" data-o="year"></td></tr>`).join('');
  if (!S.products.length) return `${empty('No products yet', 'Add milk and anything else the farm sells, with its price, to see what the farm can earn.')}<div class="bar-actions">${can('set_prices') ? btn(`${ico('plus', 14)} Add a product`, 'calc.product', {}, 'primary') : ''}</div>`;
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
Acts['calc.save'] = async () => {
  for (const tr of $$('#calc tbody tr')) {
    const p = productById(tr.dataset.p), perDay = num($('[data-calc=q]', tr).value), price = Math.round(num($('[data-calc=p]', tr).value));
    if (perDay === p.perDay && (price === p.price || price <= 0)) continue;
    const r = await act('save_product', { p_id: p.id, p_name: p.name, p_unit: p.unit, p_price: price > 0 ? price : p.price, p_per_day: perDay });
    if (!r.ok) return;
  }
  toast('Saved.', 'ok'); render();
};
Acts['calc.product'] = d => openModal({
  title: 'Add a product', body: `${field('Name', inp('name', { required: true, value: d?.name || '', ph: 'Milk, Eggs, Honey…' }))}${row2(field('Sold per', inp('unit', { required: true, value: d?.unit || '', ph: 'litre, kg, tray' })), field('Price (UGX)', inp('price', { type: 'number', min: 1, required: true })))}${field('Typical amount per day', inp('perDay', { type: 'number', min: 0, step: '0.1', value: 1 }))}`,
  onSubmit: async f => (await act('save_product', { p_id: null, p_name: f.name, p_unit: f.unit, p_price: Math.round(num(f.price)), p_per_day: num(f.perDay) }, 'Product added.')).ok || false,
});

/* ---------- land and crops ---------- */
function landTab() {
  const acres = sum(S.plots, p => p.acres);
  return `<div class="bar-actions"><b>${acres} acres in total</b>${can('add_records') ? btn(`${ico('plus', 16)} Add a plot`, 'plot.add', {}, 'primary sm') : ''}</div>
  ${S.plots.length ? '' : empty('No plots yet', 'Add each piece of land with its acres and what grows on it.')}<div class="cards">${S.plots.map(p => `<article class="card"><div class="tile-head"><h4>${esc(p.name)}</h4>${badge(esc(p.status), p.status === 'Needs slashing' ? 'warn' : 'ok')}</div><p class="big-s"><b>${p.acres}</b> acres · ${esc(p.use)}</p><p class="muted small">${p.planted ? `Planted ${esc(fmtLong(p.planted))}` : 'No planting date'}${p.harvest ? ` · harvest about ${esc(fmtLong(p.harvest))} (${esc(rel(diffDays(p.harvest)))})` : ''}</p>${editedBadge(p)}${can('edit_records') ? `<div class="card-actions">${btn(`${ico('edit', 14)} Edit`, 'plot.edit', { id: p.id }, 'sm ghost')}</div>` : ''}</article>`).join('')}</div>`;
}
function plotForm(p) {
  return `${row2(field('Plot name', inp('name', { value: p?.name || '', required: true })), field('What is on it', inp('use', { value: p?.use || '', required: true, ph: 'Maize, beans, grazing…' })))}${row2(field('Acres', inp('acres', { type: 'number', min: 0, step: '0.1', value: p?.acres ?? '', required: true })), field('Status', sel('status', ['Growing', 'Harvesting', 'Resting', 'Needs slashing', 'Needs planting'], p?.status || 'Growing')))}${row2(field('Planted on', inp('planted', { type: 'date', value: p?.planted || '' })), field('Expected harvest', inp('harvest', { type: 'date', value: p?.harvest || '' })))}`;
}
const plotArgs = (d, id = null) => ({ p_id: id, p_name: d.name, p_use: d.use, p_acres: num(d.acres), p_planted: d.planted || null, p_harvest: d.harvest || null, p_state: d.status });
Acts['plot.add'] = () => openModal({ title: 'Add a plot', body: plotForm(), onSubmit: async d => (await act('save_plot', plotArgs(d), 'Plot added.')).ok || false });
Acts['plot.edit'] = d => {
  const p = S.plots.find(x => x.id === d.id);
  openModal({ title: 'Edit plot', body: plotForm(p) + lockNote('Changes are saved with your name.'), onSubmit: async f => (await act('save_plot', plotArgs(f, p.id), 'Saved. The change is recorded.')).ok || false });
};
