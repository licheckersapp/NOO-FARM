'use strict';
/* Charts: small SVG bar and line charts drawn from the records already loaded. No library, nothing sent anywhere.
   Every chart has a written summary for screen readers, and each bar or point shows its value when touched. */

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = key => MONTH_SHORT[+key.slice(5, 7) - 1];
const lastMonths = n => Array.from({ length: n }, (_, i) => monthKey(i - n + 1));
const monthEnd = key => { const [y, m] = key.split('-').map(Number); return `${key}-${pad(new Date(y, m, 0).getDate())}`; };
const shortNum = v => (Math.abs(v) >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${+(v / 1e3).toFixed(1)}k` : String(Math.round(v)));

/* A nice round top for the axis, so gridlines land on easy numbers. */
function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  const top = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  return top < 10 && top % 2 ? top + 1 : top;   // small counts: keep the middle line on a whole number
}

/* series: [{ name, values, tone }] where tone is a CSS class (ok, bad, acc, base). One series = plain bars. */
function chartSvg(kind, labels, series, { h = 190, fmt = shortNum, unit = '', every = 1 } = {}) {
  const W = 420, padL = 40, padB = 26, padT = 10, iw = W - padL - 8, ih = h - padB - padT;
  const top = niceMax(Math.max(0, ...series.flatMap(s => s.values)));
  const y = v => padT + ih - (v / top) * ih;
  const grid = [0, 0.5, 1].map(f => `<line x1="${padL}" x2="${W - 8}" y1="${y(top * f)}" y2="${y(top * f)}" class="ch-grid"/><text x="${padL - 6}" y="${y(top * f) + 4}" class="ch-ax" text-anchor="end">${esc(fmt(top * f))}</text>`).join('');
  const step = iw / labels.length;
  const xl = labels.map((l, i) => (i % every === 0 || i === labels.length - 1 ? `<text x="${padL + step * i + step / 2}" y="${h - 8}" class="ch-ax" text-anchor="middle">${esc(l)}</text>` : '')).join('');
  let marks = '';
  if (kind === 'bar') {
    const bw = Math.min(22, (step * 0.72) / series.length);
    marks = series.map((s, si) => s.values.map((v, i) => {
      const x = padL + step * i + step / 2 - (bw * series.length) / 2 + bw * si;
      return `<rect x="${x.toFixed(1)}" y="${y(v).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${Math.max(0, padT + ih - y(v)).toFixed(1)}" rx="3" class="ch-${s.tone}"><title>${esc(`${labels[i]}: ${s.name ? s.name + ' ' : ''}${fmt(v)}${unit}`)}</title></rect>`;
    }).join('')).join('');
  } else {
    marks = series.map(s => {
      const pts = s.values.map((v, i) => [padL + step * i + step / 2, y(v)]);
      return `<polyline points="${pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ')}" class="ch-line ch-${s.tone}"/>`
        + pts.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.5" class="ch-dot ch-${s.tone}"><title>${esc(`${labels[i]}: ${s.name ? s.name + ' ' : ''}${fmt(s.values[i])}${unit}`)}</title></circle>`).join('');
    }).join('');
  }
  const legend = series.length > 1 ? `<div class="ch-legend">${series.map(s => `<span><i class="ch-${s.tone}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  return `${legend}<svg viewBox="0 0 ${W} ${h}" class="trend" role="presentation">${grid}${marks}${xl}</svg>`;
}

/* The charts Home can show. Each returns null when the person may not see it or there is nothing to draw. */
const CHARTS = {
  milk: {
    label: 'Milk',
    draw() {
      const days = lastDays(30), vals = days.map(d => milkLitres(milkOn(d)));
      if (!vals.some(Boolean)) return null;
      const best = Math.max(...vals), avg = sum(vals) / Math.max(1, vals.filter(Boolean).length);
      return { title: 'Milk each day, last 30 days', say: `Average ${avg.toFixed(1)} litres a day on days with milk recorded. Best day ${best} litres.`,
        svg: chartSvg('bar', days.map(d => String(+d.slice(8))), [{ values: vals, tone: 'base' }], { unit: ' L', every: 5 }) };
    },
  },
  money: {
    label: 'Money',
    show: () => can('see_finance'),
    draw() {
      const months = lastMonths(6), led = approvedLedger();
      const t = months.map(k => totalsFor(led.filter(e => e.date.startsWith(k))));
      if (!t.some(x => x.inn || x.out)) return null;
      const now = t.at(-1);
      return { title: 'Money in and out, last 6 months', say: `This month: ${ugx(now.inn)} in, ${ugx(now.out)} out. Only checked records are counted.`,
        svg: chartSvg('bar', months.map(monthLabel), [{ name: 'In', values: t.map(x => x.inn), tone: 'ok' }, { name: 'Out', values: t.map(x => x.out), tone: 'bad' }], { fmt: shortNum }) };
    },
  },
  herd: {
    label: 'Herd',
    draw() {
      const months = lastMonths(6), cats = S.sections.flatMap(s => s.cats.filter(c => c.counted));
      if (!cats.length) return null;
      const atEnd = (cat, end) => cat.base + sum(S.events.filter(e => e.cat === cat.id && e.date <= end), evDelta) + sum(S.moves.filter(m => m.date <= end && (m.from === cat.id || m.to === cat.id)), m => moveDelta(m, cat.id));
      const secs = S.sections.filter(s => s.cats.some(c => c.counted));
      const series = secs.slice(0, 5).map((s, i) => ({ name: s.name, tone: `s${i}`, values: months.map(k => sum(s.cats.filter(c => c.counted), c => atEnd(c, monthEnd(k)))) }));
      return { title: 'Animals at the end of each month', say: secs.map(s => `${s.name}: ${sectionTotal(s)} now`).join('. ') + '.',
        svg: chartSvg('line', months.map(monthLabel), series) };
    },
  },
  births: {
    label: 'Births & losses',
    draw() {
      const months = lastMonths(6), ev = S.events.filter(e => e.status !== 'voided');
      const count = (k, types) => sum(ev.filter(e => e.date.startsWith(k) && types.includes(e.type)), e => e.qty);
      const born = months.map(k => count(k, ['birth'])), died = months.map(k => count(k, ['death'])), sold = months.map(k => count(k, ['sale']));
      if (![...born, ...died, ...sold].some(Boolean)) return null;
      return { title: 'Born, died and sold, last 6 months', say: `Last 6 months: ${sum(born)} born, ${sum(died)} died, ${sum(sold)} sold.`,
        svg: chartSvg('bar', months.map(monthLabel), [{ name: 'Born', values: born, tone: 'ok' }, { name: 'Died', values: died, tone: 'bad' }, { name: 'Sold', values: sold, tone: 'acc' }]) };
    },
  },
};

function chartsTile() {
  const keys = Object.keys(CHARTS).filter(k => !CHARTS[k].show || CHARTS[k].show());
  if (!keys.includes(ui.homeChart)) ui.homeChart = keys[0];
  const c = CHARTS[ui.homeChart].draw();
  return `<section class="tile s8 charts"><div class="tile-head"><h3>Trends</h3></div>
    <div class="seg" role="tablist">${keys.map(k => `<button role="tab" aria-selected="${k === ui.homeChart}" class="${k === ui.homeChart ? 'on' : ''}" data-act="home.chart" data-k="${k}">${esc(CHARTS[k].label)}</button>`).join('')}</div>
    ${c ? `<figure class="chart-fig" aria-label="${esc(c.title)}"><figcaption class="muted small">${esc(c.title)}</figcaption>${c.svg}<p class="small">${esc(c.say)}</p></figure>`
        : empty('Nothing to draw yet', 'This chart fills in as records are added.')}</section>`;
}
Acts['home.chart'] = d => { ui.homeChart = d.k; render(); };
