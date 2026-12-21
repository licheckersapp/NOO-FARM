'use strict';
/* Working with no signal.
   1. The outbox: a new entry that cannot reach the farm is kept on this phone, with its photos, and sent by itself
      when the phone is back online. Each entry carries a reference made here, and the farm saves an entry only once
      per reference (see public.replay), so sending again after a lost answer never makes a second copy.
   2. The last copy: the farm's records from the last time the app loaded, so the app still opens and shows them
      with no signal. Signing out removes it from the phone.
   Both live in the browser's own database on this device (IndexedDB), which keeps photos and survives restarts. */

const LocalDb = (() => {
  let opening = null;
  const open = () => (opening ||= new Promise((res, rej) => {
    const r = indexedDB.open('noo-farm', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('outbox', { keyPath: 'ref' });
      r.result.createObjectStore('snapshot', { keyPath: 'user' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { opening = null; rej(r.error); };
  }));
  const run = async (store, mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
      tx.oncomplete = () => res(req?.result); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
    });
  };
  return {
    all: store => run(store, 'readonly', s => s.getAll()),
    get: (store, key) => run(store, 'readonly', s => s.get(key)),
    put: (store, value) => run(store, 'readwrite', s => s.put(value)),
    del: (store, key) => run(store, 'readwrite', s => s.delete(key)),
    clear: store => run(store, 'readwrite', s => s.clear()),
  };
})();

/* No signal, or the connection dropped half way: the entry should wait, not fail.
   Only the browsers' own "could not connect" messages count (Chrome, Firefox, Safari), at the start of the message
   or after "Upload failed:". A refusal by the farm's rules ("Upload failed: You are not allowed…") is not one. */
const NETWORK_MESSAGE = /(^|:\s*)(failed to fetch|networkerror when attempting to fetch resource|load failed$|network request failed|fetch failed)/i;
const isNetworkError = err => !navigator.onLine || NETWORK_MESSAGE.test(String(err?.message || err || '').trim());

const Snapshot = {
  save: (user, raw) => LocalDb.put('snapshot', { user, raw, at: new Date().toISOString() }).catch(() => {}),
  get: user => LocalDb.get('snapshot', user).catch(() => null),
  clear: () => LocalDb.clear('snapshot').catch(() => {}),
};

const Outbox = (() => {
  let items = [], flushing = null;

  async function load() {
    try { items = (await LocalDb.all('outbox')).filter(i => i.by === S?.meId).sort((a, b) => a.at.localeCompare(b.at)); }
    catch { items = []; }   // private browsing can block the device database: entries then simply need a signal
  }

  /* Upload the entry's photos (if any), then save it once on the farm. Throws on failure. */
  async function send(item) {
    const args = { ...item.args };
    for (const [arg, { area, list, one, stamped }] of Object.entries(item.files || {})) {
      const paths = list.length ? await uploadFiles(area, list) : [];
      // stamped: the farm keeps each photo with who took it and when it was entered (sale photos)
      args[arg] = one ? paths[0] ?? null : stamped ? paths.map(path => ({ path, at: item.at, by: item.by })) : paths;
    }
    const { data, error } = await sb.rpc('replay', { p_ref: item.ref, p_fn: item.fn, p_args: args });
    if (error) throw new Error(plainError(error));
    return data;
  }

  async function add(item) {
    await LocalDb.put('outbox', item);
    items.push(item);
    if (ui.authed) updateChrome();
  }
  async function remove(ref) {
    await LocalDb.del('outbox', ref);
    items = items.filter(i => i.ref !== ref);
    if (ui.authed) updateChrome();
  }

  /* Send everything waiting, oldest first. Stops at the first lost connection; an entry the farm refuses
     (for example a rule says no) is marked with the reason and the rest still go. */
  function flush() {
    if (flushing || !navigator.onLine || !items.length || !S) return flushing;
    flushing = (async () => {
      let sent = 0;
      for (const item of [...items]) {
        try {
          await send(item); await remove(item.ref); sent++;
        } catch (e) {
          if (isNetworkError(e)) break;
          item.problem = e.message; await LocalDb.put('outbox', item).catch(() => {});
        }
      }
      if (sent) { await reload(); keepScrollRender(); toast(`${sent} saved ${plural(sent, 'entry', 'entries')} sent to the farm.`, 'ok'); }
      else if (ui.authed) updateChrome();
    })().finally(() => { flushing = null; });
    return flushing;
  }

  return { load, send, add, remove, flush, list: () => items, count: () => items.length, problems: () => items.filter(i => i.problem).length };
})();

/* Save a new entry: send it now, or keep it in the outbox when there is no signal.
   files: { argument: { area, list: [File], one } } are uploaded first and their paths put in that argument
   (one: true for a single path, stamped: true for a list of { path, at, by }, otherwise a list of paths).
   quiet: no message and no refresh, for a caller saving several entries in a row (it reports once).
   Returns { ok, data, queued }. */
async function record(fn, args, { files = {}, label, ok = 'Saved.', quiet = false } = {}) {
  const item = { ref: crypto.randomUUID(), fn, args, files, label: label || 'Entry', at: new Date().toISOString(), by: S.meId };
  if (navigator.onLine) {
    try {
      const data = await Outbox.send(item);
      if (!quiet) { await reload(); if (ok) toast(ok, 'ok'); }
      return { ok: true, data };
    } catch (e) {
      if (!isNetworkError(e)) { toast(e.message, 'bad'); return { ok: false }; }
    }
  }
  try { await Outbox.add(item); }
  catch { toast('No signal, and this phone could not keep the entry. Please try again when you are online.', 'bad'); return { ok: false }; }
  if (!quiet) toast('No signal. Saved on this phone: it will be sent by itself when you are back online.', 'ok');
  return { ok: true, queued: true };
}

/* ---------- the outbox list ---------- */
Acts['outbox.open'] = () => {
  const list = Outbox.list();
  openDrawer('Waiting to send', `<p class="muted">${navigator.onLine ? 'These entries were saved on this phone with no signal. They are being sent now.' : 'You are offline. These entries are kept on this phone and will be sent by themselves when you are back online.'}</p>
    ${list.length ? `<ul class="outbox">${list.map(i => `<li><div class="grow"><b>${esc(i.label)}</b><br><small class="muted">Saved ${esc(fmtStamp(i.at))}${Object.values(i.files || {}).some(f => f.list.length) ? ` · ${sum(Object.values(i.files), f => f.list.length)} photo(s)` : ''}</small>
      ${i.problem ? `<div class="notice bad small">${ico('alert', 16)}<span>The farm did not accept it: ${esc(i.problem)}</span></div>` : ''}</div>
      ${btn('Remove', 'outbox.remove', { id: i.ref }, 'ghost sm danger-t')}</li>`).join('')}</ul>` : empty('Nothing waiting', 'Everything you entered has reached the farm.')}
    <div class="drawer-actions">${list.length && navigator.onLine ? btn('Send now', 'outbox.send', {}, 'primary') : ''}</div>`);
};
Acts['outbox.send'] = async () => { await Outbox.flush(); Acts['outbox.open'](); };
Acts['outbox.remove'] = d => {
  const i = Outbox.list().find(x => x.ref === d.id); if (!i) return;
  confirmBox({ title: 'Remove this entry?', text: `"${i.label}" has not reached the farm. Removing it means it will never be saved, and you would need to enter it again.`, confirm: 'Remove', danger: true,
    onYes: async () => { await Outbox.remove(i.ref); setTimeout(() => Acts['outbox.open'](), 0); return true; } });
};

window.addEventListener('online', () => { if (!ui.authed) return; ui.offline = false; updateChrome(); reload().then(() => keepScrollRender()); Outbox.flush(); });
window.addEventListener('offline', () => { if (ui.authed) { ui.offline = true; updateChrome(); } });
setInterval(() => { if (ui.authed && Outbox.count()) Outbox.flush(); }, 60000);   // in case the phone missed the "online" signal
