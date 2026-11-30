'use strict';
/* People: the team, worker payments (confirmed by the worker, with a transaction ID) and access control. */

const PAY_STATUS = { recorded: ['Waiting for worker to confirm', 'warn'], confirmed: ['Confirmed by worker', 'ok'], matched: ['Matched to statement', 'ok'], disputed: ['Disputed', 'bad'], voided: ['Cancelled', 'mute'] };
const payBadge = p => badge(PAY_STATUS[p.status][0], PAY_STATUS[p.status][1]);
const RANK = { developer: 4, owner: 3, admin: 3, manager: 2, worker: 1 };

/* Who may I manage? Developers: anyone. Owner and admin: managers and workers. Managers (if allowed): workers. */
function canManageTarget(t) {
  const m = me();
  if (!t || t.id === m.id) return false;
  if (m.role === 'developer') return true;
  return RANK[t.role] < RANK[m.role] || (isTop(m.role) && !isTop(t.role));
}
function assignableRoles() {
  const m = me();
  if (m.role === 'developer') return ['admin', 'owner', 'manager', 'worker'];
  if (isTop(m.role)) return ['manager', 'worker'];
  return ['worker'];
}

Views.people = () => {
  const items = [['team', 'Team'], ['pay', can('see_payroll') ? 'Worker payments' : 'My payments']];
  if (can('manage_access')) items.push(['access', 'Roles and access']);
  if (!items.some(i => i[0] === ui.peopleTab)) ui.peopleTab = 'team';
  const body = ui.peopleTab === 'team' ? teamTab() : ui.peopleTab === 'pay' ? payTab() : accessTab();
  return `${pageHead('People', 'Everyone who works on the farm, what they are paid, and what they can do in the app.', can('manage_people') && ui.peopleTab === 'team' ? btn(`${ico('plus', 16)} Add a person`, 'ppl.add', {}, 'primary') : can('pay_workers') && ui.peopleTab === 'pay' ? btn(`${ico('plus', 16)} Record a payment`, 'pay.add', {}, 'primary') : '')}${tabs(items, ui.peopleTab, 'ppl.tab')}<div class="panel">${body}</div>`;
};
Acts['ppl.tab'] = d => { ui.peopleTab = d.k; render(); };

/* ---------- team ---------- */
function teamTab() {
  const card = u => `<button class="card person ${u.status}" data-act="ppl.open" data-id="${u.id}">${avatar(u.id, 48)}<div class="grow"><b>${esc(u.name)}</b><br><span class="muted small">${esc(ROLES[u.role].label)}</span><br>${u.smartphone ? '' : badge(`${ico('phone', 12)} No smartphone`, 'info')} ${u.status === 'removed' ? badge('Removed', 'bad') : ''}</div>${ico('chev', 16)}</button>`;
  const active = S.users.filter(u => u.status === 'active'), removed = S.users.filter(u => u.status === 'removed');
  return `<div class="cards people">${active.map(card).join('')}</div>${removed.length ? `<h4 class="sub">Removed (kept for the records)</h4><div class="cards people">${removed.map(card).join('')}</div>` : ''}`;
}
function openPerson(id) {
  const u = userById(id); if (!u) return;
  const m = me(), canSeePay = can('see_payroll') || m.id === u.id;
  const pays = S.payments.filter(p => p.worker === id && p.status !== 'voided').sort((a, b) => b.paidOn.localeCompare(a.paidOn));
  const open = S.tasks.filter(t => t.assignee === id && t.status !== 'done').length;
  const acts = [];
  if (u.status === 'active' && can('pay_workers') && !isTop(u.role)) acts.push(btn('Record a payment', 'pay.add', { worker: id }, 'primary'));
  if (can('manage_people') && (canManageTarget(u) || m.id === u.id)) acts.push(btn(`${ico('edit', 14)} Edit details`, 'ppl.edit', { id }, 'ghost'));
  if (u.status === 'active' && can('manage_people') && canManageTarget(u)) acts.push(btn('Remove from the farm', 'ppl.remove', { id }, 'ghost danger-t'));
  if (u.status === 'removed' && can('manage_people') && canManageTarget(u)) acts.push(btn('Bring back', 'ppl.reinstate', { id }, 'ghost'));
  openDrawer(u.name, `<div class="who-big">${avatar(id, 64)}<div><p>${badge(ROLES[u.role].label, isTop(u.role) ? 'acc' : 'mute')} ${u.status === 'removed' ? badge('Removed', 'bad') : ''}</p><p class="muted small">Joined ${esc(fmtLong(u.since))}</p></div></div>
  <dl class="facts"><dt>Phone</dt><dd>${esc(u.phone)} ${u.smartphone ? '' : badge('No smartphone: gets SMS', 'info')}</dd><dt>Email</dt><dd>${esc(u.email)}</dd>${canSeePay && !isTop(u.role) ? `<dt>Pay</dt><dd>${ugx(u.wage)} a month</dd>` : ''}${u.status === 'active' ? `<dt>Open jobs</dt><dd>${open}</dd>` : ''}</dl>
  ${u.removal ? `<div class="notice bad">${ico('alert', 18)}<span><b>Removed ${esc(fmtLong(isoDay(u.removal.ts)))} by ${esc(nameOf(u.removal.by))}.</b><br>Reason: ${esc(u.removal.reason)}. ${esc(u.removal.note)}<br>This person can no longer sign in. Their history stays.</span></div>` : ''}
  ${canSeePay && pays.length ? `<h4 class="sub">Payments</h4><ul class="mini">${pays.slice(0, 5).map(p => `<li><button data-act="pay.open" data-id="${p.id}"><span class="grow">${esc(p.period)} · ${esc(fmtLong(p.paidOn))}</span><b>${ugx(p.amount)}</b>${payBadge(p)}</button></li>`).join('')}</ul>` : ''}${historyHtml(u)}
  <div class="drawer-actions">${acts.join('')}</div>`);
}
Acts['ppl.open'] = d => openPerson(d.id);

function personForm(u) {
  return `${field('Full name', inp('name', { value: u?.name || '', required: true }))}${row2(field('Phone', inp('phone', { value: u?.phone || '', required: true, ph: '+256 …' })), field('Email', inp('email', { type: 'email', value: u?.email || '', required: !u }), u ? 'The email cannot be changed here.' : 'Used for Google or email sign-in.'))}
  ${check('smartphone', 'Has a smartphone', u ? u.smartphone : true)}<p class="muted small">Without a smartphone, jobs and payments arrive by SMS, and the manager uploads photo proof for them.</p>
  ${can('see_payroll') ? field('Monthly pay (UGX)', inp('wage', { type: 'number', min: 0, value: u?.wage ?? 0 })) : ''}`;
}
Acts['ppl.add'] = () => openModal({
  title: 'Add a person',
  body: `${personForm()}${row2(field('Role', sel('role', assignableRoles().map(r => [r, ROLES[r].label]), 'worker')), field('Start date', inp('since', { type: 'date', value: today(), required: true })))}<p class="muted small">${ROLES.worker.blurb} You can fine-tune what they may do later under Roles and access.${me().role !== 'developer' ? ' Only the developer can give the Admin role.' : ''}</p>`,
  onSubmit: d => {
    if (S.users.some(u => u.email.toLowerCase() === d.email.trim().toLowerCase())) { toast('This email is already on the farm.', 'bad'); return false; }
    const name = d.name.trim(), handle = name.split(' ')[0].toLowerCase();
    const u = { id: uid('u'), name, handle: S.users.some(x => x.handle === handle) ? handle + Math.floor(Math.random() * 90 + 10) : handle, role: d.role, email: d.email.trim(), phone: d.phone.trim(), smartphone: d.smartphone, status: 'active', since: d.since, wage: num(d.wage), perms: defaultPerms(d.role) };
    S.users.push(u); log('created', 'Person', `Added ${name} as ${ROLES[d.role].label}.`); save();
    toast(`${name} added. An invitation goes to ${u.email} (demo).`);
  },
});
Acts['ppl.edit'] = d => {
  const u = userById(d.id);
  openModal({ title: `Edit ${u.name}`, body: personForm(u) + lockNote('Changes are saved with your name.'), onSubmit: f => { applyEdit(u, { name: f.name.trim(), phone: f.phone.trim(), smartphone: f.smartphone, ...(can('see_payroll') ? { wage: num(f.wage) } : {}) }, 'Person', `Edited ${u.name}`, { name: 'Name', phone: 'Phone', smartphone: 'Smartphone', wage: 'Monthly pay' }); save(); toast('Saved.'); } });
};
Acts['ppl.remove'] = d => {
  const u = userById(d.id), open = S.tasks.filter(t => t.assignee === u.id && t.status !== 'done').length;
  askReason({
    title: `Remove ${u.name}?`, confirm: 'Remove', reasons: ['Misconduct', 'Poor performance', 'Theft or loss', 'Contract ended', 'Resigned', 'Other'],
    text: `${esc(u.name)} will lose access at once. Their records, photos and payments stay for the audit trail.${open ? ` <b>${open} open ${plural(open, 'job')} will need a new person.</b>` : ''}`,
    onDone: (reason, note) => { u.status = 'removed'; u.removal = { reason, note, ts: nowIso(), by: S.meId }; log('removed', 'Person', `Removed ${u.name}. Reason: ${reason}. ${note}`); save(); toast(`${u.name} removed.`); },
  });
};
Acts['ppl.reinstate'] = d => { const u = userById(d.id); u.status = 'active'; log('restored', 'Person', `Brought back ${u.name}.`); save(); toast(`${u.name} is back.`); closeOverlay(); render(); };

/* ---------- payments ---------- */
function payTab() {
  const all = can('see_payroll');
  const list = S.payments.filter(p => all || p.worker === S.meId).sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.recordedAt.localeCompare(a.recordedAt));
  const flagged = list.filter(p => p.status === 'recorded' && (Date.now() - new Date(p.recordedAt)) / 864e5 > 3).length;
  const lede = `<div class="notice info">${ico('shield', 18)}<span><b>How a payment is proven:</b> the owner records it with its transaction ID. The worker confirms in the app (or the manager confirms with a photo if there is no smartphone). Later the owner can match the ID to the statement.</span></div>`;
  return `${lede}${flagged ? `<div class="notice warn">${ico('alert', 18)}<span>${flagged} ${plural(flagged, 'payment has', 'payments have')} waited more than 3 days for the worker to confirm.</span></div>` : ''}
  ${list.length ? `<div class="table-wrap"><table class="tbl money"><thead><tr><th>Paid on</th><th>Worker</th><th>For</th><th>How</th><th class="r">Amount</th><th>Status</th></tr></thead><tbody>${list.map(p => `<tr class="click ${p.status === 'voided' ? 'void' : ''}" data-act="pay.open" data-id="${p.id}" tabindex="0"><td>${esc(fmtDay(p.paidOn))}<br><small class="muted">${esc(p.time)}</small>${isoDay(p.recordedAt) > addDays(p.paidOn, 1) ? `<br>${badge('Recorded late', 'info')}` : ''}</td><td>${esc(nameOf(p.worker))}</td><td>${esc(p.period)} ${editedBadge(p)}</td><td>${esc(p.method)}${p.txId ? `<br><small class="muted">ID ${esc(p.txId)}</small>` : ''}</td><td class="r"><b>${ugx(p.amount)}</b></td><td>${payBadge(p)}</td></tr>`).join('')}</tbody></table></div>` : empty('No payments yet', '')}`;
}
Acts['pay.open'] = d => openPayment(d.id);

function openPayment(id) {
  const p = S.payments.find(x => x.id === id); if (!p) return;
  const w = userById(p.worker), mine = p.worker === S.meId, owner = can('pay_workers');
  const steps = [`<li><b>Recorded</b> by ${esc(nameOf(p.by))} · ${esc(fmtStamp(p.recordedAt))}<br><small class="muted">Paid on ${esc(fmtLong(p.paidOn))} at ${esc(p.time)}</small></li>`];
  if (p.confirmedAt && p.status !== 'disputed') steps.push(`<li class="ok"><b>Confirmed</b> ${p.confirmMode === 'proxy' ? `by ${esc(nameOf(p.confirmedBy))} on behalf of ${esc(w.name)}` : `by ${esc(w.name)}`} · ${esc(fmtStamp(p.confirmedAt))}</li>`);
  if (p.status === 'matched') steps.push(`<li class="ok"><b>Matched</b> to the statement by ${esc(nameOf(p.matchedBy || 'u_dad'))}</li>`);
  if (p.status === 'recorded') steps.push('<li class="wait"><b>Waiting</b> for the worker to confirm</li>');
  if (p.status === 'disputed') steps.push(`<li class="bad"><b>Disputed</b> by ${esc(w.name)}: ${esc(p.disputeNote)}</li>`);
  if (p.status === 'voided') steps.push(`<li class="bad"><b>Cancelled</b> · reason: ${esc(p.voidReason)}</li>`);
  const acts = [];
  if (mine && p.status === 'recorded') acts.push(btn('Yes, I received this', 'pay.confirm', { id }, 'primary'), btn('I did not receive this', 'pay.dispute', { id }, 'ghost danger-t'));
  if (!mine && p.status === 'recorded' && (owner || can('assign_tasks'))) acts.push(btn(w.smartphone ? 'Confirm for them, with proof' : 'Confirm on their behalf, with a photo', 'pay.proxy', { id }, 'primary'));
  if (p.status === 'confirmed' && owner) acts.push(btn('Mark as matched to the statement', 'pay.match', { id }, 'primary'));
  if (['recorded', 'confirmed', 'disputed'].includes(p.status) && owner && can('edit_records')) acts.push(btn(`${ico('edit', 14)} Edit`, 'pay.edit', { id }, 'ghost'));
  if (p.status !== 'voided' && can('void_records')) acts.push(btn('Cancel this payment', 'pay.void', { id }, 'ghost danger-t'));
  openDrawer(`${ugx(p.amount)} to ${w.name}`, `<p>${payBadge(p)} ${editedBadge(p)}</p>
    <dl class="facts"><dt>For</dt><dd>${esc(p.period)}</dd><dt>How</dt><dd>${esc(p.method)}</dd><dt>Transaction ID</dt><dd>${p.txId ? `<code>${esc(p.txId)}</code><br><small class="muted">Find this on the ${p.method === 'Bank' ? 'bank' : 'mobile money'} statement to prove the payment.</small>` : '<span class="muted">Cash: no ID</span>'}</dd>${p.note ? `<dt>Note</dt><dd>${esc(p.note)}</dd>` : ''}</dl>
    ${p.proof ? `<h4 class="sub">Proof photo</h4><img class="photo" src="${p.proof}" alt="Proof of payment">` : ''}
    <h4 class="sub">Progress</h4><ul class="steps">${steps.join('')}</ul>${historyHtml(p)}<div class="drawer-actions">${acts.join('')}</div>`);
}
Acts['pay.confirm'] = d => { const p = S.payments.find(x => x.id === d.id); p.status = 'confirmed'; p.confirmedAt = nowIso(); p.confirmedBy = S.meId; p.confirmMode = 'self'; log('confirmed', 'Payment', `${nameOf(p.worker)} confirmed receiving ${ugx(p.amount)}.`); notify(p.by, `${firstName(p.worker)} confirmed receiving ${ugx(p.amount)}.`, { view: 'people', open: p.id }); save(); toast('Thank you. Confirmed.'); openPayment(p.id); render(); };
Acts['pay.dispute'] = d => { const p = S.payments.find(x => x.id === d.id); askReason({ title: 'I did not receive this', text: 'The owner will be told at once and will check the transaction ID.', label: 'What happened?', confirm: 'Send', onDone: (_, note) => { p.status = 'disputed'; p.disputeNote = note; log('disputed', 'Payment', `${nameOf(p.worker)} says ${ugx(p.amount)} was not received: ${note}`); notify(activeUsers().filter(u => u.perms.pay_workers).map(u => u.id), `${firstName(p.worker)} says they did not receive ${ugx(p.amount)}.`, { view: 'people', open: p.id }); save(); toast('Sent to the owner.'); } }); };
Acts['pay.proxy'] = d => {
  const p = S.payments.find(x => x.id === d.id), w = userById(p.worker);
  openModal({ title: `Confirm for ${w.name}`, submit: 'Confirm with proof', body: `<p class="muted">Use this when ${esc(w.name)} cannot confirm in the app. Attach a photo of the SMS or of their signature. It will show that you confirmed it for them.</p>${fileIn('proof', 'Photo proof (required)')}${field('Note', area('note', '', { rows: 2, ph: 'For example: Shown the SMS on their phone at the farm.' }))}`,
    onSubmit: async (f, files) => { if (!files.proof?.[0]) { toast('Please add a photo as proof.', 'bad'); return false; } p.proof = await shrinkImage(files.proof[0]); p.status = 'confirmed'; p.confirmedAt = nowIso(); p.confirmedBy = S.meId; p.confirmMode = 'proxy'; p.note = f.note.trim(); log('confirmed', 'Payment', `${nameOf(S.meId)} confirmed ${ugx(p.amount)} for ${w.name} with photo proof.`); save(); toast('Confirmed with proof.'); } });
};
Acts['pay.match'] = d => { const p = S.payments.find(x => x.id === d.id); p.status = 'matched'; p.matchedBy = S.meId; log('matched', 'Payment', `Matched ${ugx(p.amount)} to ${nameOf(p.worker)} with statement ID ${p.txId}.`); save(); toast('Marked as matched.'); openPayment(p.id); render(); };
Acts['pay.void'] = d => { const p = S.payments.find(x => x.id === d.id); askReason({ title: 'Cancel this payment record?', text: 'It stays on the list with your reason. The linked money record is cancelled too.', confirm: 'Cancel payment', onDone: (_, note) => { p.status = 'voided'; p.voidReason = note; S.ledger.filter(e => e.payId === p.id).forEach(e => { e.status = 'voided'; e.voidReason = 'Payment cancelled: ' + note; e.voidBy = S.meId; }); log('voided', 'Payment', `Cancelled ${ugx(p.amount)} to ${nameOf(p.worker)}. Reason: ${note}`); save(); toast('Payment cancelled.'); } }); };

function payForm(p, workerId) {
  const people = activeUsers().filter(u => !isTop(u.role));
  const w = p ? userById(p.worker) : userById(workerId) || people[0];
  return `${p ? '' : field('Worker', sel('worker', people.map(u => [u.id, u.name]), w?.id))}
  ${row2(field('Amount (UGX)', inp('amount', { type: 'number', min: 1, value: p?.amount ?? w?.wage ?? '', required: true })), field('What it is for', inp('period', { value: p?.period || `${new Date().toLocaleDateString('en-GB', { month: 'long' })} salary`, required: true })))}
  ${row2(field('Date paid', inp('paidOn', { type: 'date', value: p?.paidOn || today(), max: today(), required: true }), 'A past date is allowed. It will show as recorded late.'), field('Time paid', inp('time', { type: 'time', value: p?.time || nowHm(), required: true })))}
  ${row2(field('How it was paid', sel('method', ['Mobile money', 'Bank', 'Cash'], p?.method || 'Mobile money')), field('Transaction ID', inp('txId', { value: p?.txId || '', ph: 'From the SMS or bank message' }), 'Required for mobile money and bank.'))}
  ${field('Note (optional)', area('note', p?.note || '', { rows: 2 }))}`;
}
function txUsed(tx, exceptPay) { return tx && S.payments.some(x => x.id !== exceptPay && x.status !== 'voided' && x.txId.toLowerCase() === tx.toLowerCase()); }
Acts['pay.add'] = d => openModal({
  title: 'Record a payment', body: payForm(null, d.worker), wide: true, submit: 'Record payment',
  onSubmit: f => {
    const tx = f.txId.trim(), w = userById(f.worker);
    if (f.method !== 'Cash' && !tx) { toast('Please add the transaction ID. It protects everyone.', 'bad'); return false; }
    if (txUsed(tx)) { toast('This transaction ID was already used for another payment.', 'bad'); return false; }
    const p = { id: uid('pay'), worker: f.worker, amount: num(f.amount), paidOn: f.paidOn, time: f.time, period: f.period.trim(), method: f.method, txId: tx, recordedAt: nowIso(), by: S.meId, status: 'recorded', confirmedAt: null, confirmedBy: null, confirmMode: null, note: f.note.trim(), edits: [] };
    S.payments.push(p);
    addLedger({ type: 'out', cat: 'Wages', amount: p.amount, date: p.paidOn, desc: `${p.period}: ${w.name}`, txId: tx, pay: p.id });
    log('created', 'Payment', `Recorded ${ugx(p.amount)} for ${w.name} (${p.period}).`);
    notify(w.id, `${ugx(p.amount)} was recorded as paid to you on ${fmtLong(p.paidOn)}. Please confirm that you received it.`, { view: 'people', open: p.id });
    save(); toast(w.smartphone ? `${firstName(w.id)} will be asked to confirm.` : `${firstName(w.id)} has no smartphone. An SMS goes out (demo) and you confirm with a photo.`);
  },
});
Acts['pay.edit'] = d => {
  const p = S.payments.find(x => x.id === d.id);
  openModal({ title: 'Edit payment', body: payForm(p) + lockNote('If you change the amount, the worker must confirm again.'), wide: true,
    onSubmit: f => {
      const tx = f.txId.trim();
      if (f.method !== 'Cash' && !tx) { toast('Please add the transaction ID.', 'bad'); return false; }
      if (txUsed(tx, p.id)) { toast('This transaction ID was already used.', 'bad'); return false; }
      const amountChanged = num(f.amount) !== p.amount;
      applyEdit(p, { amount: num(f.amount), period: f.period.trim(), paidOn: f.paidOn, time: f.time, method: f.method, txId: tx, note: f.note.trim() }, 'Payment', `Edited payment to ${nameOf(p.worker)}`, { amount: 'Amount', period: 'For', paidOn: 'Date paid', time: 'Time', method: 'Method', txId: 'Transaction ID', note: 'Note' });
      S.ledger.filter(e => e.payId === p.id).forEach(e => { e.amount = p.amount; e.date = p.paidOn; e.txId = p.txId; e.desc = `${p.period}: ${nameOf(p.worker)}`; });
      if (amountChanged) { p.status = 'recorded'; p.confirmedAt = null; notify(p.worker, `The amount of your payment changed to ${ugx(p.amount)}. Please confirm again.`, { view: 'people', open: p.id }); }
      save(); toast('Saved. The change is recorded.');
    } });
};

/* ---------- roles and access ---------- */
function accessTab() {
  const m = me();
  const roleCards = ['owner', 'developer', 'manager', 'worker'].map(r => `<div class="card role"><h4>${ROLES[r].label}</h4><p class="muted">${ROLES[r].blurb}</p></div>`).join('');
  const rows = S.users.filter(u => u.status === 'active').map(u => {
    const editable = canManageTarget(u), cnt = PERMS.filter(p => u.perms[p.k]).length;
    return `<li class="acc-row"><span class="who">${avatar(u.id, 36)}<span><b>${esc(u.name)}</b><br><small class="muted">${cnt} of ${PERMS.length} permissions</small></span></span>
    ${editable ? `<select data-change="acc.role" data-id="${u.id}" aria-label="Role of ${esc(u.name)}">${ROLE_ORDER.filter(r => r !== 'developer' || u.role === 'developer').map(r => `<option value="${r}" ${u.role === r ? 'selected' : ''} ${!assignableRoles().includes(r) && u.role !== r ? 'disabled' : ''}>${ROLES[r].label}${!assignableRoles().includes(r) && u.role !== r ? ' (developer only)' : ''}</option>`).join('')}</select>` : badge(ROLES[u.role].label, isTop(u.role) ? 'acc' : 'mute')}
    ${editable && !isTop(u.role) ? btn('Choose what they can do', 'acc.open', { id: u.id }, 'sm ghost') : `<span class="muted small">${isTop(u.role) ? 'Full access' : ''}</span>`}</li>`;
  }).join('');
  return `<div class="notice info">${ico('shield', 18)}<span>${m.role === 'developer' ? 'You are the developer. You are the only one who can make someone an Admin.' : '<b>Admin</b> is a technical role. Only the developer can give it, so a farm manager is never made an Admin by mistake.'}</span></div>
  <div class="cards four">${roleCards}</div><ul class="acc-list">${rows}</ul>`;
}
Changes['acc.role'] = (role, el) => {
  const u = userById(el.dataset.id); if (!u || role === u.role) return;
  if (role === 'admin' && me().role !== 'developer') { toast('Only the developer can make someone an Admin.', 'bad'); render(); return; }
  const old = u.role; u.role = role; u.perms = defaultPerms(role);
  log('changed', 'Access', `Changed ${u.name} from ${ROLES[old].label} to ${ROLES[role].label}. Permissions reset to the role’s defaults.`);
  save(); toast(`${u.name} is now ${ROLES[role].label}. Permissions reset to defaults.`); render();
};
Acts['acc.open'] = d => openAccess(d.id);
function openAccess(id) {
  const u = userById(id), groups = [...new Set(PERMS.map(p => p.g))];
  const can_ = PERMS.filter(p => u.perms[p.k]).map(p => p.label.toLowerCase()), cannot = PERMS.filter(p => !u.perms[p.k]).map(p => p.label.toLowerCase());
  openDrawer(`What ${u.name.split(' ')[0]} can do`, `<p class="muted">${esc(ROLES[u.role].label)}. Switch things on or off. Locked items can never be given to this role.</p>
  <div class="notice ok"><span><b>Can:</b> ${esc(can_.join(', ') || 'nothing')}.</span></div><div class="notice mute"><span><b>Cannot:</b> ${esc(cannot.join(', ') || 'nothing')}.</span></div>
  ${groups.map(g => `<h4 class="sub">${g}</h4><ul class="toggles">${PERMS.filter(p => p.g === g).map(p => { const locked = permLocked(p.k, u.role), on = u.perms[p.k]; return `<li><div class="grow"><b>${esc(p.label)}</b><br><small class="muted">${esc(p.hint)}${locked ? ` <span class="lk">${ico('lock', 12)} Locked for ${esc(ROLES[u.role].label.toLowerCase())}s</span>` : ''}</small></div><button class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(p.label)}" data-act="acc.toggle" data-id="${id}" data-k="${p.k}" ${locked ? 'disabled' : ''}><i></i></button></li>`; }).join('')}</ul>`).join('')}
  <div class="drawer-actions">${btn('Reset to role defaults', 'acc.reset', { id }, 'ghost')}</div>`);
}
Acts['acc.toggle'] = d => {
  const u = userById(d.id);
  if (permLocked(d.k, u.role)) { toast('This permission is locked for this role.', 'bad'); return; }
  u.perms[d.k] = !u.perms[d.k]; const p = PERMS.find(x => x.k === d.k);
  log('changed', 'Access', `${u.perms[d.k] ? 'Gave' : 'Removed'} “${p.label}” ${u.perms[d.k] ? 'to' : 'from'} ${u.name}.`);
  save(); openAccess(d.id); const body = $('.drawer-body'); if (body) body.scrollTop = body.scrollTop;
};
Acts['acc.reset'] = d => { const u = userById(d.id); u.perms = defaultPerms(u.role); log('changed', 'Access', `Reset ${u.name}’s permissions to ${ROLES[u.role].label} defaults.`); save(); toast('Reset to defaults.'); openAccess(d.id); };
