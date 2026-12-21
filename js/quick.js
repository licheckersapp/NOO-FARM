'use strict';
/* Quick entry: fewer taps for the things people enter every day.
   - The + button (bottom right, on every page) opens the common entries this person is allowed to make.
   - Forms start with sensible choices: the next day without a milk record, the last category used, last report's feeding.
   - "Use again" copies a recent money record into the form, so a regular purchase is one tap and a check.
   - Several days of milk can be entered on one sheet, to catch up after days away. */

/* What this person chose last time, kept on this device only (it is a convenience, not a record). */
const Last = {
  key: k => `noo-last-${S.meId}-${k}`,
  get(k) { try { return JSON.parse(localStorage.getItem(this.key(k)) || 'null'); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(this.key(k), JSON.stringify(v)); } catch { /* private browsing: no memory, nothing breaks */ } },
};

/* ---------- the + button ---------- */
const QUICK = [
  { k: 'animal', label: 'Find an animal', hint: 'Scan its ear tag', icon: 'scan', can: () => S.animals.length > 0 || can('add_records'), run: () => Acts['animal.scan']() },
  { k: 'milk', label: 'Milk', hint: 'Morning and evening litres', icon: 'drop', can: () => can('add_records'), run: () => Acts['milk.add']() },
  { k: 'report', label: 'Daily report', hint: 'Births, checks, feeding', icon: 'paw', can: () => can('add_records'), run: () => pickSection('liv.report') },
  { k: 'event', label: 'Birth, death or sale', hint: 'Keeps the count right', icon: 'leaf', can: () => can('add_records'), run: () => pickSection('liv.event') },
  { k: 'sick', label: 'Sick animal', hint: 'With a photo of the problem', icon: 'alert', can: () => can('add_records'), run: () => pickSection('liv.sick.add') },
  { k: 'money', label: 'Money in or out', hint: 'With the receipt photo', icon: 'coins', can: () => can('add_finance'), run: () => Acts['fin.add']() },
  { k: 'proof', label: 'Finish my job', hint: 'Send photo proof', icon: 'camera', can: () => S.tasks.some(t => t.assignee === S.meId && t.status === 'todo'), run: () => go('tasks', { taskScope: 'mine' }) },
  { k: 'job', label: 'Give a job', hint: 'To someone on the farm', icon: 'check', can: () => can('assign_tasks'), run: () => Acts['task.add']() },
  { k: 'photo', label: 'Photo or document', hint: 'Several at once', icon: 'image', can: () => can('add_records'), run: () => Acts['doc.add']() },
];
const quickItems = () => QUICK.filter(q => q.can());
const quickFab = () => (quickItems().length ? `<button class="fab" data-act="quick.open" aria-label="Add something">${ico('plus', 26)}</button>` : '');

Acts['quick.open'] = () => openDrawer('Add something', `<div class="quick-grid">${quickItems().map(q => `<button class="quick-item" data-act="quick.go" data-k="${q.k}">
  <span class="q-ico">${ico(q.icon, 22)}</span><b>${esc(q.label)}</b><small class="muted">${esc(q.hint)}</small></button>`).join('')}</div>`);
Acts['quick.go'] = d => { const q = QUICK.find(x => x.k === d.k); closeOverlay(); q?.run(); };

/* Entries that belong to a section ask which one first, unless the farm has only one. Sections without today's report are marked. */
function pickSection(act) {
  if (S.sections.length === 1) { ui.section = S.sections[0].id; Acts[act](); return; }
  const doneToday = id => S.reports.some(r => r.sec === id && r.date === today());
  openDrawer('Which section?', `<div class="quick-grid">${S.sections.map(s => `<button class="quick-item" data-act="quick.section" data-k="${s.id}" data-then="${act}">
    <b>${esc(s.name)}</b><small class="muted">${sectionTotal(s)} animals${act === 'liv.report' ? (doneToday(s.id) ? ' · report done today' : ' · no report today') : ''}</small></button>`).join('')}</div>`);
}
Acts['quick.section'] = (d, e, el) => { ui.section = d.k; Last.set('section', d.k); closeOverlay(); Acts[el.dataset.then](); };

/* ---------- smart starting values ---------- */
/* Milk: the latest day in the last week that has no record yet (today first), and the number of cows from last time. */
function nextMilkDay() {
  const have = new Set(S.milk.map(m => m.date));
  for (let i = 0; i < 7; i++) { const d = addDays(today(), -i); if (!have.has(d)) return d; }
  return today();
}
const lastMilkCows = () => [...S.milk].sort((a, b) => b.date.localeCompare(a.date))[0]?.cows ?? '';

/* Money: recent records this person added, one per kind of purchase, to copy with one tap. */
function recentMoney() {
  const seen = new Set();
  return [...S.ledger].filter(e => e.by === S.meId && e.status !== 'voided' && !e.evId && !e.payId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter(e => { const k = `${e.type}|${e.cat}|${e.desc.toLowerCase()}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 4);
}
const reuseChips = () => { const list = recentMoney(); return list.length ? `<div class="reuse"><span class="muted small">Use again:</span>${list.map(e => `<button type="button" class="chip" data-act="fin.reuse" data-id="${e.id}">${esc(e.desc || e.cat)} · ${ugx(e.amount)}</button>`).join('')}</div>` : ''; };
/* Copy a recent record into the open form. The date stays today and the transaction ID stays empty: those are new each time. */
Acts['fin.reuse'] = d => {
  const e = S.ledger.find(x => x.id === d.id), f = $('#modal-form'); if (!e || !f) return;
  const radio = f.querySelector(`[name=type][value="${e.type}"]`); if (radio) { radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true })); }
  const cat = f.querySelector(`[name="cat_${e.type}"]`); if (cat) { cat.value = e.cat; cat.dispatchEvent(new Event('change', { bubbles: true })); }
  f.amount.value = e.amount; f.desc.value = e.desc; f.txId.value = ''; f.txId.focus();
  toast('Copied. Check the amount, then add the new transaction ID.');
};

/* ---------- several days of milk at once ---------- */
Acts['milk.week'] = () => {
  const have = new Map(S.milk.map(m => [m.date, m]));
  const days = Array.from({ length: 7 }, (_, i) => addDays(today(), -i));
  const cows = lastMilkCows();
  openModal({
    title: 'Milk for the last 7 days', submit: 'Save the days filled in', wide: true,
    body: `<p class="muted small">Fill in the days that are missing. Days already recorded are shown for reference; change them from the milk list.</p>
    <div class="milk-week"><div class="mw-row mw-head"><span>Day</span><span>Morning (L)</span><span>Evening (L)</span><span>Cows</span></div>
    ${days.map(d => { const m = have.get(d); return m
      ? `<div class="mw-row done"><span>${esc(fmtDay(d))}</span><span>${m.am}</span><span>${m.pm}</span><span>${m.cows ?? ''} ${ico('check', 14)}</span></div>`
      : `<div class="mw-row"><span>${esc(fmtDay(d))}${d === today() ? ' <small class="muted">today</small>' : ''}</span>${inp(`am_${d}`, { type: 'number', min: 0, step: '0.1', inputmode: 'decimal', ph: 'L' })}${inp(`pm_${d}`, { type: 'number', min: 0, step: '0.1', inputmode: 'decimal', ph: 'L' })}${inp(`cows_${d}`, { type: 'number', min: 0, inputmode: 'numeric', value: cows })}</div>`; }).join('')}</div>`,
    onSubmit: async f => {
      const filled = days.filter(d => !have.has(d) && (f[`am_${d}`] !== '' || f[`pm_${d}`] !== ''));
      if (!filled.length) { toast('Fill in the litres for at least one day.', 'bad'); return false; }
      let queued = 0;
      for (const d of filled) {
        const r = await record('save_milk', { p_id: null, p_date: d, p_am: num(f[`am_${d}`]), p_pm: num(f[`pm_${d}`]), p_cows: Math.floor(num(f[`cows_${d}`])) || null, p_note: '' },
          { label: `Milk for ${fmtDay(d)}: ${num(f[`am_${d}`]) + num(f[`pm_${d}`])} litres`, quiet: true });
        if (!r.ok) { await reload(); return false; }
        if (r.queued) queued++;
      }
      await reload();
      toast(queued ? `No signal. ${queued} ${plural(queued, 'day is', 'days are')} kept on this phone and will be sent when you are back online.` : `${filled.length} ${plural(filled.length, 'day')} of milk saved.`, 'ok');
      return true;
    },
  });
};
