'use strict';
/* Checklists: the owner side or a manager makes a short list (yes/no, a number, or a few words per item);
   anyone who adds records fills it in, also with no signal. A "no" is a problem and the owner side is told. */

const CHECK_KINDS = { yes: 'Yes / no', number: 'A number', text: 'A few words' };
const canMakeLists = () => isTop(me().role) || me().role === 'manager';
const runsOf = id => S.checkRuns.filter(r => r.list === id && r.status === 'ok');

Views.checks = () => {
  const lists = S.checklists;
  const recent = S.checkRuns.filter(r => r.status === 'ok').slice(0, 20);
  const card = l => {
    const last = runsOf(l.id)[0], doneToday = last && last.date === today();
    return `<article class="card check-card"><div class="tile-head"><h3>${esc(l.title)}</h3>${doneToday ? badge('Done today', 'ok') : badge('Not done today', 'mute')}</div>
      ${l.about ? `<p class="muted">${esc(l.about)}</p>` : ''}<p class="small muted">${l.items.length} ${plural(l.items.length, 'item')}${l.sec ? ` · ${esc(sectionById(l.sec)?.name || '')}` : ''}
      ${last ? ` · last by ${esc(firstName(last.by))}, ${esc(fmtDay(last.date))}${last.problems ? ` · <b class="bad-t">${last.problems} ${plural(last.problems, 'problem')}</b>` : ''}` : ' · never filled in'}</p>
      <div class="card-actions">${can('add_records') ? btn(`${ico('check', 16)} Fill in`, 'checks.fill', { id: l.id }, 'primary') : ''}${canMakeLists() ? btn(`${ico('edit', 14)} Change`, 'checks.edit', { id: l.id }, 'ghost') + btn('Put away', 'checks.archive', { id: l.id }, 'ghost danger-t') : ''}</div></article>`;
  };
  const runRow = r => { const l = S.checklists.find(x => x.id === r.list) || S.oldLists[r.list]; return `<li><button data-act="checks.run" data-id="${r.id}"><span class="grow">${esc(l?.title || 'Checklist')}<br><small class="muted">${esc(fmtDay(r.date))} · ${esc(firstName(r.by))}</small></span>${r.problems ? badge(`${r.problems} ${plural(r.problems, 'problem')}`, 'bad') : badge('All fine', 'ok')}</button></li>`; };
  return `${pageHead('Checklists', 'Short lists to tick on the farm. A “no” tells the owner side straight away.', canMakeLists() ? btn(`${ico('plus', 16)} New checklist`, 'checks.new', {}, 'primary') : '')}
  ${lists.length ? `<div class="cards">${lists.map(card).join('')}</div>` : empty('No checklists yet', canMakeLists() ? 'Make one for a job done the same way every day, like the morning kraal check.' : 'The owner side has not made any checklists yet.')}
  ${recent.length ? `<section class="card"><h3>Filled in lately</h3><ul class="mini">${recent.map(runRow).join('')}</ul></section>` : ''}`;
};

/* ---------------------------------------------------------------- making a checklist */
const itemRow = (it = {}, i) => `<div class="check-item" data-row>
  <input name="lbl_${i}" value="${esc(it.label || '')}" placeholder="What to check, e.g. Water troughs full" aria-label="Item ${i + 1}">
  <select name="kind_${i}" aria-label="Kind of answer">${Object.entries(CHECK_KINDS).map(([k, l]) => `<option value="${k}" ${k === (it.kind || 'yes') ? 'selected' : ''}>${l}</option>`).join('')}</select>
  <label class="check sm"><input type="checkbox" name="req_${i}" ${it.required === false ? '' : 'checked'}> <span>Must answer</span></label>
  <input type="hidden" name="id_${i}" value="${esc(it.id || '')}"><button type="button" class="icon-btn sm" data-act="checks.dropItem" aria-label="Remove this item">${ico('x', 16)}</button></div>`;
function listForm(l) {
  const items = l?.items?.length ? l.items : [{}, {}, {}];
  return `${field('Name', inp('title', { value: l?.title || '', required: true, ph: 'Morning kraal check' }))}
  ${field('When and why (optional)', inp('about', { value: l?.about || '', ph: 'Before milking, every day' }))}
  ${field('Section (optional)', sel('sec', [['', 'Whole farm'], ...S.sections.map(s => [s.id, s.name])], l?.sec || ''))}
  <div class="field"><span>Items to check</span><div id="check-items">${items.map(itemRow).join('')}</div>
  <button type="button" class="btn ghost sm" data-act="checks.addItem">${ico('plus', 14)} Add an item</button>
  <small>Most items are yes / no. A “no” is counted as a problem.</small></div>`;
}
function itemsFrom(form) {
  return $$('[data-row]', $('#check-items')).map(row => {
    const n = $('input[name^="lbl_"]', row).name.slice(4);
    return { id: form[`id_${n}`], label: (form[`lbl_${n}`] || '').trim(), kind: form[`kind_${n}`], required: !!form[`req_${n}`] };
  }).filter(it => it.label);
}
let itemSeq = 100;
Acts['checks.addItem'] = () => { const box = $('#check-items'); if (box.children.length >= 40) return toast('A checklist can have at most 40 items.', 'bad'); box.insertAdjacentHTML('beforeend', itemRow({}, itemSeq++)); $('input', box.lastElementChild).focus(); };
Acts['checks.dropItem'] = (d, e, el) => { const box = $('#check-items'); if (box.children.length > 1) el.closest('[data-row]').remove(); };
function openListForm(l) {
  openModal({ title: l ? `Change: ${l.title}` : 'New checklist', wide: true, submit: l ? 'Save' : 'Make checklist',
    body: listForm(l) + (l ? lockNote('Changes are saved with your name. Lists already filled in keep their old items.') : ''),
    onSubmit: async f => {
      const items = itemsFrom(f);
      if (!items.length) { toast('Write at least one item to check.', 'bad'); return false; }
      return (await act('save_checklist', { p_title: f.title, p_about: f.about, p_items: items, p_section: f.sec || null, p_id: l?.id || null }, l ? 'Saved.' : 'Checklist made.')).ok || false;
    } });
}
Acts['checks.new'] = () => openListForm(null);
Acts['checks.edit'] = d => openListForm(S.checklists.find(x => x.id === d.id));
Acts['checks.archive'] = d => askReason({ title: 'Put this checklist away?', text: 'Nobody can fill it in any more. What was filled in before stays.', confirm: 'Put away',
  onDone: async (_, note) => (await act('archive_checklist', { p_id: d.id, p_reason: note }, 'Put away.')).ok || false });

/* ---------------------------------------------------------------- filling one in */
const answerInput = it => {
  const req = it.required ? 'required' : '';
  if (it.kind === 'yes') return `<fieldset class="yesno" data-item="${it.id}"><legend>${esc(it.label)}${it.required ? '' : ' <small class="muted">(optional)</small>'}</legend>
    <label><input type="radio" name="a_${it.id}" value="yes" ${req}><span>${ico('check', 16)} Yes</span></label><label class="no"><input type="radio" name="a_${it.id}" value="no" ${req}><span>${ico('x', 16)} No</span></label></fieldset>`;
  return field(`${esc(it.label)}${it.required ? '' : ' <small class="muted">(optional)</small>'}`, it.kind === 'number' ? inp(`a_${it.id}`, { type: 'number', required: it.required, step: 'any' }) : inp(`a_${it.id}`, { required: it.required }));
};
Acts['checks.fill'] = d => {
  const l = S.checklists.find(x => x.id === d.id);
  openModal({ title: l.title, wide: true, submit: 'Save',
    body: `${l.about ? `<p class="muted">${esc(l.about)}</p>` : ''}${field('Date', inp('date', { type: 'date', value: today(), max: today(), required: true }))}${l.items.map(answerInput).join('')}${field('Note (optional)', area('note', '', { rows: 2 }))}`,
    onSubmit: async f => {
      const answers = {};
      l.items.forEach(it => {
        const v = f[`a_${it.id}`];
        if (v === undefined || v === '') return;
        answers[it.id] = it.kind === 'yes' ? v === 'yes' : it.kind === 'number' ? Number(v) : v;
      });
      const bad = l.items.filter(it => it.kind === 'yes' && answers[it.id] === false).length;
      return (await record('fill_checklist', { p_id: l.id, p_date: f.date, p_answers: answers, p_note: f.note }, {
        label: `Checklist: ${l.title}`, ok: bad ? `Saved. ${bad} ${plural(bad, 'problem')} sent to the owner side.` : 'Saved. All fine.' })).ok || false;
    } });
};
Acts['checks.run'] = d => {
  const r = S.checkRuns.find(x => x.id === d.id); if (!r) return;
  const l = S.checklists.find(x => x.id === r.list) || S.oldLists[r.list];
  const show = (it, v) => (v === undefined ? '<span class="muted">—</span>' : it.kind === 'yes' ? (v ? `<b class="pos">${ico('check', 14)} Yes</b>` : `<b class="bad-t">${ico('x', 14)} No</b>`) : esc(String(v)));
  openDrawer(l?.title || 'Checklist', `<p>${r.problems ? badge(`${r.problems} ${plural(r.problems, 'problem')}`, 'bad') : badge('All fine', 'ok')} <span class="muted small">${esc(fmtLong(r.date))} · ${esc(nameOf(r.by))}</span></p>
    <ul class="answers">${r.items.map(it => `<li class="${it.kind === 'yes' && r.answers[it.id] === false ? 'no' : ''}"><span>${esc(it.label)}</span>${show(it, r.answers[it.id])}</li>`).join('')}</ul>
    ${r.note ? `<p class="quote">${esc(r.note)}</p>` : ''}
    ${can('void_records') ? `<div class="drawer-actions">${btn('Cancel this record', 'checks.void', { id: r.id }, 'ghost danger-t')}</div>` : ''}`);
};
Acts['checks.void'] = d => askReason({ title: 'Cancel this filled-in checklist?', text: 'It stays in the history with your reason.', confirm: 'Cancel it',
  onDone: async (_, note) => (await act('void_checklist_run', { p_id: d.id, p_reason: note }, 'Cancelled.')).ok || false });
