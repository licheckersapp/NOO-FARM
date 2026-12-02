'use strict';
/* Audit trail: who did what, and when. Read-only. Nobody, including the owner, can erase a line. */

Views.audit = () => {
  if (!can('see_audit')) return lockNote('You do not have permission to see the audit trail.');
  const f = ui.audit, q = f.q.trim().toLowerCase();
  const rows = S.audit.filter(a => (f.who === 'all' || a.by === f.who) && (!q || `${a.summary} ${a.entity} ${a.action} ${nameOf(a.by)}`.toLowerCase().includes(q)));
  const tone = a => ({ created: 'ok', edited: 'info', approved: 'ok', confirmed: 'ok', voided: 'bad', removed: 'bad', 'sent back': 'warn', disputed: 'bad', changed: 'acc' }[a] || 'mute');
  return `${pageHead('Audit trail', 'Every change on the farm, with the person and the time. Lines cannot be edited or deleted.', dlButton('audit'))}
  <div class="filters"><label class="inline">Person ${sel('who', [['all', 'Everyone'], ...S.users.map(u => [u.id, u.name])], f.who, { change: 'audit.who' })}</label><label class="inline grow">Search ${`<input type="search" id="audit-q" value="${esc(f.q)}" placeholder="Type a word, for example: Medicine" aria-label="Search the audit trail">`}</label></div>
  ${rows.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead><tbody>${rows.slice(0, ui.audit.limit || 50).map(a => `<tr><td class="nowrap">${esc(fmtStamp(a.ts))}</td><td>${person(a.by)}${userById(a.by)?.role === 'developer' ? ` ${badge('Admin', 'acc')}` : ''}</td><td>${badge(esc(a.action), tone(a.action))} <span class="muted small">${esc(a.entity)}</span></td><td>${esc(a.summary)}</td></tr>`).join('')}</tbody></table></div>${rows.length > (ui.audit.limit || 50) ? `<div class="bar-actions center">${btn(`Show 50 more (${rows.length - (ui.audit.limit || 50)} older)`, 'audit.more', {}, 'ghost')}</div>` : ''}${rows.length > 200 ? `<p class="muted small">Showing the latest 200 of ${rows.length}.</p>` : ''}` : empty('No lines match', '')}`;
};
Changes['audit.who'] = v => { ui.audit.who = v; ui.audit.limit = 50; render(); };
Acts['audit.more'] = () => { const y = window.scrollY; ui.audit.limit = (ui.audit.limit || 50) + 50; render(); window.scrollTo(0, y); };
document.addEventListener('input', e => { if (e.target.id === 'audit-q') { ui.audit.q = e.target.value; const pos = e.target.selectionStart; render(); const el = $('#audit-q'); if (el) { el.focus(); el.setSelectionRange(pos, pos); } } });
