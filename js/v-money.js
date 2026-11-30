'use strict';
/* Money: every record has a status. Nothing is ever deleted; a record can only be voided with a reason.
   Records by someone who cannot approve wait for the owner, who can approve or send them back with a comment. */

const STATUS = { approved: ['Checked', 'ok'], pending: ['Waiting for check', 'warn'], queried: ['Sent back', 'bad'], voided: ['Cancelled', 'mute'] };
const statusBadge = e => badge(STATUS[e.status][0], STATUS[e.status][1]);
const allCats = type => { const base = type === 'in' ? INCOME_CATS : EXPENSE_CATS; return [...new Set([...base, ...S.ledger.filter(e => e.type === type).map(e => e.cat)])]; };

function addLedger(o) {
  const ok = can('approve_finance');
  const entry = { id: uid('f'), type: o.type, cat: o.cat, amount: o.amount, date: o.date, desc: o.desc, by: S.meId, txId: o.txId || '', receipt: o.receipt || null, createdAt: nowIso(), status: ok ? 'approved' : 'pending', reviewNote: '', reviewedBy: ok ? S.meId : null, reviewedAt: ok ? nowIso() : null, evId: o.ev || null, payId: o.pay || null, edits: [] };
  S.ledger.push(entry);
  log('created', 'Money', `Added ${ugx(o.amount)} money ${o.type === 'in' ? 'in' : 'out'} for ${o.cat}${ok ? '' : ' (waiting for check)'}.`);
  if (!ok) notify(approvers().map(u => u.id), `${firstName(S.meId)} added ${ugx(o.amount)} for ${o.cat}. It waits for your check.`, { view: 'money', open: entry.id });
  return entry;
}

Views.money = () => {
  if (!can('see_finance')) return lockNote('You do not have permission to see money records.');
  const f = ui.fin;
  const base = S.ledger.filter(e => inPeriod(e.date, f.period) && (f.type === 'all' || e.type === f.type) && (f.cat === 'all' || e.cat === f.cat));
  const t = totalsFor(base.filter(e => e.status === 'approved'));
  const waiting = base.filter(e => e.status === 'pending').length;
  const list = base.filter(e => f.status === 'all' || e.status === f.status).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const pendingAll = S.ledger.filter(e => e.status === 'pending').length;

  const months = [-5, -4, -3, -2, -1, 0].map(monthKey);
  const mIn = months.map(k => sum(approvedLedger().filter(e => e.type === 'in' && e.date.startsWith(k)), e => e.amount));
  const mOut = months.map(k => sum(approvedLedger().filter(e => e.type === 'out' && e.date.startsWith(k)), e => e.amount));
  const mLabels = months.map(k => new Date(k + '-01').toLocaleDateString('en-GB', { month: 'short' }));

  const bType = f.type === 'in' ? 'in' : 'out';
  const byCat = allCats(bType).map(c => [c, sum(S.ledger.filter(e => e.status === 'approved' && e.type === bType && e.cat === c && inPeriod(e.date, f.period)), e => e.amount)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const maxC = Math.max(1, ...byCat.map(x => x[1]));

  const catStats = f.cat !== 'all' ? `<div class="card cat-stats"><h4>${esc(f.cat)}</h4><div class="trio">${['week', 'month', 'year'].map(p => `<div><small>${PERIODS.find(x => x[0] === p)[1]}</small><b class="num">${ugx(sum(S.ledger.filter(e => e.status === 'approved' && e.cat === f.cat && inPeriod(e.date, p)), e => e.amount))}</b></div>`).join('')}</div></div>` : '';

  return `${pageHead('Money', 'Money in and money out. Every record is checked by the owner before it counts.', can('add_finance') ? btn(`${ico('plus', 16)} Add a record`, 'fin.add', {}, 'primary') : '')}
  ${can('approve_finance') && pendingAll ? `<div class="notice warn">${ico('alert', 18)}<span><b>${pendingAll}</b> ${plural(pendingAll, 'record is', 'records are')} waiting for your check.</span>${btn('Review now', 'fin.status', { k: 'pending' }, 'sm')}</div>` : ''}
  <div class="filters">${tabs(PERIODS, f.period, 'fin.period')}${tabs([['all', 'All'], ['in', 'Money in'], ['out', 'Money out']], f.type, 'fin.type')}</div>
  <div class="grid3"><div class="card stat"><small>Money in</small><b class="num pos">${ugx(t.inn)}</b></div><div class="card stat"><small>Money out</small><b class="num">${ugx(t.out)}</b></div><div class="card stat"><small>Balance</small><b class="num ${t.bal < 0 ? 'neg' : 'pos'}">${ugx(t.bal)}</b>${waiting ? `<em>+ ${waiting} waiting for check, not counted</em>` : ''}</div></div>
  <div class="split even"><section class="card"><h3>Last 6 months</h3>${pairBars(mIn, mOut, mLabels)}<p class="legend"><i class="in"></i> Money in <i class="out"></i> Money out</p></section>
  <section class="card"><h3>Where the money ${bType === 'in' ? 'comes from' : 'goes'}</h3>${byCat.length ? `<ul class="cats">${byCat.map(([c, v]) => `<li><button class="${f.cat === c ? 'on' : ''}" data-act="fin.cat" data-k="${esc(c)}"><span class="grow">${esc(c)}</span><b>${ugx(v)}</b></button><div class="meter"><i style="width:${(v / maxC) * 100}%"></i></div></li>`).join('')}</ul>` : empty('Nothing in this period', '')}${f.cat !== 'all' ? `<button class="link" data-act="fin.cat" data-k="all">Show all categories</button>` : '<p class="muted small">Tap a category to see only its records.</p>'}</section></div>
  ${catStats}
  <div class="filters">${chips([['all', 'All records'], ['pending', 'Waiting for check'], ['queried', 'Sent back'], ['approved', 'Checked'], ['voided', 'Cancelled']], f.status, 'fin.status')}</div>
  ${list.length ? `<div class="table-wrap"><table class="tbl money"><thead><tr><th>Date</th><th>Category</th><th>What for</th><th>By</th><th class="r">Amount</th><th>Status</th></tr></thead><tbody>${list.map(e => `<tr class="click ${e.status === 'voided' ? 'void' : ''}" data-act="fin.open" data-id="${e.id}" tabindex="0"><td>${esc(fmtDay(e.date))}${isLate(e) ? `<br>${badge('Late entry', 'info')}` : ''}</td><td>${esc(e.cat)}</td><td>${esc(e.desc)}${e.txId ? `<br><small class="muted">ID ${esc(e.txId)}</small>` : ''} ${editedBadge(e)}</td><td>${esc(firstName(e.by))}</td><td class="r ${e.type === 'in' ? 'pos' : ''}"><b>${e.type === 'in' ? '+' : '−'}${ugx(e.amount)}</b></td><td>${statusBadge(e)}</td></tr>`).join('')}</tbody></table></div>` : empty('No records match', 'Try another period or category.')}`;
};

Acts['fin.period'] = d => { ui.fin.period = d.k; render(); };
Acts['fin.type'] = d => { ui.fin.type = d.k; ui.fin.cat = 'all'; render(); };
Acts['fin.cat'] = d => { ui.fin.cat = ui.fin.cat === d.k ? 'all' : d.k; render(); };
Acts['fin.status'] = d => { ui.fin.status = d.k; render(); };
Acts['fin.open'] = d => openFinance(d.id);

/* ---------- one record ---------- */
function openFinance(id) {
  const e = S.ledger.find(x => x.id === id); if (!e) return;
  const mine = e.by === S.meId;
  const steps = [`<li><b>Entered</b> by ${esc(nameOf(e.by))} · ${esc(fmtStamp(e.createdAt))}</li>`];
  if (e.status === 'pending') steps.push('<li class="wait"><b>Waiting</b> for the owner to check</li>');
  if (e.status === 'approved' && e.reviewedBy) steps.push(`<li class="ok"><b>Checked</b> by ${esc(nameOf(e.reviewedBy))} · ${esc(fmtStamp(e.reviewedAt))}</li>`);
  if (e.status === 'queried') steps.push(`<li class="bad"><b>Sent back</b> by ${esc(nameOf(e.reviewedBy))}: “${esc(e.reviewNote)}”</li>`);
  if (e.status === 'voided') steps.push(`<li class="bad"><b>Cancelled</b> by ${esc(nameOf(e.voidBy))} · reason: ${esc(e.voidReason)}</li>`);
  const actions = [];
  if (e.status === 'pending' && can('approve_finance') && !mine) actions.push(btn('Approve', 'fin.approve', { id }, 'primary'), btn('Send back with a comment', 'fin.query', { id }, 'ghost'));
  if (e.status === 'pending' && can('approve_finance') && mine) actions.push(lockNote('You entered this yourself. A second person should check it.'));
  if (e.status === 'queried' && (mine || can('approve_finance'))) actions.push(btn('Fix and send again', 'fin.edit', { id }, 'primary'));
  if (e.status !== 'voided' && !e.payId && can('edit_records') && e.status !== 'queried') actions.push(btn(`${ico('edit', 14)} Edit`, 'fin.edit', { id }, 'ghost'));
  if (e.status !== 'voided' && !e.payId && can('void_records')) actions.push(btn('Cancel this record', 'fin.void', { id }, 'ghost danger-t'));
  openDrawer(`${e.type === 'in' ? 'Money in' : 'Money out'}: ${e.cat}`, `
    <p class="amount ${e.type === 'in' ? 'pos' : ''}">${e.type === 'in' ? '+' : '−'}${ugx(e.amount)}</p><p>${statusBadge(e)} ${isLate(e) ? badge('Late entry', 'info') : ''} ${editedBadge(e)}</p>
    <dl class="facts"><dt>What for</dt><dd>${esc(e.desc)}</dd><dt>Date</dt><dd>${esc(fmtLong(e.date))}${isLate(e) ? ` <small class="muted">(entered ${esc(fmtLong(isoDay(e.createdAt)))})</small>` : ''}</dd><dt>Transaction ID</dt><dd>${e.txId ? `<code>${esc(e.txId)}</code><br><small class="muted">Use this to find the line on the mobile money or bank statement.</small>` : '<span class="muted">Not added</span>'}</dd><dt>Entered by</dt><dd>${person(e.by)}</dd>${e.payId ? '<dt>Linked to</dt><dd>A worker payment (People → Payments)</dd>' : ''}${e.evId ? '<dt>Linked to</dt><dd>A livestock event</dd>' : ''}</dl>
    ${e.receipt ? `<h4 class="sub">Receipt</h4><img class="photo" src="${e.receipt}" alt="Receipt">` : ''}
    <h4 class="sub">Progress</h4><ul class="steps">${steps.join('')}</ul>${historyHtml(e)}
    <div class="drawer-actions">${actions.join('')}</div>`);
}
Acts['fin.approve'] = d => { const e = S.ledger.find(x => x.id === d.id); e.status = 'approved'; e.reviewedBy = S.meId; e.reviewedAt = nowIso(); log('approved', 'Money', `Approved ${ugx(e.amount)} ${e.cat}: ${e.desc}.`); notify(e.by, `Your record “${e.desc}” (${ugx(e.amount)}) was approved.`, { view: 'money', open: e.id }); save(); toast('Approved.'); closeOverlay(); render(); };
Acts['fin.query'] = d => {
  const e = S.ledger.find(x => x.id === d.id);
  askReason({ title: 'Send back for a fix', text: `Tell ${esc(firstName(e.by))} what does not make sense. They will fix it and send it again.`, label: 'Your comment', confirm: 'Send back', danger: false, onDone: (_, note) => { e.status = 'queried'; e.reviewNote = note; e.reviewedBy = S.meId; e.reviewedAt = nowIso(); log('sent back', 'Money', `Sent back ${ugx(e.amount)} ${e.cat}: “${note}”`); notify(e.by, `Please fix “${e.desc}”: ${note}`, { view: 'money', open: e.id }); save(); toast('Sent back.'); } });
};
Acts['fin.void'] = d => {
  const e = S.ledger.find(x => x.id === d.id);
  askReason({ title: 'Cancel this money record?', text: 'It will stay on the list, crossed out, with your reason. It will no longer count in totals.', confirm: 'Cancel record', onDone: (_, note) => { e.status = 'voided'; e.voidReason = note; e.voidBy = S.meId; log('voided', 'Money', `Cancelled ${ugx(e.amount)} ${e.cat}. Reason: ${note}`); save(); toast('Record cancelled.'); } });
};

/* ---------- add / edit ---------- */
function finForm(e) {
  const type = e?.type || 'out';
  const catSel = (t, val) => `<div data-for="${t}" ${type === t ? '' : 'hidden'}>${field('Category', sel('cat_' + t, [...allCats(t), ['__new', '+ New category…']], val, { change: undefined }).replace('<select', `<select data-other="nc-${t}"`))}<div id="nc-${t}" hidden>${field('Name of the new category', inp('newcat_' + t, { ph: 'For example: Water, Insurance' }))}</div></div>`;
  return `${e ? '' : `<div class="radios typed"><label><input type="radio" name="type" value="out" checked> Money out</label><label><input type="radio" name="type" value="in"> Money in</label></div>`}
  ${e ? `<input type="hidden" name="type" value="${e.type}">` : ''}${catSel('out', e?.type === 'out' ? e.cat : 'Medicine')}${catSel('in', e?.type === 'in' ? e.cat : 'Milk')}
  ${row2(field('Amount (UGX)', inp('amount', { type: 'number', min: 1, inputmode: 'numeric', value: e?.amount ?? '', required: true })), field('Date', inp('date', { type: 'date', value: e?.date || today(), max: today(), required: true }), 'A past date is allowed. It will show as a late entry.'))}
  ${field('What was it for', inp('desc', { value: e?.desc || '', required: true, ph: 'Penicillin, 10 vials' }))}
  ${field('Transaction ID (recommended)', inp('txId', { value: e?.txId || '', ph: 'From the mobile money or bank message' }), 'This lets anyone match the record to the statement later.')}
  ${e ? '' : fileIn('receipt', 'Photo of the receipt (optional)')}`;
}
function readFin(d) {
  const cat = d['cat_' + d.type] === '__new' ? (d['newcat_' + d.type] || '').trim() : d['cat_' + d.type];
  return { cat, amount: num(d.amount), date: d.date, desc: d.desc.trim(), txId: (d.txId || '').trim() };
}
Acts['fin.add'] = () => openModal({
  title: 'Add a money record', body: finForm(), submit: can('approve_finance') ? 'Save' : 'Send for checking',
  onSubmit: async (d, files) => {
    const v = readFin(d); if (!v.cat) { toast('Please name the new category.', 'bad'); return false; }
    const receipt = files.receipt?.[0] ? await shrinkImage(files.receipt[0]) : null;
    addLedger({ type: d.type, ...v, receipt }); save();
    toast(can('approve_finance') ? 'Saved.' : 'Sent to the owner for checking.');
  },
});
Acts['fin.edit'] = d => {
  const e = S.ledger.find(x => x.id === d.id);
  const resubmit = e.status === 'queried';
  openModal({
    title: resubmit ? 'Fix and send again' : 'Edit money record', body: (resubmit ? `<div class="notice bad">${ico('alert', 18)}<span><b>${esc(nameOf(e.reviewedBy))} asked:</b> ${esc(e.reviewNote)}</span></div>` : '') + finForm(e) + lockNote(can('approve_finance') ? 'The old values stay in the change history.' : 'After your edit, the owner will check this record again.'),
    submit: resubmit ? 'Send again' : 'Save',
    onSubmit: f => {
      const v = readFin(f); if (!v.cat) { toast('Please name the new category.', 'bad'); return false; }
      const changed = applyEdit(e, v, 'Money', `Edited “${e.desc}”`, { cat: 'Category', amount: 'Amount', date: 'Date', desc: 'What for', txId: 'Transaction ID' });
      if (resubmit || (changed && !can('approve_finance') && e.status === 'approved')) { e.status = 'pending'; e.reviewedBy = null; e.reviewedAt = null; notify(approvers().map(u => u.id), `${firstName(S.meId)} updated “${e.desc}”. It waits for your check.`, { view: 'money', open: e.id }); log('sent again', 'Money', `Sent again for checking: ${ugx(e.amount)} ${e.cat}.`); }
      save(); toast(resubmit ? 'Sent again for checking.' : 'Saved. The change is recorded.');
    },
  });
};
