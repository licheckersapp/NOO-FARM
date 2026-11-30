'use strict';
/* Chat: two tabs. "General" holds the whole-farm channel and team channels; "Private" holds one-to-one chats.
   Every message can be replied to and reacted to. Ticks on your own messages show if it was sent, delivered or seen.
   A private chat is only visible to the two people in it. Type @ to mention someone. */

const CHANNELS = [
  { id: 'general', name: 'General', about: 'Everyone on the farm' },
  { id: 'milking', name: 'Milking team', about: 'Kato, Sarah, Grace, Peter, Moses', members: ['u_kato', 'u_sarah', 'u_grace', 'u_peter', 'u_moses', 'u_dad'] },
];
const REACTIONS = ['👍', '❤️', '😂', '🙏', '✅', '👀'];
const isDm = id => id.startsWith('dm:');
/* Phones show the chat list and the open conversation as two separate screens (like WhatsApp). */
const isPhone = () => window.matchMedia('(max-width: 900px)').matches;
const threadOpen = () => !isPhone() || ui.chat.pane === 'thread';
const dmId = (a, b) => 'dm:' + [a, b].sort().join('+');

/* The one place that answers "who is in this chat?" (used for access, ticks and @mentions). */
function chanMembers(id) {
  if (isDm(id)) return id.slice(3).split('+').filter(x => userById(x)?.status === 'active');
  const c = CHANNELS.find(x => x.id === id);
  return activeUsers().map(u => u.id).filter(x => !c?.members || c.members.includes(x));
}
const canReadChannel = (id, uid_ = S.meId) => (isDm(id) ? id.slice(3).split('+').includes(uid_) : CHANNELS.some(c => c.id === id && (!c.members || c.members.includes(uid_))));
function myChannels() {
  const m = me();
  const chans = CHANNELS.filter(c => !c.members || c.members.includes(m.id)).map(c => ({ ...c, dm: false }));
  const dms = activeUsers().filter(u => u.id !== m.id).map(u => ({ id: dmId(m.id, u.id), name: u.name, about: 'Private', dm: true, other: u.id }));
  return [...chans, ...dms];
}
const chatMsgs = id => S.messages.filter(x => x.ch === id).sort((a, b) => a.ts.localeCompare(b.ts));
const unread = id => { const last = S.reads[S.meId]?.[id] || ''; return S.messages.filter(x => x.ch === id && x.by !== S.meId && x.ts > last).length; };

/* Opening a chat marks its messages as delivered and seen by the person looking. */
function markRead(id) {
  const t = nowIso(); let changed = false;
  (S.reads[S.meId] ||= {})[id] = t;
  S.messages.filter(x => x.ch === id && x.by !== S.meId).forEach(x => {
    x.delivered ||= {}; x.seen ||= {};
    if (!x.delivered[S.meId]) { x.delivered[S.meId] = t; changed = true; }
    if (!x.seen[S.meId]) { x.seen[S.meId] = t; changed = true; }
  });
  if (changed) save();
}
/* Having the app open on your phone = messages reach you ("delivered"), even before you open the chat. */
function markDelivered() {
  const t = nowIso(); let changed = false;
  S.messages.filter(x => x.by !== S.meId && canReadChannel(x.ch)).forEach(x => { x.delivered ||= {}; if (!x.delivered[S.meId]) { x.delivered[S.meId] = t; changed = true; } });
  if (changed) save();
}
/* sent (one grey tick) → delivered to everyone (two grey) → seen by everyone (two blue). */
function msgStatus(m) {
  const to = chanMembers(m.ch).filter(x => x !== m.by);
  if (!to.length) return 'sent';
  if (to.every(x => m.seen?.[x])) return 'seen';
  if (to.every(x => m.delivered?.[x] || m.seen?.[x])) return 'delivered';
  return 'sent';
}
const TICK = '<path d="M2 9.5l3.2 3.2L11.5 5.5"/>', TICK2 = '<path d="M7.5 12.7l.7.7L15 5.5"/>';
const tickSvg = s => `<svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TICK}${s !== 'sent' ? TICK2 : ''}</svg>`;
const ticks = m => { const s = msgStatus(m); return `<button class="ticks-btn ${s}" data-act="chat.info" data-id="${m.id}" aria-label="${s === 'seen' ? 'Seen' : s === 'delivered' ? 'Delivered' : 'Sent'}. Tap for details">${tickSvg(s)}</button>`; };

const mentionHtml = text => esc(text).replace(/@(\w+)/g, (all, h) => (h === 'all' || S.users.some(u => u.handle === h.toLowerCase()) ? `<span class="mention">@${h}</span>` : all));
const snippet = m => (m.text ? m.text.slice(0, 70) : m.img ? 'Photo' : '');
const dayLabel = iso => { const d = isoDay(iso); return d === today() ? 'Today' : d === addDays(today(), -1) ? 'Yesterday' : fmtDay(d); };
const chatStore = () => { ui.chat.drafts ||= {}; ui.chat.last ||= {}; return ui.chat; };

function msgHtml(x, dm) {
  const mine = x.by === S.meId, orig = x.replyTo && S.messages.find(o => o.id === x.replyTo);
  const quote = orig ? `<button class="quote-ref" data-act="chat.jump" data-id="${orig.id}"><b>${esc(orig.by === S.meId ? 'You' : firstName(orig.by))}</b><span>${esc(snippet(orig))}</span></button>` : '';
  const reacts = Object.entries(x.reactions || {}).filter(([, who]) => who.length);
  const chipsHtml = reacts.length ? `<div class="reacts">${reacts.map(([e, who]) => `<button class="react ${who.includes(S.meId) ? 'mine' : ''}" data-act="chat.react" data-id="${x.id}" data-e="${e}" title="${esc(who.map(firstName).join(', '))}">${e}${who.length > 1 ? `<small>${who.length}</small>` : ''}</button>`).join('')}</div>` : '';
  const picker = ui.chat.picker === x.id ? `<div class="picker" role="menu" aria-label="Choose a reaction">${REACTIONS.map(e => `<button role="menuitem" data-act="chat.react" data-id="${x.id}" data-e="${e}" aria-label="React ${e}">${e}</button>`).join('')}</div>` : '';
  return `<div class="msg ${mine ? 'mine' : ''}" id="m-${x.id}">${avatar(x.by, 32)}<div class="bubble-wrap"><div class="bubble">${dm ? '' : mine ? '' : `<b>${esc(firstName(x.by))}</b>`}${quote}${x.text ? `<p>${mentionHtml(x.text)}</p>` : ''}${x.img ? zoomable(x.img, 'Photo sent in chat') : ''}<span class="m-meta">${esc(fmtTime(x.ts))}${mine ? ticks(x) : ''}</span></div>${chipsHtml}${picker}
  <div class="m-actions"><button class="icon-btn sm" data-act="chat.replyto" data-id="${x.id}" aria-label="Reply">${ico('reply', 16)}</button><button class="icon-btn sm" data-act="chat.picker" data-id="${x.id}" aria-label="React">${ico('smile', 16)}</button></div></div></div>`;
}

Views.chat = () => {
  const chans = myChannels(), st = chatStore();
  if (!chans.some(c => c.id === st.ch)) st.ch = 'general';
  const cur = chans.find(c => c.id === st.ch), tab = cur.dm ? 'private' : 'general';
  st.last[tab] = cur.id;
  if (threadOpen()) markRead(cur.id);
  const msgs = chatMsgs(cur.id), shown = chans.filter(c => c.dm === cur.dm);
  const totalUnread = dm => sum(chans.filter(c => c.dm === dm), c => unread(c.id));
  const row = c => { const last = chatMsgs(c.id).at(-1), n = unread(c.id); return `<button class="ch ${c.id === cur.id ? 'on' : ''}" data-act="chat.pick" data-k="${esc(c.id)}" data-name="${esc(c.name.toLowerCase())}">${c.dm ? avatar(c.other, 34) : '<span class="hash">#</span>'}<span class="grow"><b>${esc(c.name)}</b><small class="muted prev">${last ? esc((last.by === S.meId ? 'You: ' : '') + (snippet(last) || '')) : 'No messages yet'}</small></span>${n ? `<b class="pip">${n}</b>` : ''}</button>`; };
  const tabBtn = (k, label, n) => `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? 'on' : ''}" data-act="chat.tab" data-k="${k}">${label}${n ? ` <b class="pip">${n}</b>` : ''}</button>`;
  let body = '', lastDay = '';
  msgs.forEach(x => { const d = isoDay(x.ts); if (d !== lastDay) { body += `<div class="day"><span>${esc(dayLabel(x.ts))}</span></div>`; lastDay = d; } body += msgHtml(x, cur.dm); });
  const replyTo = st.reply && S.messages.find(m => m.id === st.reply && m.ch === cur.id);
  if (!replyTo) st.reply = null;
  const reply = replyTo ? `<div class="reply-bar">${ico('reply', 16)}<span class="grow"><b>Replying to ${esc(replyTo.by === S.meId ? 'yourself' : firstName(replyTo.by))}</b><small class="muted">${esc(snippet(replyTo))}</small></span><button class="icon-btn sm" data-act="chat.reply.cancel" aria-label="Cancel reply">${ico('x', 16)}</button></div>` : '';
  return `${pageHead('Chat', 'General chats for the whole farm, private chats for one person. Reply, react, and see when your message is read.')}
  <div class="chat ${st.pane === 'thread' ? 'show-thread' : ''}"><aside class="chat-list"><div class="seg chat-tabs" role="tablist">${tabBtn('general', 'General', totalUnread(false))}${tabBtn('private', 'Private', totalUnread(true))}</div>${tab === 'private' ? '<input type="search" id="chat-find" class="chat-find" placeholder="Find a person" aria-label="Find a person">' : ''}<div class="ch-list" role="list">${shown.map(row).join('')}</div></aside>
  <section class="chat-main"><header><button class="icon-btn back" data-act="chat.back" aria-label="Back to all chats">${ico('chev', 20)}</button><span class="grow head-text"><b>${cur.dm ? '' : '# '}${esc(cur.name)}</b><span class="muted small">${cur.dm ? `${ico('lock', 12)} Only you and ${esc(cur.name.split(' ')[0])} can read this` : esc(cur.about)}</span></span></header>
  <div class="msgs" id="msgs">${msgs.length ? body : empty('No messages yet', 'Say hello.')}</div>
  <div class="composer-wrap">${reply}<div class="composer"><div id="mention-pop" class="mention-pop" hidden></div><label class="icon-btn attach" aria-label="Attach a photo">${ico('camera', 20)}<input type="file" id="chat-file" accept="image/*" hidden></label><textarea id="chat-input" rows="1" placeholder="Write a message. Type @ to mention someone." aria-label="Message">${esc(st.drafts[cur.id] || '')}</textarea>${btn(ico('send', 18), 'chat.send', {}, 'primary icon-send')}</div><small id="attach-note" class="muted attach-note" hidden></small></div></section></div>`;
};

/* Redraw the chat but keep the scroll position (so a reaction doesn't jump you to the bottom). */
function redrawChat({ keepScroll = true } = {}) {
  const top = $('#msgs')?.scrollTop; render();
  if (keepScroll && top != null && $('#msgs')) $('#msgs').scrollTop = top;
}

Acts['chat.tab'] = d => {
  ui.chat.pane = 'list';
  const st = chatStore(), chans = myChannels(), want = chans.filter(c => (c.dm ? 'private' : 'general') === d.k);
  const target = want.find(c => c.id === st.last[d.k]) || want[0]; if (!target) return;
  st.ch = target.id; st.reply = null; st.picker = null; render();
};
Acts['chat.pick'] = d => { const st = chatStore(); st.ch = d.k; st.pane = 'thread'; st.reply = null; st.picker = null; render(); const box = $('#msgs'); if (box) box.scrollTop = box.scrollHeight; };
Acts['chat.back'] = () => { ui.chat.pane = 'list'; ui.chat.reply = null; ui.chat.picker = null; render(); };
Acts['chat.replyto'] = d => { const st = chatStore(); st.reply = d.id; st.picker = null; render(); $('#chat-input')?.focus(); };
Acts['chat.reply.cancel'] = () => { ui.chat.reply = null; redrawChat(); };
Acts['chat.picker'] = d => { ui.chat.picker = ui.chat.picker === d.id ? null : d.id; redrawChat(); };
Acts['chat.react'] = d => {
  const m = S.messages.find(x => x.id === d.id); if (!m || !canReadChannel(m.ch)) return;
  m.reactions ||= {};
  const had = (m.reactions[d.e] || []).includes(S.meId);
  Object.keys(m.reactions).forEach(e => { m.reactions[e] = m.reactions[e].filter(u => u !== S.meId); if (!m.reactions[e].length) delete m.reactions[e]; });   // one reaction per person, like WhatsApp
  if (!had) (m.reactions[d.e] ||= []).push(S.meId);
  ui.chat.picker = null; save(); redrawChat();
};
Acts['chat.jump'] = d => { const el = document.getElementById('m-' + d.id); if (!el) return; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); };
Acts['chat.info'] = d => {
  const m = S.messages.find(x => x.id === d.id); if (!m) return;
  const to = chanMembers(m.ch).filter(x => x !== m.by), line = (id, t) => `<li>${person(id)}<span class="muted small">${t ? esc(fmtStamp(t)) : '—'}</span></li>`;
  const seen = to.filter(x => m.seen?.[x]), delivered = to.filter(x => !m.seen?.[x] && m.delivered?.[x]), waiting = to.filter(x => !m.seen?.[x] && !m.delivered?.[x]);
  openDrawer('Message info', `<p class="quote">${esc(snippet(m))}</p><p class="muted small">Sent ${esc(fmtStamp(m.ts))}</p>
  <h4 class="sub"><span class="ticks-btn seen">${tickSvg('seen')}</span> Seen by</h4><ul class="who-list">${seen.length ? seen.map(x => line(x, m.seen[x])).join('') : '<li class="muted small">Nobody yet</li>'}</ul>
  <h4 class="sub">Delivered to (not opened yet)</h4><ul class="who-list">${delivered.length ? delivered.map(x => line(x, m.delivered[x])).join('') : '<li class="muted small">Nobody</li>'}</ul>
  ${waiting.length ? `<h4 class="sub">Not delivered yet</h4><ul class="who-list">${waiting.map(x => line(x, '')).join('')}</ul><p class="muted small">They get it as soon as they open the app.</p>` : ''}`);
};

Acts['chat.send'] = async () => {
  const box = $('#chat-input'), file = $('#chat-file')?.files?.[0]; if (!box) return;
  const text = box.value.trim(); if (!text && !file) return;
  const st = chatStore(), ch = st.ch, img = file ? await shrinkImage(file) : null;
  const handles = [...text.matchAll(/@(\w+)/g)].map(x => x[1].toLowerCase()), members = chanMembers(ch);
  const mentions = handles.includes('all') ? members.filter(x => x !== S.meId) : activeUsers().filter(u => handles.includes(u.handle) && members.includes(u.id)).map(u => u.id);
  const original = st.reply && S.messages.find(m => m.id === st.reply && m.ch === ch);
  const msg = { id: uid('c'), ch, by: S.meId, ts: nowIso(), text, mentions, img, replyTo: original?.id || null, reactions: {}, delivered: {}, seen: {} };
  S.messages.push(msg);
  const label = text.slice(0, 60) || 'sent a photo';
  if (isDm(ch)) notify(members, `${firstName(S.meId)}: ${label}`, { view: 'chat', ch });
  else {
    notify(mentions, `${firstName(S.meId)} mentioned you: ${label}`, { view: 'chat', ch });
    if (original && !mentions.includes(original.by)) notify(original.by, `${firstName(S.meId)} replied to you: ${label}`, { view: 'chat', ch });
  }
  st.drafts[ch] = ''; st.reply = null; st.picker = null; markRead(ch); save(); render();
  $('#chat-input')?.focus();
};
document.addEventListener('keydown', e => {
  if (e.target.id !== 'chat-input') return;
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); Acts['chat.send'](); }
  if (e.key === 'Escape' && ui.chat.reply) { ui.chat.reply = null; redrawChat(); }
});
document.addEventListener('change', e => {
  if (e.target.id !== 'chat-file') return;
  const note = $('#attach-note'), f = e.target.files[0]; if (!note) return;
  note.hidden = !f; note.textContent = f ? `📷 Photo ready to send: ${f.name}` : '';
});
document.addEventListener('input', e => {
  if (e.target.id !== 'chat-input') return;
  const box = e.target; chatStore().drafts[ui.chat.ch] = box.value;
  const before = box.value.slice(0, box.selectionStart), m = before.match(/@(\w*)$/), pop = $('#mention-pop');
  if (!m) { pop.hidden = true; return; }
  const ids = chanMembers(ui.chat.ch);
  const opts = [{ h: 'all', n: 'Everyone in this chat' }, ...activeUsers().filter(u => ids.includes(u.id) && u.id !== S.meId).map(u => ({ h: u.handle, n: u.name }))].filter(o => o.h.startsWith(m[1].toLowerCase()));
  pop.hidden = !opts.length;
  pop.innerHTML = opts.map(o => `<button type="button" data-act="chat.mention" data-h="${esc(o.h)}"><b>@${esc(o.h)}</b> <small class="muted">${esc(o.n)}</small></button>`).join('');
});
Acts['chat.mention'] = d => {
  const box = $('#chat-input'), pos = box.selectionStart, before = box.value.slice(0, pos).replace(/@(\w*)$/, `@${d.h} `);
  box.value = before + box.value.slice(pos); chatStore().drafts[ui.chat.ch] = box.value; box.focus(); box.setSelectionRange(before.length, before.length); $('#mention-pop').hidden = true;
};

/* On a phone there is no hover: tap a message to show its Reply and React buttons. */
document.addEventListener('click', e => {
  const b = e.target.closest('.bubble'); if (!b || e.target.closest('button, a, img')) return;
  const m = b.closest('.msg'), was = m.classList.contains('open');
  $$('.msg.open').forEach(x => x.classList.remove('open')); if (!was) m.classList.add('open');
});

/* "Find a person" filters the private list as you type, without redrawing the screen. */
document.addEventListener('input', e => {
  if (e.target.id !== 'chat-find') return;
  const q = e.target.value.trim().toLowerCase();
  $$('.ch-list .ch').forEach(b => { b.hidden = !!q && !b.dataset.name.includes(q); });
});
