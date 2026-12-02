'use strict';
/* Money: every record has a status. Nothing is ever deleted; a record can only be voided with a reason.
   Records by someone who cannot approve wait for the owner, who can approve or send them back with a comment. */

const STATUS = { approved: ['Checked', 'ok'], pending: ['Waiting for check', 'warn'], queried: ['Sent back', 'bad'], voided: ['Cancelled', 'mute'] };
const statusBadge = e => badge(STATUS[e.status][0], STATUS[e.status][1]);
const allCats = type => { const base = type === 'in' ? INCOME_CATS : EXPENSE_CATS; return [...new Set([...base, ...S.ledger.filter(e => e.type === type).map(e => e.cat)])]; };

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

  return `${pageHead('Money', 'Money in and money out. Every record is checked by the owner before it counts.', (can('add_finance') ? btn(`${ico('plus', 16)} Add a record`, 'fin.add', {}, 'primary') : '') + dlButton('money'))}
  ${can('approve_finance') && pendingAll ? `<div class="notice warn">${ico('alert', 18)}<span><b>${pendingAll}</b> ${plural(pendingAll, 'record is', 'records are')} waiting for your check.</span>${btn('Review now', 'fin.status', { k: 'pending' }, 'sm')}</div>` : ''}
  <div class="filters">${tabs(PERIODS, f.period, 'fin.period')}${tabs([['all', 'All'], ['in', 'Money in'], ['out', 'Money out']], f.type, 'fin.type')}</div>
  <div class="grid3"><div class="card stat"><small>Money in</small><b class="num pos">${ugx(t.inn)}</b></div><div class="card stat"><small>Money out</small><b class="num">${ugx(t.out)}</b></div><div class="card stat"><small>Balance</small><b class="num ${t.bal < 0 ? 'neg' : 'pos'}">${ugx(t.bal)}</b>${waiting ? `<em>+ ${waiting} waiting for check, not counted</em>` : ''}</div></div>
  <div class="split even"><section class="card"><h3>Last 6 months</h3>${pairBars(mIn, mOut, mLabels)}<p class="legend"><i class="in"></i> Money in <i class="out"></i> Money out</p></section>
  <section class="card"><h3>Where the money ${bType === 'in' ? 'comes from' : 'goes'}</h3>${byCat.length ? `<ul class="cats">${byCat.map(([c, v]) => `<li><button class="${f.cat === c ? 'on' : ''}" data-act="fin.cat" data-k="${esc(c)}"><span class="grow">${esc(c)}</span><b>${ugx(v)}</b></button><div class="meter"><i style="width:${(v / maxC) * 100}%"></i></div></li>`).join('')}</ul>` : empty('Nothing in this period', '')}${f.cat !== 'all' ? `<button class="link" data-act="fin.cat" data-k="all">Show all categories</button>` : '<p class="muted small">Tap a category to see only its records.</p>'}</section></div>
  ${catStats}
  <div class="filters">${chips([['all', 'All records'], ['pending', 'Waiting for check'], ['queried', 'Sent back'], ['approved', 'Checked'], ['voided', 'Cancelled']], f.status, 'fin.status')}${can('approve_finance') && list.some(canReview) ? pickButton('money', 'Select to check') : ''}</div>
  ${list.length ? `<div class="table-wrap"><table class="tbl money"><thead><tr>${picking('money') ? '<th><span class="sr">Tick</span></th>' : ''}<th>Date</th><th>Category</th><th>What for</th><th>By</th><th class="r">Amount</th><th>Status</th></tr></thead><tbody>${list.map(e => { const r = pickRow('money', e.id, 'fin.open', canReview(e)); return `<tr class="click ${e.status === 'voided' ? 'void' : ''} ${r.cls}" data-act="${r.act}" data-id="${e.id}" tabindex="0">${r.box ? `<td class="tick-cell">${r.box}</td>` : ''}<td>${esc(fmtDay(e.date))}${isLate(e) ? `<br>${badge('Late entry', 'info')}` : ''}</td><td>${esc(e.cat)}</td><td>${esc(e.desc)}${e.txId ? `<br><small class="muted">ID ${esc(e.txId)}</small>` : ''} ${editedBadge(e)}</td><td>${esc(firstName(e.by))}</td><td class="r ${e.type === 'in' ? 'pos' : ''}"><b>${e.type === 'in' ? '+' : '−'}${ugx(e.amount)}</b></td><td>${statusBadge(e)}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No records match', 'Try another period or category.')}
  ${pickBar('money', list.filter(canReview).map(e => e.id), `${btn(`${ico('check', 16)} Approve`, 'fin.approveMany', {}, 'primary')}${btn('Send back', 'fin.queryMany', {}, 'ghost')}`)}`;
};

/* The owner can check records that wait (or were sent back), except their own. */
const canReview = e => can('approve_finance') && ['pending', 'queried'].includes(e.status) && e.by !== S.meId;
Acts['fin.approveMany'] = async () => {
  const ids = pickedIds('money'); if (!ids.length) return;
  const total = sum(S.ledger.filter(e => ids.includes(e.id)), e => e.amount);
  confirmBox({ title: `Approve ${ids.length} ${plural(ids.length, 'record')}?`, text: `Together they come to ${ugx(total)}. Each person is told that their record was approved.`, confirm: 'Approve all',
    onYes: () => actMany('review_money_many', { p_ids: ids, p_approve: true, p_note: '' }, `${ids.length} ${plural(ids.length, 'record')} approved.`) });
};
Acts['fin.queryMany'] = () => {
  const ids = pickedIds('money'); if (!ids.length) return;
  askReason({ title: `Send back ${ids.length} ${plural(ids.length, 'record')}`, text: 'The same comment goes to each person who added them.', label: 'What should they fix?', confirm: 'Send back', danger: false,
    onDone: async (_, note) => actMany('review_money_many', { p_ids: ids, p_approve: false, p_note: note }, 'Sent back with your comment.') });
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
  if (e.status === 'voided') steps.push(`<li class="bad"><b>Cancelled</b> · reason: ${esc(e.voidReason || '')}</li>`);
  const actions = [];
  if (e.status === 'pending' && can('approve_finance') && !mine) actions.push(btn('Approve', 'fin.approve', { id }, 'primary'), btn('Send back with a comment', 'fin.query', { id }, 'ghost'));
  if (e.status === 'pending' && can('approve_finance') && mine) actions.push(lockNote('You entered this yourself. A second person should check it.'));
  if (e.status === 'queried' && (mine || can('approve_finance'))) actions.push(btn('Fix and send again', 'fin.edit', { id }, 'primary'));
  const linked = e.payId || e.evId;   // records made by a sale or a payment are changed there, not here
  if (e.status !== 'voided' && !linked && e.status !== 'queried' && ((mine && can('add_finance')) || can('approve_finance'))) actions.push(btn(`${ico('edit', 14)} Edit`, 'fin.edit', { id }, 'ghost'));
  if (e.status !== 'voided' && !linked && can('void_records')) actions.push(btn('Cancel this record', 'fin.void', { id }, 'ghost danger-t'));
  openDrawer(`${e.type === 'in' ? 'Money in' : 'Money out'}: ${e.cat}`, `
    <p class="amount ${e.type === 'in' ? 'pos' : ''}">${e.type === 'in' ? '+' : '−'}${ugx(e.amount)}</p><p>${statusBadge(e)} ${isLate(e) ? badge('Late entry', 'info') : ''} ${editedBadge(e)}</p>
    <dl class="facts"><dt>What for</dt><dd>${esc(e.desc)}</dd><dt>Date</dt><dd>${esc(fmtLong(e.date))}${isLate(e) ? ` <small class="muted">(entered ${esc(fmtLong(isoDay(e.createdAt)))})</small>` : ''}</dd><dt>Transaction ID</dt><dd>${e.txId ? `<code>${esc(e.txId)}</code><br><small class="muted">Use this to find the line on the mobile money or bank statement.</small>` : '<span class="muted">Not added</span>'}</dd><dt>Entered by</dt><dd>${person(e.by)}</dd>${e.payId ? '<dt>Linked to</dt><dd>A worker payment (People → Payments)</dd>' : ''}${e.evId ? '<dt>Linked to</dt><dd>A livestock event</dd>' : ''}</dl>
    ${e.receipts.length ? `<h4 class="sub">Receipt ${e.receipts.length > 1 ? `photos (${e.receipts.length})` : 'photo'}</h4><div class="thumbs" data-gallery>${e.receipts.map((r, i) => zoomable(r, `Receipt ${i + 1} of ${e.receipts.length}: ${e.desc}`)).join('')}</div>` : ''}
    <h4 class="sub">Progress</h4><ul class="steps">${steps.join('')}</ul>${historyHtml(e)}
    <div class="drawer-actions">${actions.join('')}</div>`);
}
Acts['fin.approve'] = async d => { const r = await act('review_money', { p_id: d.id, p_approve: true, p_note: '' }, 'Approved.'); if (r.ok) { closeOverlay(); render(); } };
Acts['fin.query'] = d => {
  const e = S.ledger.find(x => x.id === d.id);
  askReason({ title: 'Send back for a fix', text: `Tell ${esc(firstName(e.by))} what does not make sense. They will fix it and send it again.`, label: 'Your comment', confirm: 'Send back', danger: false,
    onDone: async (_, note) => (await act('review_money', { p_id: e.id, p_approve: false, p_note: note }, 'Sent back.')).ok || false });
};
Acts['fin.void'] = d => {
  askReason({ title: 'Cancel this money record?', text: 'It will stay on the list, crossed out, with your reason. It will no longer count in totals.', confirm: 'Cancel record',
    onDone: async (_, note) => (await act('void_money', { p_id: d.id, p_reason: note }, 'Record cancelled.')).ok || false });
};

/* ---------- add / edit ---------- */
function finForm(e) {
  const type = e?.type || 'out';
  const catSel = (t, val) => `<div data-for="${t}" ${type === t ? '' : 'hidden'}>${field('Category', sel('cat_' + t, [...allCats(t), ['__new', '+ New category…']], val, { change: undefined }).replace('<select', `<select data-other="nc-${t}"`))}<div id="nc-${t}" hidden>${field('Name of the new category', inp('newcat_' + t, { ph: 'For example: Water, Insurance' }))}</div></div>`;
  return `${e ? '' : `<div class="radios typed"><label><input type="radio" name="type" value="out" checked> Money out</label><label><input type="radio" name="type" value="in"> Money in</label></div>`}
  ${e ? `<input type="hidden" name="type" value="${e.type}">` : reuseChips()}${catSel('out', e?.type === 'out' ? e.cat : Last.get('cat_out') || 'Medicine')}${catSel('in', e?.type === 'in' ? e.cat : Last.get('cat_in') || 'Milk')}
  ${row2(field('Amount (UGX)', inp('amount', { type: 'number', min: 1, inputmode: 'numeric', value: e?.amount ?? '', required: true })), field('Date', inp('date', { type: 'date', value: e?.date || today(), max: today(), required: true }), 'A past date is allowed. It will show as a late entry.'))}
  ${field('What was it for', inp('desc', { value: e?.desc || '', required: true, ph: 'Penicillin, 10 vials' }))}
  ${field('Transaction ID (recommended)', inp('txId', { value: e?.txId || '', ph: 'From the mobile money or bank message' }), 'This lets anyone match the record to the statement later.')}
  ${fileIn('receipts', e ? 'Add more receipt photos (optional)' : 'Photos of the receipt (optional)', { hint: e ? 'Photos already on this record stay.' : undefined })}`;
}
function readFin(d) {
  const cat = d['cat_' + d.type] === '__new' ? (d['newcat_' + d.type] || '').trim() : d['cat_' + d.type];
  return { cat, amount: num(d.amount), date: d.date, desc: d.desc.trim(), txId: (d.txId || '').trim() };
}
Acts['fin.add'] = () => openModal({
  title: 'Add a money record', body: finForm(), submit: can('approve_finance') ? 'Save' : 'Send for checking',
  onSubmit: async (d, files) => {
    const v = readFin(d); if (!v.cat) { toast('Please name the new category.', 'bad'); return false; }
    Last.set(`cat_${d.type}`, v.cat);   // next time the form starts on this category
    return (await record('add_money', { p_kind: d.type, p_category: v.cat, p_amount: Math.round(v.amount), p_date: v.date, p_desc: v.desc, p_tx: v.txId }, {
      files: { p_receipts: { area: 'receipts', list: files.receipts || [] } },
      label: `Money ${d.type === 'in' ? 'in' : 'out'}: ${ugx(Math.round(v.amount))} for ${v.cat}`,
      ok: can('approve_finance') ? 'Saved.' : 'Sent to the owner for checking.' })).ok || false;
  },
});
Acts['fin.edit'] = d => {
  const e = S.ledger.find(x => x.id === d.id);
  const resubmit = e.status === 'queried';
  openModal({
    title: resubmit ? 'Fix and send again' : 'Edit money record', body: (resubmit ? `<div class="notice bad">${ico('alert', 18)}<span><b>${esc(nameOf(e.reviewedBy))} asked:</b> ${esc(e.reviewNote)}</span></div>` : '') + finForm(e) + lockNote(can('approve_finance') ? 'The old values stay in the change history.' : 'After your edit, the owner will check this record again.'),
    submit: resubmit ? 'Send again' : 'Save',
    onSubmit: async (f, files) => {
      const v = readFin(f); if (!v.cat) { toast('Please name the new category.', 'bad'); return false; }
      const same = v.cat === e.cat && Math.round(v.amount) === e.amount && v.date === e.date && v.desc === e.desc && v.txId === e.txId && !files.receipts?.length;
      if (same) { toast(resubmit ? 'Fix what was asked before sending it again.' : 'Nothing changed.', resubmit ? 'bad' : ''); return resubmit ? false : undefined; }
      const added = await tryUpload('receipts', files.receipts || []); if (added === null) return false;
      return (await act('edit_money', { p_id: e.id, p_category: v.cat, p_amount: Math.round(v.amount), p_date: v.date, p_desc: v.desc, p_tx: v.txId, p_add_receipts: added },
        resubmit ? 'Sent again for checking.' : 'Saved. The change is recorded.')).ok || false;
    },
  });
};
