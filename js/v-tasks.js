'use strict';
/* Jobs: assigned to a person, finished with photo proof, confirmed by someone else.
   If a worker has no smartphone, the manager uploads the proof for them and it is labelled "on behalf of". */

Views.tasks = () => {
  const m = me(), worker = !can('assign_tasks') && !can('verify_tasks');
  const scope = worker ? 'mine' : ui.taskScope;
  const base = S.tasks.filter(t => scope === 'all' || t.assignee === m.id);
  const col = key => base.filter(t => (key === 'todo' ? t.status === 'todo' : t.status === key)).sort((a, b) => a.due.localeCompare(b.due));
  const cols = TASK_COLUMNS.map(([k, label]) => { const items = col(k).slice(0, k === 'done' ? 8 : 99); return `<section class="kcol"><h3>${label} <span class="count">${col(k).length}</span></h3>${items.length ? items.map(taskCard).join('') : '<p class="muted small pad">Nothing here.</p>'}</section>`; }).join('');
  return `${pageHead('Jobs', 'Give a job, get photo proof, then confirm it. Someone other than the person who sent the photo must confirm it.', can('assign_tasks') ? btn(`${ico('plus', 16)} New job`, 'task.add', {}, 'primary') : '')}
  ${worker ? '' : tabs([['all', 'Everyone'], ['mine', 'Mine']], scope, 'task.scope')}<div class="kan">${cols}</div>`;
};
Acts['task.scope'] = d => { ui.taskScope = d.k; render(); };
Acts['task.open'] = d => openTask(d.id);

function taskCard(t) {
  const after = t.proof.filter(p => p.kind === 'after').at(-1);
  return `<button class="kcard ${t.backNote && t.status === 'todo' ? 'back' : ''}" data-act="task.open" data-id="${t.id}">${after ? `<img class="kimg" src="${after.data}" alt="">` : ''}<b>${esc(t.title)}</b><span class="muted small">${person(t.assignee)}</span><span class="krow">${taskBadge(t)}${t.priority === 'high' ? badge('Important', 'acc') : ''}${t.repeat !== 'none' ? badge(t.repeat === 'daily' ? 'Every day' : 'Every week', 'mute') : ''}${t.proof.some(p => p.onBehalf) ? badge(`${ico('camera', 12)} By manager`, 'info') : ''}</span></button>`;
}

function openTask(id) {
  const t = S.tasks.find(x => x.id === id); if (!t) return;
  const m = me(), a = userById(t.assignee);
  const before = t.proof.filter(p => p.kind === 'before').at(-1), after = t.proof.filter(p => p.kind === 'after').at(-1);
  const isMine = t.assignee === m.id, onBehalf = !isMine && (can('assign_tasks') || can('verify_tasks'));
  const acts = [];
  if (t.status === 'todo' && (isMine || onBehalf)) {
    acts.push(btn(`${ico('camera', 14)} ${after ? 'Send a new photo' : onBehalf ? `Upload proof for ${firstName(t.assignee)}` : 'Finish and send photo'}`, 'task.proof', { id }, 'primary'));
    if (!before && t.requireProof) acts.push(btn('Add a “before” photo', 'task.proof', { id, kind: 'before' }, 'ghost'));
  }
  if (t.status === 'review' && can('verify_tasks') && t.submittedBy !== m.id) acts.push(btn('Confirm: work is done', 'task.verify', { id }, 'primary'), btn('Send back', 'task.back', { id }, 'ghost'));
  if (t.status === 'review' && t.submittedBy === m.id) acts.push(lockNote('You sent this proof. Someone else must confirm it.'));
  if (t.status === 'review' && can('verify_tasks') && t.submittedBy !== m.id && t.proof.some(p => p.onBehalf)) acts.push(lockNote('Proof was uploaded by a manager for a worker without a smartphone.'));
  if (t.status !== 'done' && can('assign_tasks')) acts.push(btn(`${ico('edit', 14)} Edit`, 'task.edit', { id }, 'ghost'));
  openDrawer(t.title, `<p>${taskBadge(t)} ${t.priority === 'high' ? badge('Important', 'acc') : ''} ${editedBadge(t)}</p>
  ${t.backNote && t.status === 'todo' ? `<div class="notice bad">${ico('alert', 18)}<span><b>Sent back:</b> ${esc(t.backNote)}</span></div>` : ''}
  <dl class="facts"><dt>Who</dt><dd>${person(t.assignee)}${a?.smartphone === false ? ` ${badge('No smartphone', 'info')}` : ''}</dd><dt>Due</dt><dd>${esc(fmtDay(t.due))} (${esc(rel(diffDays(t.due)))})</dd><dt>Given by</dt><dd>${esc(nameOf(t.by))}</dd>${t.repeat !== 'none' ? `<dt>Repeats</dt><dd>${t.repeat === 'daily' ? 'Every day' : 'Every week'}</dd>` : ''}${t.notes ? `<dt>Details</dt><dd>${esc(t.notes)}</dd>` : ''}<dt>Proof</dt><dd>${t.requireProof ? 'Photo needed' : 'Photo not needed'}</dd></dl>
  ${before && after ? `<h4 class="sub">Before and after</h4>${beforeAfter(before.data, after.data, t.title)}` : t.proof.length ? `<h4 class="sub">Photos</h4>` : ''}
  ${t.proof.length ? `<div class="proofs">${t.proof.map(p => `<figure>${photo(p.data, `${p.kind} photo`)}<figcaption><b>${p.kind === 'before' ? 'Before' : 'After'}</b> · ${esc(fmtStamp(p.ts))}<br>${p.onBehalf ? `${esc(nameOf(p.by))} for ${esc(firstName(p.onBehalf))}` : esc(nameOf(p.by))}</figcaption></figure>`).join('')}</div>` : ''}
  ${t.status === 'done' ? `<div class="notice ok"><span><b>Confirmed</b> by ${esc(nameOf(t.verifiedBy))} · ${esc(fmtStamp(t.verifiedAt))}</span></div>` : ''}${historyHtml(t)}<div class="drawer-actions">${acts.join('')}</div>`);
}

function taskForm(t) {
  return `${field('What needs doing', inp('title', { value: t?.title || '', required: true, ph: 'Slash Paddock A' }))}${field('Details (optional)', area('notes', t?.notes || '', { rows: 2 }))}
  ${row2(field('Give it to', sel('assignee', activeUsers().filter(u => u.role !== 'developer').map(u => [u.id, u.name + (u.smartphone ? '' : ' (no smartphone)')]), t?.assignee)), field('Do it by', inp('due', { type: 'date', value: t?.due || today(), required: true })))}
  ${row2(field('How important', sel('priority', [['normal', 'Normal'], ['high', 'Important']], t?.priority || 'normal')), field('Repeat', sel('repeat', [['none', 'No'], ['daily', 'Every day'], ['weekly', 'Every week']], t?.repeat || 'none')))}
  ${check('requireProof', 'A photo is needed as proof', t ? t.requireProof : true)}`;
}
Acts['task.add'] = () => openModal({
  title: 'New job', body: taskForm(), submit: 'Give job',
  onSubmit: d => {
    const t = { id: uid('t'), title: d.title.trim(), notes: d.notes.trim(), assignee: d.assignee, by: S.meId, due: d.due, priority: d.priority, status: 'todo', repeat: d.repeat, requireProof: d.requireProof, proof: [], edits: [] };
    S.tasks.push(t); log('created', 'Job', `Gave “${t.title}” to ${nameOf(t.assignee)}, due ${fmtLong(t.due)}.`);
    notify(t.assignee, `New job: ${t.title} (due ${fmtDay(t.due)})`, { view: 'tasks', open: t.id });
    save(); toast(userById(t.assignee).smartphone ? 'Job given. They have a notice.' : `${firstName(t.assignee)} has no smartphone. An SMS goes out (demo).`);
  },
});
Acts['task.edit'] = d => {
  const t = S.tasks.find(x => x.id === d.id);
  openModal({ title: 'Edit job', body: taskForm(t) + lockNote('Changes are saved with your name.'), onSubmit: f => { const moved = f.assignee !== t.assignee; applyEdit(t, { title: f.title.trim(), notes: f.notes.trim(), assignee: f.assignee, due: f.due, priority: f.priority, repeat: f.repeat, requireProof: f.requireProof }, 'Job', `Edited “${t.title}”`, { title: 'Title', notes: 'Details', assignee: 'Given to', due: 'Due', priority: 'Importance', repeat: 'Repeat', requireProof: 'Photo needed' }); if (moved) notify(t.assignee, `New job: ${t.title}`, { view: 'tasks', open: t.id }); save(); toast('Saved. The change is recorded.'); } });
};
Acts['task.proof'] = d => {
  const t = S.tasks.find(x => x.id === d.id), onBehalf = t.assignee !== S.meId, kind = d.kind || 'after';
  openModal({
    title: kind === 'before' ? 'Add a “before” photo' : onBehalf ? `Proof for ${firstName(t.assignee)}` : 'Send photo proof', submit: kind === 'before' ? 'Save photo' : 'Send for checking',
    body: `${onBehalf ? `<div class="notice info">${ico('phone', 18)}<span>You are uploading for ${esc(nameOf(t.assignee))}. The record will say so.</span></div>` : ''}${fileIn('photo', kind === 'before' ? 'Photo before you start' : 'Photo of the finished work')}${kind === 'after' ? field('Note (optional)', area('note', '', { rows: 2 })) : ''}`,
    onSubmit: async (f, files) => {
      if (t.requireProof && !files.photo?.[0]) { toast('Please add a photo.', 'bad'); return false; }
      if (files.photo?.[0]) t.proof.push({ id: uid('x'), kind, data: await shrinkImage(files.photo[0]), by: S.meId, onBehalf: onBehalf ? t.assignee : null, ts: nowIso() });
      if (kind === 'after') {
        t.status = 'review'; t.submittedBy = S.meId; t.submittedAt = nowIso(); t.backNote = '';
        log('submitted', 'Job proof', `${onBehalf ? `Uploaded proof for ${nameOf(t.assignee)}: ` : 'Finished: '}“${t.title}”.`);
        notify(activeUsers().filter(u => u.perms.verify_tasks && u.id !== S.meId).map(u => u.id), `“${t.title}” is ready to check.`, { view: 'tasks', open: t.id });
      }
      save(); toast(kind === 'after' ? 'Sent for checking.' : 'Saved.');
    },
  });
};
Acts['task.verify'] = d => {
  const t = S.tasks.find(x => x.id === d.id);
  t.status = 'done'; t.verifiedBy = S.meId; t.verifiedAt = nowIso();
  log('confirmed', 'Job', `Confirmed “${t.title}” done (${nameOf(t.assignee)}).`);
  notify([t.assignee, t.submittedBy], `“${t.title}” was confirmed as done. Thank you.`, { view: 'tasks', open: t.id });
  if (t.repeat !== 'none') { S.tasks.push({ ...t, id: uid('t'), status: 'todo', due: addDays(t.due > today() ? t.due : today(), t.repeat === 'daily' ? 1 : 7), proof: [], submittedBy: null, submittedAt: null, verifiedBy: null, verifiedAt: null, backNote: '', edits: [] }); }
  save(); toast('Confirmed.'); closeOverlay(); render();
};
Acts['task.back'] = d => {
  const t = S.tasks.find(x => x.id === d.id);
  askReason({ title: 'Send the job back', text: 'Tell them what to fix. They will be notified.', label: 'What should change?', confirm: 'Send back', danger: false, onDone: (_, note) => { t.status = 'todo'; t.backNote = note; log('sent back', 'Job', `Sent back “${t.title}”: ${note}`); notify([t.assignee, t.submittedBy], `“${t.title}” was sent back: ${note}`, { view: 'tasks', open: t.id }); save(); toast('Sent back.'); } });
};
