'use strict';
/* Health calendar: deworming, spraying, vaccines and medicine courses.
   It shows real dates and days ("Sat 5 Dec · in 7 days"), not countdown timers. */

Views.health = () => {
  const [y, m] = ui.calMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1), lead = (first.getDay() + 6) % 7, days = new Date(y, m, 0).getDate();
  const title = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div class="cal-cell blank"></div>');
  for (let day = 1; day <= days; day++) {
    const key = `${y}-${pad(m)}-${pad(day)}`;
    const due = S.schedules.filter(s => s.next === key), done = S.schedules.filter(s => s.last === key);
    cells.push(`<div class="cal-cell ${key === today() ? 'today' : ''}" title="${esc([...due.map(s => 'Due: ' + s.name), ...done.map(s => 'Done: ' + s.name)].join('\n'))}"><span class="d">${day}</span><span class="dots">${due.map(s => `<i class="${dueState(s)}"></i>`).join('')}${done.map(() => '<i class="done"></i>').join('')}</span></div>`);
  }

  const sorted = S.schedules.slice().sort((a, b) => a.next.localeCompare(b.next));
  const groups = [['Overdue', s => dueState(s) === 'overdue'], ['Next 3 days', s => dueState(s) === 'soon'], ['Later', s => dueState(s) === 'later']];
  const list = groups.map(([label, f]) => { const items = sorted.filter(f); return items.length ? `<h4 class="sub">${label}</h4><ul class="sched">${items.map(s => schedRow(s)).join('')}</ul>` : ''; }).join('');

  return `${pageHead('Health calendar', 'Reminders go to the people ticked on each job. Workers without smartphones get an SMS.', (can('add_records') ? btn(`${ico('plus', 16)} New health job`, 'health.add', {}, 'primary') : '') + dlButton('health'))}
  <div class="split"><section class="card"><div class="cal-head"><button class="icon-btn" data-act="cal.move" data-k="-1" aria-label="Previous month">${ico('chev', 18).replace('<svg', '<svg style="transform:scaleX(-1)"')}</button><h3>${esc(title)}</h3><button class="icon-btn" data-act="cal.move" data-k="1" aria-label="Next month">${ico('chev', 18)}</button></div>
  <div class="cal"><div class="cal-dow">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => `<span>${x}</span>`).join('')}</div><div class="cal-grid">${cells.join('')}</div></div>
  <p class="legend"><i class="overdue"></i> Overdue <i class="soon"></i> Soon <i class="later"></i> Later <i class="done"></i> Done</p></section>
  <section>${list}</section></div>`;
};

function schedRow(s) {
  const sec = sectionById(s.sec), n = diffDays(s.next);
  return `<li class="sched-row ${dueState(s)}"><div class="grow"><b>${esc(s.name)}</b> ${editedBadge(s)}<br><span class="muted small">${esc(sec?.name || '')} · ${esc(SCHEDULE_TYPES[s.type])} · ${esc(s.product)} · every ${s.every} days</span><br><span class="when">${esc(fmtDay(s.next))} at ${esc(s.time)} · ${n === 0 ? 'today' : n > 0 ? `in ${n} ${plural(n, 'day')}` : `${-n} ${plural(-n, 'day')} late`}</span><br><span class="muted small">Last done ${s.last ? esc(fmtDay(s.last)) : 'not yet'} · reminds ${s.notify.map(id => esc(firstName(id))).join(', ') || 'nobody'}</span></div>${dueBadge(s)}<div class="row-actions">${can('add_records') ? btn('Mark done', 'health.done', { id: s.id }, 'sm primary') : ''}${can('edit_records') ? `<button class="icon-btn sm" data-act="health.edit" data-id="${s.id}" aria-label="Edit">${ico('edit', 16)}</button>` : ''}</div></li>`;
}

Acts['cal.move'] = d => { const [y, m] = ui.calMonth.split('-').map(Number); const nd = new Date(y, m - 1 + (+d.k), 1); ui.calMonth = `${nd.getFullYear()}-${pad(nd.getMonth() + 1)}`; render(); };

function schedForm(s) {
  return `${field('Job name', inp('name', { value: s?.name || '', required: true, ph: 'Deworm all cattle' }))}
  ${row2(field('Section', sel('sec', S.sections.map(x => [x.id, x.name]), s?.sec || ui.section)), field('Type', sel('type', Object.entries(SCHEDULE_TYPES), s?.type || 'deworm')))}
  ${row2(field('Medicine or product', inp('product', { value: s?.product || '', required: true })), field('Repeat every (days)', inp('every', { type: 'number', min: 1, value: s?.every || 60, required: true }), '7 = weekly, 60 = every two months, 365 = yearly.'))}
  ${row2(field(s ? 'Next date' : 'First date', inp('next', { type: 'date', value: s?.next || addDays(today(), 7), required: true })), field('Time', inp('time', { type: 'time', value: s?.time || '07:00', required: true })))}
  <fieldset class="checks"><legend>Who gets the reminder</legend>${activeUsers().map(u => check('n_' + u.id, esc(u.name), s ? s.notify.includes(u.id) : isTop(u.role) || u.role === 'manager')).join('')}</fieldset>`;
}
const pickNotify = d => activeUsers().filter(u => d['n_' + u.id]).map(u => u.id);

const schedArgs = (d, id = null) => ({ p_id: id, p_section: d.sec, p_kind: d.type, p_name: d.name, p_product: d.product, p_every_days: Math.max(1, Math.floor(num(d.every))),
  p_next_due: d.next, p_due_time: d.time || null, p_notify: pickNotify(d) });

Acts['health.add'] = () => openModal({
  title: 'New health job', body: schedForm(), wide: true,
  onSubmit: async d => (await act('save_health_schedule', schedArgs(d), 'Added to the calendar.')).ok || false,
});
Acts['health.edit'] = d => {
  const s = S.schedules.find(x => x.id === d.id);
  openModal({
    title: 'Edit health job', body: schedForm(s) + lockNote('Changes are saved with your name.'), wide: true,
    onSubmit: async f => (await act('save_health_schedule', schedArgs(f, s.id), 'Saved. The change is recorded.')).ok || false,
  });
};
/* The next date counts from the day the job was really done, so a late treatment does not shorten the next gap. */
Acts['health.done'] = d => {
  const s = S.schedules.find(x => x.id === d.id);
  openModal({
    title: `Mark done: ${s.name}`, submit: 'Mark done',
    body: `${field('Date it was done', inp('on', { type: 'date', value: today(), max: today(), required: true }), `The next date will be ${s.every} days after this.`)}${field('Note (optional)', area('note', '', { rows: 2, ph: 'Dose, batch number, anything unusual.' }))}`,
    onSubmit: async f => (await record('mark_health_done', { p_id: s.id, p_done_on: f.on, p_note: f.note }, { label: `${s.name} done on ${fmtDay(f.on)}`, ok: 'Marked done. Next date set.' })).ok || false,
  });
};
