'use strict';
/* Downloads: any list of records as Excel, PDF (through the phone's "Save as PDF") or CSV, for a period of time,
   and a full backup of everything this person may see in one Excel file.
   Each list is described once here (its columns and what counts as its date), so every format shows the same thing.
   Only records the person may already see are included: the farm's database decides that, not this file. */

const T = { text: 'text', num: 'num', money: 'money', date: 'date' };
const col = (h, type, w, v) => ({ h, type, w, v });
const yesNo = b => (b ? 'Yes' : 'No');
const catName = id => findCat(id)?.cat.name || '';
const secName = id => sectionById(id)?.name || '';

const REPORTS = [
  {
    k: 'money', title: 'Money records', can: () => can('see_finance'), date: e => e.date,
    rows: () => S.ledger,
    cols: [col('Date', T.date, 12, e => e.date), col('In or out', T.text, 10, e => (e.type === 'in' ? 'In' : 'Out')), col('Category', T.text, 18, e => e.cat),
      col('What for', T.text, 34, e => e.desc), col('Amount (UGX)', T.money, 14, e => (e.type === 'in' ? e.amount : -e.amount)),
      col('Transaction ID', T.text, 16, e => e.txId), col('Status', T.text, 16, e => STATUS[e.status][0]), col('Added by', T.text, 18, e => nameOf(e.by)),
      col('Checked by', T.text, 18, e => (e.reviewedBy ? nameOf(e.reviewedBy) : '')), col('Comment', T.text, 30, e => e.reviewNote || e.voidReason || ''),
      col('Receipt photos', T.num, 10, e => e.receipts.length)],
    totals: rows => { const ok = rows.filter(e => e.status === 'approved'); return ['', '', '', 'Balance of checked records', sum(ok, e => (e.type === 'in' ? e.amount : -e.amount))]; },
  },
  {
    k: 'milk', title: 'Milk', can: () => true, date: m => m.date,
    rows: () => S.milk,
    cols: [col('Date', T.date, 12, m => m.date), col('Morning (litres)', T.num, 12, m => m.am), col('Evening (litres)', T.num, 12, m => m.pm),
      col('Total (litres)', T.num, 12, m => m.am + m.pm), col('Cows milked', T.num, 10, m => m.cows ?? ''), col('Note', T.text, 30, m => m.note), col('Entered by', T.text, 18, m => nameOf(m.by))],
    totals: rows => ['Total', sum(rows, m => m.am), sum(rows, m => m.pm), sum(rows, m => m.am + m.pm)],
  },
  {
    k: 'livestock', title: 'Births, sales, deaths and moves', can: () => true, date: e => e.date,
    rows: () => S.events,
    cols: [col('Date', T.date, 12, e => e.date), col('Section', T.text, 12, e => findCat(e.cat)?.sec.name || ''), col('Group', T.text, 16, e => catName(e.cat)),
      col('What happened', T.text, 14, e => EVENT_TYPES[e.type].label), col('Number', T.num, 8, e => e.qty), col('Price (UGX)', T.money, 14, e => e.price ?? ''),
      col('Buyer', T.text, 18, e => e.buyer), col('Note', T.text, 28, e => e.note), col('Entered by', T.text, 18, e => nameOf(e.by)),
      col('Status', T.text, 12, e => (e.status === 'voided' ? `Cancelled: ${e.voidReason || ''}` : 'OK'))],
  },
  {
    k: 'sick', title: 'Sick animals', can: () => true, date: s => s.since,
    rows: () => S.sick,
    cols: [col('Since', T.date, 12, s => s.since), col('Section', T.text, 12, s => secName(s.sec)), col('Group', T.text, 16, s => catName(s.cat)),
      col('Animal', T.text, 16, s => s.animal), col('Number', T.num, 8, s => s.qty), col('Problem', T.text, 22, s => s.problem), col('Signs', T.text, 26, s => s.signs),
      col('Treatment', T.text, 26, s => s.treatment), col('Status', T.text, 14, s => SICK_STATUS[s.status][0]), col('Photos', T.num, 8, s => s.photos.length), col('Entered by', T.text, 18, s => nameOf(s.by))],
  },
  {
    k: 'reports', title: 'Daily reports', can: () => true, date: r => r.date,
    rows: () => S.reports,
    cols: [col('Date', T.date, 12, r => r.date), col('Section', T.text, 12, r => secName(r.sec)), col('Animals that day', T.num, 10, r => r.snapshot.total ?? ''),
      col('Births (male)', T.num, 8, r => r.birthsM), col('Births (female)', T.num, 8, r => r.birthsF), col('Treatments', T.text, 26, r => r.treatments),
      col('Pasture', T.text, 16, r => r.pasture), col('Water', T.text, 8, r => yesNo(r.water)), col('Comments', T.text, 32, r => r.comments), col('By', T.text, 18, r => nameOf(r.by))],
  },
  {
    k: 'tasks', title: 'Jobs', can: () => true, date: t => t.due,
    rows: () => S.tasks,
    cols: [col('Due', T.date, 12, t => t.due), col('Job', T.text, 30, t => t.title), col('Given to', T.text, 18, t => nameOf(t.assignee)),
      col('Status', T.text, 18, t => TASK_COLUMNS.find(c => c[0] === t.status)?.[1] || t.status), col('Important', T.text, 9, t => yesNo(t.priority === 'high')),
      col('Repeats', T.text, 12, t => REPEAT_LABEL[t.repeat]), col('Photo proof', T.num, 8, t => t.proof.length), col('Confirmed by', T.text, 18, t => (t.verifiedBy ? nameOf(t.verifiedBy) : '')),
      col('Confirmed on', T.date, 12, t => t.verifiedAt || ''), col('Given by', T.text, 18, t => nameOf(t.by))],
  },
  {
    k: 'payments', title: 'Worker payments', can: () => can('see_payroll') || S.payments.length > 0, date: p => p.paidOn,
    rows: () => S.payments,
    cols: [col('Paid on', T.date, 12, p => p.paidOn), col('Worker', T.text, 18, p => nameOf(p.worker)), col('Amount (UGX)', T.money, 14, p => p.amount),
      col('For', T.text, 16, p => p.period), col('How', T.text, 12, p => p.method), col('Transaction ID', T.text, 16, p => p.txId),
      col('Status', T.text, 22, p => PAY_STATUS[p.status][0]), col('Confirmed', T.text, 20, p => (p.confirmMode === 'proxy' ? `By ${nameOf(p.confirmedBy)} with photo` : p.confirmedAt ? 'By the worker' : '')),
      col('Paid by', T.text, 18, p => nameOf(p.by))],
    totals: rows => ['', 'Total paid', sum(rows.filter(p => p.status !== 'voided'), p => p.amount)],
  },
  {
    k: 'equipment', title: 'Equipment and stock', can: () => true, date: null,
    rows: () => S.inventory,
    cols: [col('Item', T.text, 22, i => i.name), col('Group', T.text, 14, i => i.cat), col('Unit', T.text, 8, i => i.unit), col('Should have', T.num, 10, i => i.expected),
      col('Counted', T.num, 10, i => i.counted), col('Given out now', T.num, 10, i => sum(i.issued, x => x.qty)), col('Kept at', T.text, 16, i => i.location),
      col('Condition', T.text, 12, i => i.condition), col('Expires', T.date, 12, i => i.expiry), col('Last counted', T.date, 12, i => i.checkedAt || '')],
  },
  {
    k: 'health', title: 'Health schedule', can: () => true, date: null,
    rows: () => S.schedules,
    cols: [col('What', T.text, 24, s => s.name), col('Section', T.text, 12, s => secName(s.sec)), col('Kind', T.text, 14, s => s.type), col('Product', T.text, 18, s => s.product),
      col('Every (days)', T.num, 10, s => s.every), col('Last done', T.date, 12, s => s.last || ''), col('Next due', T.date, 12, s => s.next)],
  },
  {
    k: 'people', title: 'People', can: () => can('manage_people') || can('see_payroll'), date: null,
    rows: () => S.users.filter(u => u.role !== 'developer'),
    cols: [col('Name', T.text, 20, u => u.name), col('Role', T.text, 12, u => ROLES[u.role].label), col('Job', T.text, 16, u => u.job), col('Phone', T.text, 16, u => u.phone),
      col('Email', T.text, 26, u => u.email), col('Smartphone', T.text, 10, u => yesNo(u.smartphone)), col('Monthly pay (UGX)', T.money, 14, u => (can('see_payroll') ? u.wage : '')),
      col('On the farm', T.text, 12, u => (u.status === 'active' ? 'Yes' : 'Removed'))],
  },
  {
    k: 'audit', title: 'Audit trail', can: () => can('see_audit'), date: a => isoDay(a.ts),
    rows: () => S.audit,
    cols: [col('When', T.text, 18, a => fmtStamp(a.ts)), col('Who', T.text, 18, a => (a.by ? nameOf(a.by) : 'The system')), col('Did', T.text, 12, a => a.action),
      col('Record', T.text, 12, a => a.entity), col('What', T.text, 60, a => a.summary)],
  },
];
const reportByKey = k => REPORTS.find(r => r.k === k);

/* ---------- periods ---------- */
const DL_PERIODS = [['month', 'This month'], ['last', 'Last month'], ['year', 'This year'], ['all', 'Everything'], ['custom', 'Choose dates']];
function periodRange(p, from, to) {
  const t = today(), m = t.slice(0, 7);
  if (p === 'month') return [`${m}-01`, t];
  if (p === 'last') { const y = +m.slice(0, 4), mo = +m.slice(5, 7), lm = mo === 1 ? `${y - 1}-12` : `${y}-${pad(mo - 1)}`; return [`${lm}-01`, addDays(`${m}-01`, -1)]; }
  if (p === 'year') return [`${t.slice(0, 4)}-01-01`, t];
  if (p === 'custom') return [from || '0000-01-01', to || t];
  return ['0000-01-01', '9999-12-31'];
}
const periodLabel = (p, [a, b]) => (p === 'all' ? 'All records' : `${fmtLong(a)} to ${fmtLong(b)}`);

/* The table for one list: newest first, only the period asked for (lists without dates come whole). */
function reportTable(r, range) {
  const rows = r.rows().filter(x => !r.date || ((r.date(x) || '') >= range[0] && (r.date(x) || '') <= range[1]))
    .sort((a, b) => (r.date ? (r.date(b) || '').localeCompare(r.date(a) || '') : 0));
  const cells = rows.map(x => r.cols.map(c => c.v(x)));
  const totals = r.totals && rows.length ? r.totals(rows) : null;
  return { name: r.title, cols: r.cols, rows: cells, totals: totals && [...totals, ...Array(r.cols.length - totals.length).fill('')] };
}
const fileStamp = () => `${today()}`;

/* ---------- the download panel ---------- */
Acts['dl.open'] = d => {
  const list = REPORTS.filter(r => r.can());
  const pick = list.find(r => r.k === d?.k) ? d.k : list[0].k;
  openModal({
    title: 'Download records', submit: 'Download',
    body: `${field('Which records', sel('k', list.map(r => [r.k, r.title]), pick))}
      ${field('Period', sel('period', DL_PERIODS, 'month'), 'Equipment, the health schedule and people are always the full list.')}
      <div class="dl-custom" hidden>${row2(field('From', inp('from', { type: 'date', max: today() })), field('To', inp('to', { type: 'date', max: today(), value: today() })))}</div>
      ${field('Format', `<div class="radios typed"><label><input type="radio" name="fmt" value="xlsx" checked> Excel</label><label><input type="radio" name="fmt" value="pdf"> PDF</label><label><input type="radio" name="fmt" value="csv"> CSV</label></div>`,
        'Excel opens in Excel, Google Sheets or WPS. PDF opens the print screen: choose "Save as PDF".')}`,
    onSubmit: f => {
      const r = reportByKey(f.k), range = periodRange(f.period, f.from, f.to);
      if (range[0] > range[1]) { toast('The "From" date must be before the "To" date.', 'bad'); return false; }
      const table = reportTable(r, range), label = periodLabel(r.date ? f.period : 'all', range);
      if (!table.rows.length) { toast(`No ${r.title.toLowerCase()} in this period.`, 'bad'); return false; }
      const name = `${NOO.fileName}-${slug(r.title)}-${r.date && f.period !== 'all' ? `${range[0]}-to-${range[1]}` : fileStamp()}`;
      if (f.fmt === 'xlsx') saveBlob(makeXlsx([table]), `${name}.xlsx`);
      if (f.fmt === 'csv') saveBlob(makeCsv(table), `${name}.csv`);
      if (f.fmt === 'pdf' && !printReport([{ ...table, sub: label }])) return false;
      toast(`${table.rows.length} ${plural(table.rows.length, 'row')} downloaded.`, 'ok');
      return true;
    },
  });
};
document.addEventListener('change', e => { if (e.target.name === 'period' && e.target.closest('#modal-form')) { const c = $('.dl-custom'); if (c) c.hidden = e.target.value !== 'custom'; } });

/* Everything this person may see, one sheet per list, in one Excel file. Keep it somewhere safe: it is the farm's records. */
Acts['dl.backup'] = () => {
  const sheets = REPORTS.filter(r => r.can()).map(r => reportTable(r, periodRange('all'))).filter(t => t.rows.length);
  if (!sheets.length) { toast('There are no records to back up yet.'); return; }
  saveBlob(makeXlsx(sheets), `${NOO.fileName}-backup-${fileStamp()}.xlsx`);
  toast(`Backup saved: ${sheets.length} ${plural(sheets.length, 'list')}, ${sum(sheets, s => s.rows.length)} records.`, 'ok');
};

/* ---------- PDF through the phone's print screen ----------
   A clean page with the farm's name, the period and who made it, opened in a new tab; the print screen offers "Save as PDF". */
function printReport(tables) {
  const w = window.open('', '_blank');
  if (!w) { toast('Your browser blocked the new tab. Allow pop-ups for this site, or choose Excel.', 'bad'); return false; }
  const cell = (v, c) => (v === '' || v == null ? '' : c.type === 'money' ? Math.round(v).toLocaleString('en-US') : c.type === 'date' && /^\d{4}-\d{2}-\d{2}/.test(v) ? fmtLong(String(v).slice(0, 10)) : esc(v));
  const html = tables.map(t => `<h2>${esc(t.name)}</h2><p class="sub">${esc(t.sub || '')} · ${t.rows.length} ${plural(t.rows.length, 'row')}</p>
    <table><thead><tr>${t.cols.map(c => `<th class="${c.type === 'money' || c.type === 'num' ? 'r' : ''}">${esc(c.h)}</th>`).join('')}</tr></thead>
    <tbody>${t.rows.map(r => `<tr>${r.map((v, i) => `<td class="${t.cols[i].type === 'money' || t.cols[i].type === 'num' ? 'r' : ''}">${cell(v, t.cols[i])}</td>`).join('')}</tr>`).join('')}</tbody>
    ${t.totals ? `<tfoot><tr>${t.totals.map((v, i) => `<td class="${t.cols[i].type === 'money' || t.cols[i].type === 'num' ? 'r' : ''}">${cell(v, t.cols[i])}</td>`).join('')}</tr></tfoot>` : ''}</table>`).join('');
  w.document.write(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(tables[0].name)} · ${esc(S.settings.farm_name || NOO.name)}</title>
<style>body{font:12px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#17221C;margin:24px}h1{font:700 20px Georgia,serif;margin:0}h2{font:700 16px Georgia,serif;margin:22px 0 2px}
.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #17352A;padding-bottom:8px}.sub,.meta{color:#69746C;margin:0 0 8px}
table{width:100%;border-collapse:collapse;margin-top:6px}th,td{border-bottom:1px solid #E4DECE;padding:5px 6px;text-align:left;vertical-align:top}th{background:#E6EFE8;font-weight:600}
.r{text-align:right;white-space:nowrap}tfoot td{font-weight:700;border-top:2px solid #17352A}@page{margin:14mm}@media print{.noprint{display:none}}
.noprint{margin:12px 0;padding:10px 14px;background:#FAEFD6;border-radius:10px}</style></head><body>
<div class="noprint">Choose <b>Save as PDF</b> in the print screen to keep this as a file. <button onclick="print()">Print or save</button></div>
<div class="top"><h1>${esc(S.settings.farm_name || NOO.name)}</h1><p class="meta">Made by ${esc(me().name)} on ${esc(fmtStamp(new Date().toISOString()))}</p></div>${html}</body></html>`);
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch { /* the page stays open with its own button */ } }, 400);
  return true;
}

/* A Download button for a page's header. */
const dlButton = k => (reportByKey(k)?.can() ? btn(`${ico('download', 16)} Download`, 'dl.open', { k }, 'ghost') : '');
