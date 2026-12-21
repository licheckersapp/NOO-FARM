'use strict';
/* People: the team, worker payments (confirmed by the worker, with a transaction ID) and access control. */

const PAY_STATUS = { recorded: ['Waiting for worker to confirm', 'warn'], confirmed: ['Confirmed by worker', 'ok'], matched: ['Matched to statement', 'ok'], disputed: ['Disputed', 'bad'], voided: ['Cancelled', 'mute'] };
const payBadge = p => badge(PAY_STATUS[p.status][0], PAY_STATUS[p.status][1]);
/* Same order as the database's app.role_rank: the developer is above the owner side, which is above managers and workers. */
const RANK = { developer: 5, owner: 4, admin: 4, manager: 2, worker: 1 };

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
  return m.role === 'manager' ? ['worker'] : [];
}

Views.people = () => {
  const items = [['team', 'Team'], ['pay', can('see_payroll') ? 'Worker payments' : 'My payments']];
  if (can('manage_access')) items.push(['access', 'Roles and access']);
  if (!items.some(i => i[0] === ui.peopleTab)) ui.peopleTab = 'team';
  const body = ui.peopleTab === 'team' ? teamTab() : ui.peopleTab === 'pay' ? payTab() : accessTab();
  return `${pageHead('People', 'Everyone who works on the farm, what they are paid, and what they can do in the app.', (can('manage_people') && ui.peopleTab === 'team' ? btn(`${ico('plus', 16)} Add a person`, 'ppl.add', {}, 'primary') : can('pay_workers') && ui.peopleTab === 'pay' ? btn(`${ico('plus', 16)} Record a payment`, 'pay.add', {}, 'primary') : '') + (ui.peopleTab === 'pay' ? dlButton('payments') : ui.peopleTab === 'team' ? dlButton('people') : ''))}${tabs(items, ui.peopleTab, 'ppl.tab')}<div class="panel">${body}</div>`;
};
Acts['ppl.tab'] = d => { ui.peopleTab = d.k; render(); };

/* ---------- team ---------- */
function teamTab() {
  const card = u => `<button class="card person ${u.status}" data-act="ppl.open" data-id="${u.id}">${avatar(u.id, 48)}<div class="grow"><b>${esc(u.name)}</b><br><span class="muted small">${esc(ROLES[u.role].label)}</span><br>${u.smartphone ? '' : badge(`${ico('phone', 12)} No smartphone`, 'info')} ${u.status === 'removed' ? badge('Removed', 'bad') : ''}</div>${ico('chev', 16)}</button>`;
  const active = S.users.filter(u => u.status === 'active'), removed = S.users.filter(u => u.status === 'removed');
  const joins = can('manage_people') ? joinRequestsHtml() : '';
  const invites = can('manage_people') && S.invites.length ? `<h4 class="sub">Invited, not signed in yet</h4><ul class="mini">${S.invites.map(i => `<li><span class="grow"><b>${esc(i.email)}</b><br><small class="muted">${esc(ROLES[i.role].label)} · invited ${esc(fmtLong(isoDay(i.ts)))}</small></span>${btn('Cancel invite', 'ppl.uninvite', { id: i.id }, 'sm ghost')}</li>`).join('')}</ul>` : '';
  return `${joins}${invites}<div class="cards people">${active.map(card).join('')}</div>${removed.length ? `<h4 class="sub">Removed (kept for the records)</h4><div class="cards people">${removed.map(card).join('')}</div>` : ''}`;
}
function openPerson(id) {
  const u = userById(id); if (!u) return;
  const m = me(), canSeePay = can('see_payroll') || m.id === u.id;
  const pays = S.payments.filter(p => p.worker === id && p.status !== 'voided').sort((a, b) => b.paidOn.localeCompare(a.paidOn));
  const open = S.tasks.filter(t => t.assignee === id && t.status !== 'done').length;
  const acts = [];
  if (u.status === 'active' && can('pay_workers') && !isTop(u.role)) acts.push(btn('Record a payment', 'pay.add', { worker: id }, 'primary'));
  if ((can('manage_people') && canManageTarget(u)) || m.id === u.id) acts.push(btn(`${ico('edit', 14)} Edit details`, 'ppl.edit', { id }, 'ghost'));
  if (u.status === 'active' && can('manage_people') && canManageTarget(u)) acts.push(btn('Remove from the farm', 'ppl.remove', { id }, 'ghost danger-t'));
  if (u.status === 'removed' && can('manage_people') && canManageTarget(u)) acts.push(btn('Bring back', 'ppl.reinstate', { id }, 'ghost'));
  openDrawer(u.name, `<div class="who-big">${avatar(id, 64)}<div><p>${badge(ROLES[u.role].label, isTop(u.role) ? 'acc' : 'mute')} ${u.status === 'removed' ? badge('Removed', 'bad') : ''}</p><p class="muted small">Joined ${esc(fmtLong(u.since))}</p></div></div>
  <dl class="facts"><dt>Phone</dt><dd>${esc(u.phone || '—')} ${u.smartphone ? '' : badge('No smartphone: gets SMS', 'info')}</dd>${u.job ? `<dt>Job</dt><dd>${esc(u.job)}</dd>` : ''}<dt>Email</dt><dd>${esc(u.email)}</dd>${canSeePay && !isTop(u.role) ? `<dt>Pay</dt><dd>${ugx(u.wage)} a month</dd>` : ''}${u.status === 'active' ? `<dt>Open jobs</dt><dd>${open}</dd>` : ''}</dl>
  ${u.removal ? `<div class="notice bad">${ico('alert', 18)}<span><b>Removed ${esc(fmtLong(isoDay(u.removal.ts)))} by ${esc(nameOf(u.removal.by))}.</b><br>Reason: ${esc(u.removal.reason)}<br>This person can no longer sign in. Their history stays.</span></div>` : ''}
  ${canSeePay && pays.length ? `<h4 class="sub">Payments</h4><ul class="mini">${pays.slice(0, 5).map(p => `<li><button data-act="pay.open" data-id="${p.id}"><span class="grow">${esc(p.period)} · ${esc(fmtLong(p.paidOn))}</span><b>${ugx(p.amount)}</b>${payBadge(p)}</button></li>`).join('')}</ul>` : ''}${historyHtml(u)}
  <div class="drawer-actions">${acts.join('')}</div>`);
}
Acts['ppl.open'] = d => openPerson(d.id);

function personForm(u) {
  const self = u && u.id === S.meId && !isTop(u.role);
  return `${field('Full name', inp('name', { value: u?.name || '', required: true }))}${row2(field('Phone', inp('phone', { value: u?.phone || '', ph: '+256 …' })), u ? field('Email', `<p class="static">${esc(u.email)}</p>`, 'The sign-in email cannot be changed.') : field('Email', inp('email', { type: 'email', required: true }), 'They sign in with Google using this email.'))}
  ${self ? '' : field('Job (optional)', inp('job', { value: u?.job || '', ph: 'Herdsman, milker, farm manager…' }))}
  ${check('smartphone', 'Has a smartphone', u ? u.smartphone : true)}<p class="muted small">Without a smartphone, their notices are marked for SMS, and a manager can send photo proof and confirm payments for them.</p>
  ${can('see_payroll') && !self ? field('Monthly pay (UGX)', inp('wage', { type: 'number', min: 0, value: u?.wage ?? 0 })) : ''}`;
}
/* ---------- asking to join ---------- */
/* Someone signed in with Google without an invite. They see nothing until approved here. */
function joinRequestsHtml() {
  const waiting = pendingJoins(), declined = S.joinRequests.filter(r => r.status === 'declined');
  const row = r => `<li><span class="grow"><b>${esc(r.email)}</b><br><small class="muted">${r.name !== r.email ? `${esc(r.name)} (name on Google) · ` : ''}asked ${esc(fmtStamp(r.ts))}</small></span>${r.status === 'pending'
    ? `${btn('Approve', 'join.approve', { id: r.id }, 'sm primary')}${btn('Decline', 'join.decline', { id: r.id }, 'sm ghost')}`
    : btn('Look again', 'join.reopen', { id: r.id }, 'sm ghost')}</li>`;
  return `${waiting.length ? `<section class="join-box"><h4 class="sub">Asking to join (${waiting.length})</h4><p class="muted small">They signed in with Google. Approve only people you know: they will see farm records for their role.</p><ul class="mini">${waiting.map(row).join('')}</ul></section>` : ''}
  ${declined.length ? `<details class="explain"><summary>Declined (${declined.length})</summary><ul class="mini">${declined.map(row).join('')}</ul></details>` : ''}`;
}
const joinById = id => S.joinRequests.find(r => r.id === id);
Acts['join.approve'] = d => {
  const r = joinById(d.id); if (!r) return;
  openModal({
    title: 'Approve to join', submit: 'Approve',
    body: `<p><b>${esc(r.email)}</b>${r.name !== r.email ? `<br><span class="muted small">Name on Google: ${esc(r.name)}</span>` : ''}</p>
    ${field('Role', sel('role', assignableRoles().map(x => [x, ROLES[x].label]), 'worker'))}
    ${field('Job (optional)', inp('job', { ph: 'Herdsman, milker, farm manager…' }))}
    ${can('see_payroll') ? field('Monthly pay in UGX (optional)', inp('wage', { type: 'number', min: 0 })) : ''}
    ${check('smartphone', 'Has a smartphone', true)}
    <p class="muted small">They confirm their own name and phone when they next open the app.${me().role !== 'developer' ? ' Only the developer can make someone an Admin.' : ''}</p>`,
    onSubmit: async f => (await act('approve_join', { p_user: r.id, p_role: f.role, p_job_title: f.job || null, p_has_smartphone: !!f.smartphone, p_wage: f.wage ? Math.round(num(f.wage)) : null },
      `${r.email} is now on the farm.`)).ok || false,
  });
};
Acts['join.decline'] = d => {
  const r = joinById(d.id); if (!r) return;
  askReason({
    title: `Decline ${r.email}?`, confirm: 'Decline', label: 'Why (only farm managers see this)',
    text: 'They will not get into the farm. You can look at the request again later.',
    onDone: async (_, note) => (await act('decline_join', { p_user: r.id, p_reason: note }, 'Declined.')).ok || false,
  });
};
Acts['join.reopen'] = async d => { await act('reopen_join', { p_user: d.id }, 'The request is waiting again.'); render(); };

/* An invite needs only the email and the role. The person writes their own name and phone when they first sign in. */
Acts['ppl.add'] = () => openModal({
  title: 'Invite a person', submit: 'Send invite',
  body: `${field('Their email', inp('email', { type: 'email', required: true, ph: 'name@gmail.com' }), 'They sign in with Google using this email.')}
  ${field('Role', sel('role', assignableRoles().map(r => [r, ROLES[r].label]), 'worker'))}
  ${field('Job (optional)', inp('job', { ph: 'Herdsman, milker, farm manager…' }))}
  ${can('see_payroll') ? field('Monthly pay in UGX (optional)', inp('wage', { type: 'number', min: 0 })) : ''}
  ${check('smartphone', 'Has a smartphone', true)}
  <p class="muted small">You do not type their name: they confirm their own name and phone the first time they sign in. You can fine-tune what they may do under Roles and access.${me().role !== 'developer' ? ' Only the developer can make someone an Admin.' : ''}</p>`,
  onSubmit: async d => {
    const email = d.email.trim().toLowerCase();
    const r = await act('invite_person', { p_email: email, p_role: d.role, p_label: null, p_job_title: d.job || null, p_has_smartphone: !!d.smartphone, p_wage: d.wage ? Math.round(num(d.wage)) : null });
    if (!r.ok) return false;
    openDrawer('Invite saved', `<p><b>${esc(email)}</b> can now join the farm as ${esc(ROLES[d.role].label)}.</p><p>Send them this link and ask them to sign in with Google using that email:</p><p><code>${esc(location.origin + location.pathname)}</code></p><p class="muted small">Until they sign in, they show under “Invited, not signed in yet”.</p>`);
  },
});
Acts['ppl.uninvite'] = async d => { await act('cancel_invite', { p_invite: d.id }, 'Invite cancelled.'); render(); };
Acts['ppl.edit'] = d => {
  const u = userById(d.id);
  openModal({ title: `Edit ${u.name}`, body: personForm(u) + lockNote('Changes are saved with your name.'),
    onSubmit: async f => (await act('update_person', { p_id: u.id, p_full_name: f.name, p_phone: f.phone, p_job_title: f.job ?? u.job, p_has_smartphone: !!f.smartphone,
      p_wage: f.wage !== undefined ? Math.round(num(f.wage)) : u.wage || null }, 'Saved. The change is recorded.')).ok || false });
};
Acts['ppl.remove'] = d => {
  const u = userById(d.id), open = S.tasks.filter(t => t.assignee === u.id && t.status !== 'done').length;
  askReason({
    title: `Remove ${u.name}?`, confirm: 'Remove', reasons: ['Misconduct', 'Poor performance', 'Theft or loss', 'Contract ended', 'Resigned', 'Other'],
    text: `${esc(u.name)} will lose access at once. Their records, photos and payments stay for the audit trail.${open ? ` <b>${open} open ${plural(open, 'job')} will need a new person.</b>` : ''}`,
    onDone: async (reason, note) => (await act('remove_person', { p_id: u.id, p_reason: `${reason}. ${note}` }, `${u.name} removed.`)).ok || false,
  });
};
Acts['ppl.reinstate'] = async d => { const r = await act('reinstate_person', { p_id: d.id }, 'Brought back.'); if (r.ok) { closeOverlay(); render(); } };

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
  const steps = [`<li><b>Recorded</b> by ${esc(nameOf(p.by))} · ${esc(fmtStamp(p.recordedAt))}<br><small class="muted">Paid on ${esc(fmtLong(p.paidOn))}${p.time ? ` at ${esc(p.time)}` : ''}</small></li>`];
  if (p.confirmedAt && p.status !== 'disputed') steps.push(`<li class="ok"><b>Confirmed</b> ${p.confirmMode === 'proxy' ? `by ${esc(nameOf(p.confirmedBy))} on behalf of ${esc(w.name)}` : `by ${esc(w.name)}`} · ${esc(fmtStamp(p.confirmedAt))}</li>`);
  if (p.status === 'matched') steps.push(`<li class="ok"><b>Matched</b> to the statement by ${esc(nameOf(p.matchedBy))} · ${esc(fmtStamp(p.matchedAt))}</li>`);
  if (p.status === 'recorded') steps.push('<li class="wait"><b>Waiting</b> for the worker to confirm</li>');
  if (p.status === 'disputed') steps.push(`<li class="bad"><b>Disputed</b> by ${esc(w.name)}: ${esc(p.disputeNote)}</li>`);
  if (p.status === 'voided') steps.push(`<li class="bad"><b>Cancelled</b> · reason: ${esc(p.voidReason)}</li>`);
  const acts = [];
  if (mine && p.status === 'recorded') acts.push(btn('Yes, I received this', 'pay.confirm', { id }, 'primary'), btn('I did not receive this', 'pay.dispute', { id }, 'ghost danger-t'));
  /* Confirming for someone else: only for a worker without a smartphone, never by the person who paid. */
  if (!mine && ['recorded', 'disputed'].includes(p.status) && !w.smartphone && p.by !== S.meId && (owner || can('verify_tasks'))) acts.push(btn('Confirm on their behalf, with a photo', 'pay.proxy', { id }, 'primary'));
  if (!mine && p.status === 'recorded' && w.smartphone) acts.push(lockNote(`${w.name} confirms this in the app.`));
  if (p.status === 'confirmed' && can('approve_finance')) acts.push(btn('Mark as matched to the statement', 'pay.match', { id }, 'primary'));
  if (['recorded', 'disputed'].includes(p.status) && owner) acts.push(btn(`${ico('edit', 14)} Edit`, 'pay.edit', { id }, 'ghost'));
  if (p.status !== 'voided' && can('void_records')) acts.push(btn('Cancel this payment', 'pay.void', { id }, 'ghost danger-t'));
  openDrawer(`${ugx(p.amount)} to ${w.name}`, `<p>${payBadge(p)} ${editedBadge(p)}</p>
    <dl class="facts"><dt>For</dt><dd>${esc(p.period)}</dd><dt>How</dt><dd>${esc(p.method)}</dd><dt>Transaction ID</dt><dd>${p.txId ? `<code>${esc(p.txId)}</code><br><small class="muted">Find this on the ${p.method === 'Bank' ? 'bank' : 'mobile money'} statement to prove the payment.</small>` : '<span class="muted">Cash: no ID</span>'}</dd>${p.note ? `<dt>Note</dt><dd>${esc(p.note)}</dd>` : ''}</dl>
    ${signImage(p.signature, `Signed by ${w.name}`)}${p.proofs.length ? `<h4 class="sub">Proof ${p.proofs.length > 1 ? `photos (${p.proofs.length})` : 'photo'}</h4><div class="thumbs" data-gallery>${p.proofs.map((x, i) => zoomable(x, `Proof ${i + 1}: ${ugx(p.amount)} to ${w.name}`)).join('')}</div>` : ''}
    <h4 class="sub">Progress</h4><ul class="steps">${steps.join('')}</ul>${historyHtml(p)}<div class="drawer-actions">${acts.join('')}</div>`);
}
Acts['pay.confirm'] = d => {
  const p = S.payments.find(x => x.id === d.id);
  openModal({ title: `Confirm you received ${ugx(p.amount)}`, submit: 'Yes, I received it',
    body: `<p>Only confirm when the money is on your phone or in your hand.</p>${signField('signature', 'Your signature (optional)')}`,
    onSubmit: async (f, files) => {
      const sig = files.signature?.length ? await tryUpload('signatures', files.signature) : [];
      if (!sig) return false;
      const r = await act('confirm_payment', { p_id: p.id, p_proxy_photos: [], p_signature: sig[0] || null }, 'Thank you. Payment confirmed.');
      if (r.ok) setTimeout(() => openPayment(p.id));
      return r.ok || false;
    } });
};
Acts['pay.dispute'] = d => askReason({ title: 'I did not receive this', text: 'The owner will be told at once and will check the transaction ID.', label: 'What happened?', confirm: 'Send',
  onDone: async (_, note) => (await act('dispute_payment', { p_id: d.id, p_reason: note }, 'Sent. The owner will check.')).ok || false });
Acts['pay.proxy'] = d => {
  const p = S.payments.find(x => x.id === d.id), w = userById(p.worker);
  openModal({ title: `Confirm for ${w.name}`, submit: 'Confirm with proof', body: `<p class="muted">${esc(w.name)} has no smartphone. Attach a photo of the payment SMS on their phone, and let them sign below. The record will show that you confirmed it for them.</p>${fileIn('proof', 'Photo proof (required)', { hint: 'A photo of the payment SMS on their phone. You can add several.' })}${signField('signature', `${w.name} signs here (optional)`)}`,
    onSubmit: async (f, files) => {
      if (!files.proof?.length) { toast('Please add a photo as proof.', 'bad'); return false; }
      const paths = await tryUpload('payments', files.proof); if (!paths) return false;
      const sig = files.signature?.length ? await tryUpload('signatures', files.signature) : [];
      if (!sig) return false;
      return (await act('confirm_payment', { p_id: p.id, p_proxy_photos: paths, p_signature: sig[0] || null }, 'Confirmed with photo proof.')).ok || false;
    } });
};
Acts['pay.match'] = async d => { const r = await act('match_payment', { p_id: d.id }, 'Marked as matched.'); if (r.ok) openPayment(d.id); };
Acts['pay.void'] = d => askReason({ title: 'Cancel this payment record?', text: 'It stays on the list with your reason. The linked money record is cancelled too.', confirm: 'Cancel payment',
  onDone: async (_, note) => (await act('void_payment', { p_id: d.id, p_reason: note }, 'Payment cancelled.')).ok || false });

function payForm(p, workerId) {
  const people = activeUsers().filter(u => !isTop(u.role));
  const w = p ? userById(p.worker) : userById(workerId) || people[0];
  return `${p ? '' : field('Worker', sel('worker', people.map(u => [u.id, u.name]), w?.id))}
  ${row2(field('Amount (UGX)', inp('amount', { type: 'number', min: 1, value: p?.amount ?? w?.wage ?? '', required: true })), field('What it is for', inp('period', { value: p?.period || `${new Date().toLocaleDateString('en-GB', { month: 'long' })} salary`, required: true })))}
  ${row2(field('Date paid', inp('paidOn', { type: 'date', value: p?.paidOn || today(), max: today(), required: true }), 'A past date is allowed. It will show as recorded late.'), field('Time paid (optional)', inp('time', { type: 'time', value: p?.time || nowHm() })))}
  ${row2(field('How it was paid', sel('method', ['Mobile money', 'Bank', 'Cash'], p?.method || 'Mobile money')), field('Transaction ID', inp('txId', { value: p?.txId || '', ph: 'From the SMS or bank message' }), 'Required for mobile money and bank.'))}
  ${field('Note (optional)', area('note', p?.note || '', { rows: 2 }))}`;
}
const payArgs = f => ({ p_amount: Math.round(num(f.amount)), p_paid_on: f.paidOn, p_paid_time: f.time || null, p_period: f.period, p_method: f.method, p_tx: f.txId, p_note: f.note });
Acts['pay.add'] = d => openModal({
  title: 'Record a payment', body: payForm(null, d.worker), wide: true, submit: 'Record payment',
  onSubmit: async f => {
    if (f.method !== 'Cash' && !f.txId.trim()) { toast('Please add the transaction ID. It protects everyone.', 'bad'); return false; }
    const w = userById(f.worker);
    return (await record('record_payment', { p_worker: f.worker, ...payArgs(f) }, { label: `Payment to ${w.name}: ${ugx(num(f.amount))}`,
      ok: w.smartphone ? `${firstName(w.id)} will be asked to confirm.` : `${firstName(w.id)} has no smartphone: the notice is marked for SMS, and a manager confirms with a photo.` })).ok || false;
  },
});
Acts['pay.edit'] = d => {
  const p = S.payments.find(x => x.id === d.id);
  openModal({ title: 'Edit payment', body: payForm(p) + lockNote('After a change, the worker must confirm again.'), wide: true,
    onSubmit: async f => {
      if (f.method !== 'Cash' && !f.txId.trim()) { toast('Please add the transaction ID.', 'bad'); return false; }
      return (await act('edit_payment', { p_id: p.id, ...payArgs(f) }, 'Saved. The worker will confirm again.')).ok || false;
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
  <ul class="acc-list">${rows}</ul>
  <details class="explain"><summary>What each role means</summary><div class="cards four">${roleCards}</div></details>`;
}
Changes['acc.role'] = async (role, el) => {
  const u = userById(el.dataset.id); if (!u || role === u.role) return;
  if (role === 'admin' && me().role !== 'developer') { toast('Only the developer can make someone an Admin.', 'bad'); render(); return; }
  await act('set_person_role', { p_id: u.id, p_role: role }, `${u.name} is now ${ROLES[role].label}. Permissions reset to that role's defaults.`);
  render();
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
Acts['acc.toggle'] = async d => {
  const u = userById(d.id);
  if (permLocked(d.k, u.role)) { toast('This permission is locked for this role.', 'bad'); return; }
  const r = await act('set_permission', { p_user: u.id, p_perm: d.k, p_allowed: !u.perms[d.k] });
  if (r.ok) { const y = $('.drawer-body')?.scrollTop; openAccess(d.id); const body = $('.drawer-body'); if (body && y) body.scrollTop = y; }
};
Acts['acc.reset'] = async d => { const r = await act('reset_permissions', { p_user: d.id }, 'Reset to the role defaults.'); if (r.ok) openAccess(d.id); };
