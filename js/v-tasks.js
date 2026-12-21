'use strict';
/* Jobs: assigned to a person, finished with photo proof, confirmed by someone else.
   If a worker has no smartphone, the manager uploads the proof for them and it is labelled "on behalf of". */

Views.tasks = () => {
  const m = me(), worker = !can('assign_tasks') && !can('verify_tasks');
  const scope = worker ? 'mine' : ui.taskScope;
  const base = S.tasks.filter(t => scope === 'all' || t.assignee === m.id);
  const col = key => base.filter(t => (key === 'todo' ? t.status === 'todo' : t.status === key)).sort((a, b) => (key === 'done' ? (b.verifiedAt || '').localeCompare(a.verifiedAt || '') : a.due.localeCompare(b.due)));
  const cols = TASK_COLUMNS.map(([k, label]) => { const items = col(k).slice(0, k === 'done' ? 8 : 99); return `<section class="kcol"><h3>${label} <span class="count">${col(k).length}</span></h3>${items.length ? items.map(taskCard).join('') : '<p class="muted small pad">Nothing here.</p>'}</section>`; }).join('');
  return `${pageHead('Jobs', 'Give a job, get photo proof, then confirm it. Someone other than the person who sent the photo must confirm it.', (can('assign_tasks') ? btn(`${ico('plus', 16)} New job`, 'task.add', {}, 'primary') : '') + dlButton('tasks'))}
  <div class="filters">${worker ? '' : tabs([['all', 'Everyone'], ['mine', 'Mine']], scope, 'task.scope')}${base.some(canPickTask) ? pickButton('tasks') : ''}</div><div class="kan">${cols}</div>
  ${pickBar('tasks', base.filter(canPickTask).map(t => t.id), taskPickActions())}`;
};
/* ---------- many jobs at once ---------- */
/* Open jobs can be ticked by someone who gives out jobs; jobs waiting for a check also by someone who checks them. */
const canVerify = t => can('verify_tasks') && t.status === 'review' && t.submittedBy !== S.meId && t.assignee !== S.meId;
const canPickTask = t => (can('assign_tasks') && ['todo', 'review'].includes(t.status)) || canVerify(t);
function taskPickActions() {
  const ticked = S.tasks.filter(t => ui.pick?.ids.has(t.id)), allCheckable = ticked.length && ticked.every(canVerify);
  return [
    can('verify_tasks') ? btn(`${ico('check', 16)} Confirm done`, 'task.verifyMany', {}, allCheckable ? 'primary' : 'ghost') : '',
    can('assign_tasks') ? btn('Give to…', 'task.assignMany', {}, 'ghost') : '',
    can('assign_tasks') ? btn('Cancel', 'task.cancelMany', {}, 'ghost danger-t') : '',
  ].join('');
}
Acts['task.verifyMany'] = () => {
  const ids = pickedIds('tasks'), ticked = S.tasks.filter(t => ids.includes(t.id));
  const not = ticked.filter(t => !canVerify(t));
  if (not.length) { toast(`Only jobs waiting for a check, with proof from someone else, can be confirmed. Untick "${not[0].title}".`, 'bad'); return; }
  confirmBox({ title: `Confirm ${ids.length} ${plural(ids.length, 'job')} done?`, text: 'Each person is told their job was confirmed. Repeating jobs get their next date.', confirm: 'Confirm all',
    onYes: () => actMany('verify_tasks_many', { p_ids: ids }, `${ids.length} ${plural(ids.length, 'job')} confirmed.`) });
};
Acts['task.assignMany'] = () => {
  const ids = pickedIds('tasks');
  openModal({ title: `Give ${ids.length} ${plural(ids.length, 'job')} to…`, submit: 'Give them the jobs',
    body: `${field('Person', sel('who', activeUsers().filter(u => u.role !== 'developer').map(u => [u.id, u.name + (u.smartphone ? '' : ' (no smartphone)')])))}<p class="muted small">Only the person changes. Each job keeps its date and details, and the change shows in its history.</p>`,
    onSubmit: f => actMany('assign_tasks_many', { p_ids: ids, p_assignee: f.who }, 'Jobs given. They have been told.') });
};
Acts['task.cancelMany'] = () => {
  const ids = pickedIds('tasks');
  askReason({ title: `Cancel ${ids.length} ${plural(ids.length, 'job')}?`, text: 'They leave the board. The reason is kept with each job.', confirm: 'Cancel jobs',
    onDone: (_, note) => actMany('cancel_tasks_many', { p_ids: ids, p_reason: note }, 'Jobs cancelled.') });
};
Acts['task.scope'] = d => { ui.taskScope = d.k; render(); };
Acts['task.open'] = d => openTask(d.id);

const REPEAT_LABEL = { none: 'No', daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };

function taskCard(t) {
  const after = t.proof.filter(p => p.kind === 'after').at(-1);
  const r = pickRow('tasks', t.id, 'task.open', canPickTask(t));
  return `<button class="kcard ${t.backNote && t.status === 'todo' ? 'back' : ''} ${r.cls}" data-act="${r.act}" data-id="${t.id}">${r.box}${after ? `<img class="kimg" src="${after.data}" alt="">` : ''}<b>${esc(t.title)}</b><span class="muted small">${person(t.assignee)}</span><span class="krow">${taskBadge(t)}${t.priority === 'high' ? badge('Important', 'acc') : ''}${t.repeat !== 'none' ? badge(REPEAT_LABEL[t.repeat], 'mute') : ''}${t.proof.some(p => p.onBehalf) ? badge(`${ico('camera', 12)} By manager`, 'info') : ''}</span></button>`;
}

function openTask(id) {
  const t = S.tasks.find(x => x.id === id); if (!t) return;
  const m = me(), a = userById(t.assignee);
  const before = t.proof.filter(p => p.kind === 'before').at(-1), after = t.proof.filter(p => p.kind === 'after').at(-1);
  const isMine = t.assignee === m.id, onBehalf = !isMine && a?.smartphone === false && (can('assign_tasks') || can('verify_tasks'));
  const acts = [];
  if (t.status === 'todo' && (isMine || onBehalf)) {
    acts.push(btn(`${ico('camera', 14)} ${onBehalf ? `Upload proof for ${firstName(t.assignee)}` : 'Finish and send photo'}`, 'task.proof', { id }, 'primary'));
  }
  if (t.status === 'review' && can('verify_tasks') && t.submittedBy !== m.id) acts.push(btn('Confirm: work is done', 'task.verify', { id }, 'primary'), btn('Send back', 'task.back', { id }, 'ghost'));
  if (t.status === 'review' && t.submittedBy === m.id) acts.push(lockNote('You sent this proof. Someone else must confirm it.'));
  if (t.status === 'review' && can('verify_tasks') && t.submittedBy !== m.id && t.proof.some(p => p.onBehalf)) acts.push(lockNote('Proof was uploaded by a manager for a worker without a smartphone.'));
  if (t.status !== 'done' && can('assign_tasks')) acts.push(btn(`${ico('edit', 14)} Edit`, 'task.edit', { id }, 'ghost'), btn('Cancel job', 'task.cancel', { id }, 'ghost danger-t'));
  openDrawer(t.title, `<p>${taskBadge(t)} ${t.priority === 'high' ? badge('Important', 'acc') : ''} ${editedBadge(t)}</p>
  ${t.backNote && t.status === 'todo' ? `<div class="notice bad">${ico('alert', 18)}<span><b>Sent back:</b> ${esc(t.backNote)}</span></div>` : ''}
  <dl class="facts"><dt>Who</dt><dd>${person(t.assignee)}${a?.smartphone === false ? ` ${badge('No smartphone', 'info')}` : ''}</dd><dt>Due</dt><dd>${esc(fmtDay(t.due))} (${esc(rel(diffDays(t.due)))})</dd><dt>Given by</dt><dd>${esc(nameOf(t.by))}</dd>${t.repeat !== 'none' ? `<dt>Repeats</dt><dd>${REPEAT_LABEL[t.repeat]}</dd>` : ''}${t.notes ? `<dt>Details</dt><dd>${esc(t.notes)}</dd>` : ''}<dt>Proof</dt><dd>${t.requireProof ? 'Photo needed' : 'Photo not needed'}</dd></dl>
  ${before && after ? `<h4 class="sub">Before and after</h4>${beforeAfter(before.data, after.data, t.title)}` : t.proof.length ? `<h4 class="sub">Photos</h4>` : ''}
  ${t.proof.length ? `<div class="proofs">${t.proof.map(p => `<figure>${zoomable(p.data, `${p.kind === 'before' ? 'Before' : 'After'}: ${t.title}`)}<figcaption><b>${p.kind === 'before' ? 'Before' : 'After'}</b> · ${esc(fmtStamp(p.ts))}<br>${p.onBehalf ? `${esc(nameOf(p.by))} for ${esc(firstName(p.onBehalf))}` : esc(nameOf(p.by))}</figcaption></figure>`).join('')}</div>` : ''}
  ${(p => (p ? `<p>${mapLink(p.lat, p.lng, 'Where the photos were taken')}</p>` : ''))(t.proof.find(p => p.lat != null))}
  ${t.status === 'done' ? `<div class="notice ok"><span><b>Confirmed</b> by ${esc(nameOf(t.verifiedBy))} · ${esc(fmtStamp(t.verifiedAt))}</span></div>` : ''}${historyHtml(t)}<div class="drawer-actions">${acts.join('')}</div>`);
}

function taskForm(t) {
  return `${field('What needs doing', inp('title', { value: t?.title || '', required: true, ph: 'Slash Paddock A' }))}${field('Details (optional)', area('notes', t?.notes || '', { rows: 2 }))}
  ${row2(field('Give it to', sel('assignee', activeUsers().filter(u => u.role !== 'developer').map(u => [u.id, u.name + (u.smartphone ? '' : ' (no smartphone)')]), t?.assignee)), field('Do it by', inp('due', { type: 'date', value: t?.due || today(), required: true })))}
  ${row2(field('How important', sel('priority', [['normal', 'Normal'], ['high', 'Important']], t?.priority || 'normal')), field('Repeat', sel('repeat', Object.entries(REPEAT_LABEL), t?.repeat || 'none')))}
  ${check('requireProof', 'A photo is needed as proof', t ? t.requireProof : true)}`;
}
const taskArgs = d => ({ p_title: d.title, p_notes: d.notes, p_assignee: d.assignee, p_due: d.due, p_priority: d.priority, p_repeat: d.repeat, p_require_proof: !!d.requireProof });
Acts['task.add'] = () => openModal({
  title: 'New job', body: taskForm(), submit: 'Give job',
  onSubmit: async d => (await record('create_task', taskArgs(d), { label: `New job: ${d.title}`, ok: userById(d.assignee)?.smartphone === false ? `Job given. ${firstName(d.assignee)} has no smartphone, so the notice is marked for SMS.` : 'Job given. They have a notice.' })).ok || false,
});
Acts['task.edit'] = d => {
  const t = S.tasks.find(x => x.id === d.id);
  openModal({ title: 'Edit job', body: taskForm(t) + lockNote('Changes are saved with your name.'),
    onSubmit: async f => (await act('edit_task', { p_id: t.id, ...taskArgs(f) }, 'Saved. The change is recorded.')).ok || false });
};
/* Proof is sent once, with an optional "before" photo and the "after" photo. Then it waits for someone else to check it. */
Acts['task.proof'] = d => {
  const t = S.tasks.find(x => x.id === d.id), onBehalf = t.assignee !== S.meId;
  openModal({
    title: onBehalf ? `Proof for ${firstName(t.assignee)}` : 'Send photo proof', submit: 'Send for checking',
    body: `${onBehalf ? `<div class="notice info">${ico('phone', 18)}<span>${esc(nameOf(t.assignee))} has no smartphone, so you are sending the proof for them. The record will say so.</span></div>` : ''}${fileIn('before', 'Photos before the work (optional)')}${fileIn('after', t.requireProof ? 'Photos of the finished work' : 'Photos of the finished work (optional)')}${gpsField('Shows the job was done at the right place on the farm.')}`,
    onSubmit: async (f, files) => {
      if (t.requireProof && !files.after?.length) { toast('Please add a photo of the finished work.', 'bad'); return false; }
      const before = files.before || [], after = files.after || [];
      return (await record('submit_task_proof', { p_id: t.id, p_kinds: [...before.map(() => 'before'), ...after.map(() => 'after')], p_note: '', ...gpsArgs(f) }, {
        files: { p_paths: { area: 'tasks', list: [...before, ...after] } }, label: `Proof for the job "${t.title}"`, ok: 'Sent for checking.' })).ok || false;
    },
  });
};
Acts['task.verify'] = async d => { const r = await act('verify_task', { p_id: d.id }, 'Confirmed.'); if (r.ok) { closeOverlay(); render(); } };
Acts['task.back'] = d => {
  askReason({ title: 'Send the job back', text: 'Tell them what to fix. They will be notified.', label: 'What should change?', confirm: 'Send back', danger: false,
    onDone: async (_, note) => (await act('send_back_task', { p_id: d.id, p_note: note }, 'Sent back.')).ok || false });
};
Acts['task.cancel'] = d => {
  askReason({ title: 'Cancel this job?', text: 'It leaves the board. The reason is kept in the audit trail.', confirm: 'Cancel job',
    onDone: async (_, note) => (await act('cancel_task', { p_id: d.id, p_reason: note }, 'Job cancelled.')).ok || false });
};
