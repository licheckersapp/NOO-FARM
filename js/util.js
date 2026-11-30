'use strict';
/* Small, dependency-free helpers shared by every screen. */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = p => p + '_' + Math.random().toString(36).slice(2, 9);
const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const plural = (n, one, many) => (n === 1 ? one : many || one + 's');
const sum = (arr, f = x => x) => arr.reduce((a, x) => a + f(x), 0);
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* ---------- dates ("YYYY-MM-DD" for calendar days, ISO for timestamps) ---------- */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const diffDays = s => Math.round((parseYmd(s) - parseYmd(today())) / 864e5);
const nowIso = () => new Date().toISOString();
const isoDay = iso => ymd(new Date(iso));
const fmtDay = s => parseYmd(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtLong = s => parseYmd(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtTime = iso => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const fmtStamp = iso => `${fmtLong(isoDay(iso))}, ${fmtTime(iso)}`;
const rel = n => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`);
const ugx = n => 'UGX ' + Math.round(n).toLocaleString('en-US');
const nowHm = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function inPeriod(day, period) {
  const t = today();
  if (period === 'week') return day > addDays(t, -7) && day <= t;
  if (period === 'month') return day.slice(0, 7) === t.slice(0, 7);
  if (period === 'year') return day.slice(0, 4) === t.slice(0, 4);
  return true;
}
const PERIODS = [['week', 'Last 7 days'], ['month', 'This month'], ['year', 'This year'], ['all', 'All time']];

/* ---------- icons (24px line icons) ---------- */
const ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  paw: '<circle cx="7" cy="10" r="1.8"/><circle cx="12" cy="7" r="1.8"/><circle cx="17" cy="10" r="1.8"/><path d="M12 12c-3 0-5.5 3-5.5 5.2 0 1.5 1.5 2 3 1.6 1-.3 1.7-.6 2.5-.6s1.5.3 2.5.6c1.5.4 3-.1 3-1.6C17.5 15 15 12 12 12z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  drop: '<path d="M12 3s6 6.5 6 11a6 6 0 01-12 0c0-4.5 6-11 6-11z"/>',
  coins: '<circle cx="12" cy="12" r="9"/><path d="M9 9.5c0-1 1.2-1.8 3-1.8s3 .8 3 1.8-1.2 1.6-3 2-3 1-3 2 1.2 1.8 3 1.8 3-.8 3-1.8M12 6v1.7M12 16.3V18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17 14c2.8 0 4.5 2 4.5 5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/>',
  box: '<path d="M3 7.5l9-4.5 9 4.5v9l-9 4.5-9-4.5z"/><path d="M3 7.5l9 4.5 9-4.5M12 12v9"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
  bell: '<path d="M6 16v-5a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 004 0"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5L16 9.5"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
  leaf: '<path d="M5 19c0-8 5-14 14-14 0 9-6 14-14 14z"/><path d="M5 19l8-8"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h2M12 12h2M8 16h2M12 16h2"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  send: '<path d="M4 12l16-8-6 16-3-7z"/>',
  reply: '<path d="M9 8L4 13l5 5"/><path d="M4 13h10a6 6 0 016 6v1"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 007 0M9 9.5h.01M15 9.5h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  file: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>',
  logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M6 6l12 12"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
};
const ico = (n, s = 20) => `<svg class="ico" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

/* ---------- images ---------- */
function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
/* Shrinks big phone photos so the page stays fast. */
async function shrinkImage(file, max = 1280) {
  const src = await readAsDataUrl(file);
  if (!file.type.startsWith('image/')) return src;
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

/* Little drawn sample photos so the prototype looks alive before real photos exist. */
function samplePhoto(kind, seed = 1) {
  let s = seed * 9301 + 49297;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const sky = { tall: ['#bcd9c4', '#eaf1d8'], short: ['#bfdbe9', '#f1efd9'], kraal: ['#e8d9bd', '#f6eedc'], meds: ['#ece6d6', '#f8f4ea'], animal: ['#d6e6d0', '#f3efd9'] }[kind] || ['#dfe8dd', '#f5f1e6'];
  let body = '';
  if (kind === 'tall' || kind === 'short') {
    body += `<rect y="150" width="400" height="150" fill="${kind === 'tall' ? '#4f7f3c' : '#7aa24d'}"/>`;
    for (let i = 0; i < 170; i++) {
      const x = rnd() * 400, y = 160 + rnd() * 140, h = kind === 'tall' ? 40 + rnd() * 70 : 5 + rnd() * 9;
      body += `<path d="M${x.toFixed(0)} ${y.toFixed(0)} l${(rnd() * 8 - 4).toFixed(0)} -${h.toFixed(0)}" stroke="${kind === 'tall' ? '#2f5a25' : '#5d8a3b'}" stroke-width="2.4" stroke-linecap="round"/>`;
    }
  } else if (kind === 'kraal') {
    body += '<rect y="170" width="400" height="130" fill="#b79a6e"/>';
    for (let i = 0; i < 9; i++) body += `<rect x="${20 + i * 44}" y="100" width="9" height="90" fill="#6b4f2e"/>`;
    body += '<rect x="10" y="118" width="380" height="8" fill="#85653c"/><rect x="10" y="150" width="380" height="8" fill="#85653c"/>';
  } else if (kind === 'animal') {
    // A plain, friendly farm animal drawn from simple shapes (the colour changes with the seed).
    const coat = ['#7a4e2d', '#ece4d2', '#2f2a26', '#a8794b'][Math.floor(rnd() * 4)], spot = coat === '#ece4d2' ? '#2f2a26' : '#ece4d2', flip = rnd() > 0.5;
    const spots = Array.from({ length: 3 }, () => `<ellipse cx="${(170 + rnd() * 90).toFixed(0)}" cy="${(170 + rnd() * 36).toFixed(0)}" rx="${(8 + rnd() * 14).toFixed(0)}" ry="${(6 + rnd() * 10).toFixed(0)}" fill="${spot}" opacity=".85"/>`).join('');
    body += '<rect y="205" width="400" height="95" fill="#8fb36a"/><ellipse cx="205" cy="272" rx="110" ry="10" fill="#000" opacity=".12"/>';
    body += `<g transform="${flip ? 'translate(400 0) scale(-1 1)' : ''}">${[140, 168, 246, 274].map(x => `<rect x="${x}" y="206" width="14" height="62" rx="5" fill="${coat}"/>`).join('')}<ellipse cx="215" cy="190" rx="95" ry="48" fill="${coat}"/>${spots}<path d="M305 168c22 4 26 30 20 52" stroke="${coat}" stroke-width="7" fill="none" stroke-linecap="round"/><ellipse cx="112" cy="162" rx="37" ry="31" fill="${coat}"/><ellipse cx="90" cy="176" rx="19" ry="14" fill="#d9b8a0"/><ellipse cx="132" cy="136" rx="15" ry="7" fill="${coat}" transform="rotate(-25 132 136)"/><circle cx="106" cy="154" r="3.6" fill="#17221c"/></g>`;
  } else {
    body += '<rect x="30" y="190" width="340" height="10" fill="#8a6b45"/><rect x="30" y="110" width="340" height="10" fill="#8a6b45"/>';
    for (let i = 0; i < 9; i++) { const c = ['#2c6e8f', '#b3402f', '#e9a21b', '#2f7d50'][i % 4]; body += `<rect x="${44 + i * 36}" y="${i % 2 ? 140 : 70}" width="22" height="${i % 2 ? 50 : 40}" rx="4" fill="${c}"/>`; }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs><rect width="400" height="300" fill="url(#g)"/>${body}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/* ---------- charts ---------- */
function barChart(values, labels, { h = 120, hi = -1, fmt = v => v } = {}) {
  const w = 560, pad2 = 14, max = Math.max(1, ...values), bw = (w - pad2 * 2) / values.length;
  const bars = values.map((v, i) => {
    const bh = Math.max(2, (v / max) * h), x = pad2 + i * bw + bw * 0.16, cx = x + bw * 0.34;
    return `<rect x="${x.toFixed(1)}" y="${(h - bh + 14).toFixed(1)}" width="${(bw * 0.68).toFixed(1)}" height="${bh.toFixed(1)}" rx="4" class="${i === hi ? 'hi' : ''}"><title>${esc(labels[i])}: ${esc(fmt(v))}</title></rect><text x="${cx.toFixed(1)}" y="${h + 30}" text-anchor="middle">${esc(labels[i])}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h + 36}" class="chart" role="img" aria-label="Bar chart">${bars}</svg>`;
}
function pairBars(a, b, labels, { h = 120 } = {}) {
  const w = 560, p = 14, max = Math.max(1, ...a, ...b), gw = (w - p * 2) / labels.length;
  const out = labels.map((l, i) => {
    const x = p + i * gw, ha = Math.max(2, (a[i] / max) * h), hb = Math.max(2, (b[i] / max) * h), bw = gw * 0.28;
    return `<rect x="${(x + gw * 0.18).toFixed(1)}" y="${(h - ha + 14).toFixed(1)}" width="${bw.toFixed(1)}" height="${ha.toFixed(1)}" rx="4" class="in"><title>${esc(l)} money in: ${esc(ugx(a[i]))}</title></rect>` +
      `<rect x="${(x + gw * 0.18 + bw + 4).toFixed(1)}" y="${(h - hb + 14).toFixed(1)}" width="${bw.toFixed(1)}" height="${hb.toFixed(1)}" rx="4" class="out"><title>${esc(l)} money out: ${esc(ugx(b[i]))}</title></rect>` +
      `<text x="${(x + gw * 0.5).toFixed(1)}" y="${h + 30}" text-anchor="middle">${esc(l)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h + 36}" class="chart pair" role="img" aria-label="Money in and out by month">${out}</svg>`;
}
function spark(values, { w = 160, h = 40 } = {}) {
  const max = Math.max(1, ...values), min = Math.min(...values), r = Math.max(1, max - min);
  const pts = values.map((v, i) => `${((i / Math.max(1, values.length - 1)) * w).toFixed(1)},${(h - 4 - ((v - min) / r) * (h - 8)).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" class="spark" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
