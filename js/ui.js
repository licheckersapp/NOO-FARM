'use strict';
/* Shared interface pieces: dialogs, drawers, form fields, badges, and click handling. */

const Views = {};   // Views.money = () => html
const Acts = {};    // Acts['money.add'] = (dataset, event, element) => {}
const Changes = {}; // handlers for <select data-change="name">
let overlayToken = 0;
let formHandler = null;

/* ---------- small building blocks ---------- */
const badge = (text, tone = 'mute') => `<span class="badge ${tone}">${text}</span>`;
const avatar = (id, size = 32) => {
  const u = userById(id); const n = u ? u.name : '?';
  const hue = [...n].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return `<span class="avatar" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;background:hsl(${hue} 32% 86%);color:hsl(${hue} 40% 24%)" title="${esc(n)}">${esc(n.split(' ').map(w => w[0]).slice(0, 2).join(''))}</span>`;
};
const person = id => `<span class="who">${avatar(id, 22)} ${esc(nameOf(id))}</span>`;
const empty = (title, text) => `<div class="empty"><b>${esc(title)}</b><span>${esc(text || '')}</span></div>`;
const lockNote = text => `<div class="lock">${ico('lock', 16)} <span>${esc(text)}</span></div>`;
const pageHead = (title, sub, actions = '') => `<header class="page-head"><div><h1>${esc(t(title))}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div><div class="head-actions">${actions}</div></header>`;
const btn = (label, act, data = {}, cls = '') => `<button class="btn ${cls}" data-act="${act}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${label}</button>`;
const tabs = (items, current, act) => `<div class="seg" role="tablist">${items.map(([k, l]) => `<button role="tab" aria-selected="${k === current}" class="${k === current ? 'on' : ''}" data-act="${act}" data-k="${esc(k)}">${l}</button>`).join('')}</div>`;
const chips = (items, current, act) => `<div class="chips">${items.map(([k, l]) => `<button class="chip ${k === current ? 'on' : ''}" data-act="${act}" data-k="${esc(k)}">${esc(l)}</button>`).join('')}</div>`;

/* ---------- form fields ---------- */
const field = (label, input, hint) => `<label class="field"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</label>`;
const inp = (name, o = {}) => `<input name="${name}" type="${o.type || 'text'}" value="${esc(o.value ?? '')}" ${o.required ? 'required' : ''} ${o.ph ? `placeholder="${esc(o.ph)}"` : ''} ${o.min !== undefined ? `min="${o.min}"` : ''} ${o.max !== undefined ? `max="${o.max}"` : ''} ${o.step ? `step="${o.step}"` : ''} ${o.id ? `id="${o.id}"` : ''} ${o.inputmode ? `inputmode="${o.inputmode}"` : ''} ${o.list ? `list="${o.list}"` : ''} autocomplete="off">`;
const sel = (name, options, value, o = {}) => `<select name="${name}" ${o.required ? 'required' : ''} ${o.change ? `data-change="${o.change}"` : ''}>${options.map(x => { const [v, l] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
const area = (name, value = '', o = {}) => `<textarea name="${name}" rows="${o.rows || 3}" ${o.required ? 'required' : ''} ${o.ph ? `placeholder="${esc(o.ph)}"` : ''}>${esc(value)}</textarea>`;
const check = (name, label, on) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}> <span>${label}</span></label>`;
/* A photo box. Several photos can be chosen at once (up to MAX_FILES) unless one: true.
   The chosen photos show as small previews under the box (see the change handler below). */
const MAX_FILES = 10;
const fileIn = (name, label, o = {}) => `<div class="field file-field"><label><span>${label}</span><input type="file" name="${name}" ${o.accept === undefined ? 'accept="image/*"' : o.accept ? `accept="${o.accept}"` : ''} ${o.one ? '' : 'multiple'}></label>
  <small>${o.hint || (o.one ? 'Take a photo or choose one from your phone.' : `Take photos or choose several at once (up to ${MAX_FILES}).`)}</small><div class="picks" hidden></div></div>`;

/* Show what was chosen in a photo box; more than MAX_FILES are trimmed with a message. */
document.addEventListener('change', e => {
  const input = e.target;
  if (input.type !== 'file' || !input.closest('.file-field')) return;
  if (input.files.length > MAX_FILES) {
    const keep = new DataTransfer();
    [...input.files].slice(0, MAX_FILES).forEach(f => keep.items.add(f));
    input.files = keep.files;
    toast(`Only the first ${MAX_FILES} were kept. Add the rest in another record.`, 'bad');
  }
  const box = $('.picks', input.closest('.file-field')), files = [...input.files];
  box.querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src));
  box.hidden = !files.length;
  box.innerHTML = files.map(f => f.type.startsWith('image/') ? `<img src="${URL.createObjectURL(f)}" alt="${esc(f.name)}">` : `<span class="pick-file">${ico('file', 18)}${esc(f.name)}</span>`).join('')
    + (files.length > 1 ? `<small class="muted">${files.length} chosen</small>` : '');
});
const row2 = (a, b) => `<div class="row2">${a}${b}</div>`;

/* ---------- dialogs and drawers ---------- */
function openModal({ title, body, submit = 'Save', danger = false, wide = false, onSubmit }) {
  submit = t(submit);
  overlayToken++;
  formHandler = onSubmit;
  $('#overlay').innerHTML = `<div class="scrim" data-act="close"></div><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><h3>${esc(title)}</h3><button class="icon-btn" data-act="close" aria-label="Close">${ico('x')}</button></header><form id="modal-form"><div class="modal-body">${body}</div><footer><button type="button" class="btn ghost" data-act="close">${t('Cancel')}</button><button class="btn ${danger ? 'danger' : 'primary'}" type="submit">${esc(submit)}</button></footer></form></div>`;
  document.body.classList.add('noscroll');
  labelTables($('#overlay'));
  AppHistory.sync();
  $('#modal-form [name]:not([type=hidden])')?.focus({ preventScroll: true });
}
function openDrawer(title, body, { sub = '' } = {}) {
  overlayToken++;
  formHandler = null;
  $('#overlay').innerHTML = `<div class="scrim" data-act="close"></div><aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><div><h3>${esc(title)}</h3>${sub ? `<p class="muted small">${sub}</p>` : ''}</div><button class="icon-btn" data-act="close" aria-label="Close">${ico('x')}</button></header><div class="drawer-body">${body}</div></aside>`;
  document.body.classList.add('noscroll');
  labelTables($('#overlay'));
  AppHistory.sync();
}
/* Things a form starts that must stop when it closes (microphone, a small map). Each feature adds its own. */
const onOverlayClose = new Set();
function closeOverlay() {
  onOverlayClose.forEach(fn => fn());
  overlayToken++;
  formHandler = null;
  $('#overlay').innerHTML = '';
  document.body.classList.remove('noscroll');
  AppHistory.sync();
}
document.addEventListener('submit', async e => {
  if (e.target.id !== 'modal-form') return;
  e.preventDefault();
  const form = e.target, data = Object.fromEntries(new FormData(form).entries());
  const files = {};
  $$('input[type=file]', form).forEach(i => { files[i.name] = [...i.files]; delete data[i.name]; });
  // recorded or drawn files (voice notes, signatures) are kept on their field, see voice.js
  $$('[data-blob-field]', form).forEach(f => { files[f.dataset.blobField] = f.blob ? [f.blob] : []; });
  $$('input[type=checkbox]', form).forEach(c => { data[c.name] = c.checked; });
  const token = overlayToken, handler = formHandler;
  const submitBtn = $('button[type=submit]', form); if (submitBtn) submitBtn.disabled = true;
  const result = handler ? await handler(data, files) : true;
  if (result === false) { if (submitBtn) submitBtn.disabled = false; return; }
  if (token === overlayToken) closeOverlay();   // the handler may have opened a new drawer: leave that alone
  render();
});

/* Asks for a written reason before a serious step (void, remove, send back). */
/* A plain "are you sure?" before a step that changes many records. onYes returns true when it worked. */
function confirmBox({ title, text, confirm = 'Yes', danger = false, onYes }) {
  openModal({ title, submit: confirm, danger, body: `<p>${esc(text)}</p>`, onSubmit: async () => (await onYes()) || false });
}

function askReason({ title, text, label = 'Reason', reasons = null, confirm = 'Confirm', danger = true, onDone }) {
  openModal({
    title, submit: confirm, danger,
    body: `${text ? `<p class="muted">${text}</p>` : ''}${reasons ? field('Choose a reason', sel('reason', reasons)) : ''}${field(reasons ? 'Details (required)' : label, area('note', '', { required: true, rows: 3, ph: 'Write it plainly so anyone reading later understands.' }))}`,
    onSubmit: d => onDone(d.reason || '', d.note.trim()),
  });
}

function toast(msg, tone = '', { stay = false } = {}) {
  const el = document.createElement('div');
  el.className = `toast ${tone}`; el.textContent = msg;
  el.dismiss = () => { el.classList.add('out'); setTimeout(() => el.remove(), 400); };
  $('#toasts').appendChild(el);
  if (stay) return el;   // the caller dismisses it, e.g. when an upload finishes
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3700);
  return el;
}

/* ---------- click, change and keyboard handling ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = Acts[el.dataset.act];
  if (fn) { if (el.tagName === 'A') e.preventDefault(); fn(el.dataset, e, el); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset?.change && Changes[t.dataset.change]) Changes[t.dataset.change](t.value, t, e);
  if (t.name === 'type' && t.closest('.typed')) {
    const f = t.closest('form'); const v = f.querySelector('[name=type]:checked').value;
    f.querySelectorAll('[data-for]').forEach(x => { x.hidden = x.dataset.for !== v; });
  }
  if (t.matches('select[data-other]')) { const o = document.getElementById(t.dataset.other); if (o) o.hidden = t.value !== '__new'; }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.matches('[data-ba]')) t.closest('.ba').style.setProperty('--p', t.value + '%');
});
Acts.close = () => { closeOverlay(); };

/* Count-up numbers: a calm bit of life on the home screen. */
function animateCounters(root = document) {
  const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  $$('[data-count]', root).forEach(el => {
    const target = num(el.dataset.count), pre = el.dataset.pre || '';
    const paint = v => { el.textContent = pre + Math.round(v).toLocaleString('en-US'); };
    if (still || target === 0) { paint(target); return; }
    const t0 = performance.now(), dur = 700;
    const step = t => { const k = Math.min(1, (t - t0) / dur); paint(target * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

/* Before / after photo slider (drag the handle). */
function beforeAfter(before, after, alt = '') {
  return `<div class="ba" style="--p:50%"><img src="${before}" alt="Before: ${esc(alt)}"><img class="after" src="${after}" alt="After: ${esc(alt)}"><span class="ba-tag l">Before</span><span class="ba-tag r">After</span><input type="range" min="0" max="100" value="50" data-ba aria-label="Slide to compare before and after"></div>`;
}
const photo = (src, alt = '', cls = '') => (src ? `<img class="photo ${cls}" src="${src}" alt="${esc(alt)}" loading="lazy">` : `<div class="photo ph ${cls}">${ico('image', 28)}<span>No photo</span></div>`);

/* A photo that opens in the full-screen viewer when tapped. */
const zoomable = (src, alt = '', cls = '') => src
  ? `<button type="button" class="zoom" data-act="photo.zoom" aria-label="Open photo: ${esc(alt)}">${photo(src, alt, cls)}</button>`
  : photo(src, alt, cls);
/* The other photos of the same record come along, so you can swipe through them:
   the nearest box marked data-gallery, else the record card, popup or page the photo sits in. */
Acts['photo.zoom'] = (d, e, el) => {
  const box = el.closest('[data-gallery], article, .drawer, .modal, #main') || document.body;
  const imgs = [...box.querySelectorAll('.zoom img')];
  Viewer.open(imgs.map(i => ({ src: i.src, caption: i.alt })), Math.max(0, imgs.indexOf($('img', el))));
};

/* ---------- ticking many records ----------
   A list switches into "select" mode with its Select button. Then tapping a row ticks it instead of opening it,
   and a bar at the bottom shows how many are ticked and what can be done to all of them at once.
   Only rows the person is allowed to act on can be ticked. Back, ×, or leaving the page ends select mode. */
const picking = scope => ui.pick?.scope === scope;
const pickedIds = scope => (picking(scope) ? [...ui.pick.ids] : []);
const endPick = () => { ui.pick = null; };

/* How one row behaves: the action it fires, whether it is ticked, and the tick box to show. */
function pickRow(scope, id, openAct, allowed = true) {
  if (!picking(scope)) return { act: openAct, cls: '', box: '' };
  const on = ui.pick.ids.has(id);
  return {
    act: allowed ? 'pick.tog' : 'pick.no', cls: allowed ? (on ? 'picked' : 'pickable') : 'unpickable',
    box: `<span class="tick ${on ? 'on' : ''} ${allowed ? '' : 'off'}" role="checkbox" aria-checked="${on}" aria-label="Tick">${on ? ico('check', 14) : ''}</span>`,
  };
}
const pickButton = (scope, label = 'Select') => (picking(scope)
  ? btn(`${ico('x', 14)} Done selecting`, 'pick.stop', {}, 'ghost sm')
  : btn(`${ico('check', 14)} ${label}`, 'pick.start', { k: scope }, 'ghost sm'));

/* The bar at the bottom. eligible: every id that may be ticked in the list as shown. actions: buttons (disabled when nothing is ticked). */
function pickBar(scope, eligible, actions) {
  if (!picking(scope)) return '';
  const n = ui.pick.ids.size, all = eligible.length && eligible.every(id => ui.pick.ids.has(id));
  ui.pick.eligible = eligible;
  return `<div class="pickbar" role="region" aria-label="Ticked records">
    <button class="icon-btn" data-act="pick.stop" aria-label="Stop selecting">${ico('x', 20)}</button>
    <div class="pick-count"><b>${n}</b> ticked${eligible.length ? `<button class="link" data-act="pick.all">${all ? 'Untick all' : `Tick all ${eligible.length}`}</button>` : ''}</div>
    <div class="pick-acts">${n ? actions : '<span class="muted small">Tap the records you want</span>'}</div></div>`;
}
Acts['pick.start'] = d => { ui.pick = { scope: d.k, ids: new Set(), eligible: [] }; render(); };
Acts['pick.stop'] = () => { endPick(); render(); };
Acts['pick.tog'] = d => { const s = ui.pick?.ids; if (!s) return; s.has(d.id) ? s.delete(d.id) : s.add(d.id); keepScrollRender(); };
Acts['pick.all'] = () => { const p = ui.pick; if (!p) return; const all = p.eligible.every(id => p.ids.has(id)); p.ids = new Set(all ? [] : p.eligible); keepScrollRender(); };
Acts['pick.no'] = () => toast('This one cannot be changed from here. Open it to see why.');

/* Run a "many at once" step. On success the ticks clear and select mode ends. */
async function actMany(fn, args, okMessage) {
  const r = await act(fn, args, okMessage);
  if (r.ok) { endPick(); render(); }
  return r.ok;
}

/* ---------- full-screen photo viewer ----------
   Shows the whole photo, never cropped, on a dark background. Tap or double-tap to zoom in, then drag to look around.
   Swipe, arrow buttons or arrow keys move between photos. Download saves the photo. Back or Esc closes it. */
const Viewer = (() => {
  let el = null, list = [], at = 0, swipe = null;
  const SWIPE = 60;   // px a finger must travel to change photo

  function build() {
    el = document.createElement('div');
    el.className = 'viewer'; el.hidden = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Photo viewer');
    el.innerHTML = `<div class="viewer-bar"><span class="viewer-count"></span><span class="viewer-cap"></span>
      <button type="button" class="icon-btn" data-v="zoom" aria-label="Zoom in">${ico('zoomin', 22)}</button>
      <button type="button" class="icon-btn" data-v="save" aria-label="Download photo">${ico('download', 22)}</button>
      <button type="button" class="icon-btn" data-v="close" aria-label="Close">${ico('x', 24)}</button></div>
      <div class="viewer-stage"><img alt=""></div>
      <button type="button" class="viewer-nav prev" data-v="prev" aria-label="Previous photo">${ico('back', 28)}</button>
      <button type="button" class="viewer-nav next" data-v="next" aria-label="Next photo">${ico('chev', 28)}</button>`;
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-v]');
      if (b) { ({ close: () => close(), prev: () => go(-1), next: () => go(1), zoom: () => zoom(), save })[b.dataset.v](); return; }
      if (e.target.tagName === 'IMG') zoom(e);
      else if (e.target.classList.contains('viewer-stage') && !el.classList.contains('zoomed')) close();   // tap the dark area
    });
    const stage = $('.viewer-stage', el);
    stage.addEventListener('pointerdown', e => { if (!el.classList.contains('zoomed')) swipe = { x: e.clientX, y: e.clientY }; });
    stage.addEventListener('pointerup', e => {
      if (!swipe) return;
      const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y; swipe = null;
      if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) { e.preventDefault(); go(dx < 0 ? 1 : -1); }
    });
    $('img', el).addEventListener('load', () => el.classList.remove('loading'));
    $('img', el).addEventListener('error', () => { el.classList.remove('loading'); toast('This photo could not be loaded. Check your connection.', 'bad'); });
  }

  function show() {
    const p = list[at], img = $('img', el);
    el.classList.remove('zoomed'); el.classList.add('loading');
    img.src = p.src; img.alt = p.caption || 'Photo';
    $('.viewer-cap', el).textContent = p.caption || '';
    $('.viewer-count', el).textContent = list.length > 1 ? `${at + 1} / ${list.length}` : '';
    el.classList.toggle('single', list.length < 2);
  }

  function open(photos, start = 0) {
    if (!photos.length) return;
    if (!el) build();
    list = photos; at = start; show();
    el.hidden = false; document.body.classList.add('noscroll');
    AppHistory.pushFullScreen();
    $('[data-v="close"]', el).focus();
  }

  /* fromBack: the phone's back button already removed the history step */
  function close(fromBack = false) {
    if (!isOpen()) return;
    el.hidden = true; $('img', el).removeAttribute('src');
    if (!$('#overlay').innerHTML) document.body.classList.remove('noscroll');
    if (!fromBack) AppHistory.popFullScreen();
  }

  const go = step => { if (list.length > 1) { at = (at + step + list.length) % list.length; show(); } };

  /* Zoom to two and a half times, centred where the person tapped; tap again to fit the screen. */
  function zoom(e) {
    const stage = $('.viewer-stage', el), img = $('img', el);
    if (el.classList.toggle('zoomed')) {
      const r = img.getBoundingClientRect(), fx = e ? (e.clientX - r.left) / r.width : 0.5, fy = e ? (e.clientY - r.top) / r.height : 0.5;
      requestAnimationFrame(() => { stage.scrollLeft = fx * stage.scrollWidth - stage.clientWidth / 2; stage.scrollTop = fy * stage.scrollHeight - stage.clientHeight / 2; });
    }
  }

  async function save() {
    const p = list[at], name = `${NOO.fileName}-${(p.caption || 'photo').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'photo'}.jpg`;
    await saveUrl(p.src, name);
  }

  const isOpen = () => !!el && !el.hidden;
  document.addEventListener('keydown', e => {
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); }
    if (e.key === 'ArrowRight') go(1);
    if (e.key === 'ArrowLeft') go(-1);
  }, true);
  return { open, close, isOpen };
})();

/* On a phone, every table turns into a vertical list of cards (see .tbl in app.css). Each cell gets its column name
   from the table header here, once, so no screen has to repeat it. */
function labelTables(root = document) {
  $$('table.tbl', root).forEach(t => {
    const heads = $$('thead th', t).map(th => th.textContent.trim());
    $$('tbody tr, tfoot tr', t).forEach(tr => {
      let col = 0;
      [...tr.children].forEach(td => { if (!td.hasAttribute('data-label')) td.setAttribute('data-label', heads[col] || ''); col += td.colSpan || 1; });
    });
  });
}
