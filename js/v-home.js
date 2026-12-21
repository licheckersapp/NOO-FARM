'use strict';
/* Home: a bento grid of live tiles. Each tile only shows what the signed-in person may see. */

Views.home = () => {
  const u = me(), T = today(), hr = new Date().getHours();
  const hello = `Good ${hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'}, ${u.name.split(' ')[0]}`;
  const att = attention();
  const total = totalAnimals();
  const milk14 = lastDays(14).map(d => milkLitres(milkOn(d)));
  const milkToday = milkLitres(milkOn(T)) || milk14.at(-2) || 0;
  const month = totalsFor(approvedLedger().filter(e => inPeriod(e.date, 'month')));
  const waiting = S.ledger.filter(e => e.status === 'pending').length;

  const hero = `<section class="tile hero s8"><div class="giant" aria-hidden="true">OON</div>
    <div class="hero-in"><p class="eyebrow">${esc(fmtDay(T))}</p><h1>${esc(hello)}</h1>
    <p class="hero-sum"><b class="num" data-count="${total}">${total}</b> animals across ${S.sections.length} sections${att.length ? ` · <b>${att.length}</b> ${plural(att.length, 'thing needs', 'things need')} attention` : ' · everything is in order'}</p>
    <div class="hero-actions">${can('add_records') ? btn(`${ico('plus', 16)} Daily report`, 'liv.report', {}, 'primary') : ''}${btn(`${ico('search', 16)} Search everything`, 'search.open', {}, 'glass-btn')}</div></div></section>`;

  const attTile = `<section class="tile s4"><h3>Needs attention</h3>${att.length ? `<ul class="att">${att.slice(0, 7).map((a, i) => `<li><button class="att-row ${a.tone}" data-act="home.att" data-i="${i}"><span class="dot"></span><span>${esc(a.text)}</span>${ico('chev', 16)}</button></li>`).join('')}</ul>` : empty('All clear', 'Nothing is waiting for you.')}</section>`;

  const animals = `<section class="tile s4"><div class="tile-head"><h3>Animals</h3><button class="link" data-act="nav" data-view="livestock">Open ${ico('chev', 14)}</button></div><ul class="meters">${S.sections.map(s => { const n = sectionTotal(s); return `<li><button data-act="home.sec" data-id="${s.id}"><span class="mi">${s.icon}</span><span class="grow">${esc(s.name)}</span>${s.cats.some(c => c.counted) ? `<b class="num" data-count="${n}">${n}</b>` : '<b class="num muted">Not counted</b>'}</button><div class="meter"><i style="width:${Math.max(3, (n / Math.max(1, ...S.sections.map(sectionTotal))) * 100)}%"></i></div></li>`; }).join('')}</ul></section>`;

  const milkTile = `<section class="tile s4"><div class="tile-head"><h3>Milk</h3><button class="link" data-act="nav" data-view="production">Open ${ico('chev', 14)}</button></div><p class="big"><b class="num" data-count="${milkToday}">${milkToday}</b> <small>litres ${milkOn(T) ? 'today' : 'yesterday'}</small></p><div class="spark-wrap">${spark(milk14, { w: 260, h: 54 })}</div><p class="muted small">Last 14 days · average ${avgMilk(7).toFixed(1)} L a day</p></section>`;

  const money = can('see_finance') ? `<section class="tile s4"><div class="tile-head"><h3>Money this month</h3><button class="link" data-act="nav" data-view="money">Open ${ico('chev', 14)}</button></div>
    <div class="trio"><div><small>In</small><b class="num pos" data-count="${month.inn}" data-pre="UGX ">${ugx(month.inn)}</b></div><div><small>Out</small><b class="num" data-count="${month.out}" data-pre="UGX ">${ugx(month.out)}</b></div><div><small>Balance</small><b class="num ${month.bal < 0 ? 'neg' : 'pos'}" data-count="${month.bal}" data-pre="UGX ">${ugx(month.bal)}</b></div></div>
    ${waiting ? `<p class="muted small">+ ${waiting} ${plural(waiting, 'record')} not counted until checked</p>` : '<p class="muted small">Only checked records are counted.</p>'}</section>` : '';

  const myTasks = S.tasks.filter(t => t.status !== 'done' && (isTop(u.role) || u.role === 'manager' ? true : t.assignee === u.id)).slice(0, 5);
  const tasksTile = `<section class="tile s4"><div class="tile-head"><h3>${u.role === 'worker' ? 'My jobs' : 'Jobs today'}</h3><button class="link" data-act="nav" data-view="tasks">Open ${ico('chev', 14)}</button></div>${myTasks.length ? `<ul class="mini">${myTasks.map(t => `<li><button data-act="task.open" data-id="${t.id}"><span class="grow">${esc(t.title)}</span>${taskBadge(t)}</button><small class="muted">${person(t.assignee)} · due ${esc(fmtDay(t.due))}</small></li>`).join('')}</ul>` : empty('No open jobs', '')}</section>`;

  const due = S.schedules.slice().sort((a, b) => a.next.localeCompare(b.next)).slice(0, 4);
  const healthTile = `<section class="tile s4"><div class="tile-head"><h3>Health dates</h3><button class="link" data-act="nav" data-view="health">Calendar ${ico('chev', 14)}</button></div><ul class="mini">${due.map(s => `<li><button data-act="nav" data-view="health"><span class="grow">${esc(s.name)}<small class="muted"> · ${esc(sectionById(s.sec).name)}</small></span>${dueBadge(s)}</button><small class="muted">${esc(fmtDay(s.next))} at ${esc(s.time)}</small></li>`).join('')}</ul></section>`;

  const proofTask = S.tasks.filter(t => t.proof.some(p => p.kind === 'before') && t.proof.some(p => p.kind === 'after')).sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''))[0];
  const latest = S.docs.filter(d => d.kind === 'image' && (!d.priv || can('see_credentials'))).sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 3);
  const proofTile = proofTask ? `<section class="tile s8"><div class="tile-head"><h3>Latest proof of work</h3><button class="link" data-act="task.open" data-id="${proofTask.id}">Open ${ico('chev', 14)}</button></div><div class="proof-row">${beforeAfter(proofTask.proof.find(p => p.kind === 'before').data, proofTask.proof.find(p => p.kind === 'after').data, proofTask.title)}<div><h4>${esc(proofTask.title)}</h4><p class="muted small">${proofTask.proof.some(p => p.onBehalf) ? `Photos by ${esc(firstName(proofTask.submittedBy))} for ${esc(firstName(proofTask.assignee))}` : `Photos by ${esc(firstName(proofTask.submittedBy))}`} · ${esc(fmtStamp(proofTask.submittedAt))}</p><p>${taskBadge(proofTask)}</p><p class="muted small">Drag the line to compare. This is how you can watch the farm from far away.</p></div></div></section>` : '';
  const photosTile = `<section class="tile s4"><div class="tile-head"><h3>Latest photos</h3><button class="link" data-act="nav" data-view="library">All ${ico('chev', 14)}</button></div><div class="thumbs">${latest.map(d => `<button data-act="doc.open" data-id="${d.id}">${photo(d.data, d.title)}</button>`).join('')}</div></section>`;

  return `<div class="bento">${hero}${attTile}${chartsTile()}${animals}${milkTile}${money}${tasksTile}${healthTile}${proofTile}${photosTile}</div>`;
};

/* Small status badges reused on several screens. */
function taskBadge(t) {
  if (t.status === 'done') return badge('Done', 'ok');
  if (t.status === 'review') return badge('Waiting for check', 'warn');
  if (t.backNote) return badge('Sent back', 'bad');
  const n = diffDays(t.due);
  return n < 0 ? badge('Overdue', 'bad') : n === 0 ? badge('Due today', 'info') : badge(`Due ${rel(n)}`, 'mute');
}
function dueBadge(s) {
  const n = diffDays(s.next);
  return n < 0 ? badge(`Overdue ${-n}d`, 'bad') : n <= 3 ? badge(n === 0 ? 'Today' : rel(n), 'warn') : badge(rel(n), 'mute');
}

Acts['home.att'] = d => { const a = attention()[+d.i]; if (a) go(a.view, a.patch); };
Acts['home.sec'] = d => { ui.section = d.id; go('livestock'); };
