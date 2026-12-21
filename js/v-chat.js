'use strict';
/* Chat: two tabs. "General" holds the whole-farm channel and team channels; "Private" holds one-to-one chats.
   Every message can be replied to and reacted to. Ticks on your own messages show if it was sent, delivered or seen.
   A private chat is only visible to the two people in it. Type @ to mention someone. */

const REACTIONS = ['👍', '❤️', '😂', '🙏', '✅', '👀'];
const isDm = id => id.startsWith('dm:');
/* Phones show the chat list and the open conversation as two separate screens (like WhatsApp). */
const isPhone = () => window.matchMedia('(max-width: 900px)').matches;
const threadOpen = () => !isPhone() || ui.chat.pane === 'thread';
const dmId = (a, b) => 'dm:' + [a, b].sort().join('+');

/* The one place that answers "who is in this chat?" (used for ticks and @mentions). Same rule as the database's app.channel_people. */
function chanMembers(id) {
  if (isDm(id)) return id.slice(3).split('+').filter(x => userById(x)?.status === 'active');
  const c = S.channels.find(x => x.id === id);
  if (c?.kind === 'everyone') return activeUsers().map(u => u.id);
  const ids = S.channelMembers.filter(m => m.channel_id === id).map(m => m.user_id);
  return activeUsers().map(u => u.id).filter(x => ids.includes(x));
}
/* The database only sends group chats this person is in; private chats are listed for every other active person. */
function myChannels() {
  const m = me();
  const chans = S.channels.filter(c => c.kind !== 'dm').sort((a, b) => (a.kind === 'everyone' ? -1 : b.kind === 'everyone' ? 1 : a.name.localeCompare(b.name)))
    .map(c => ({ id: c.id, name: c.name, about: c.about || (c.kind === 'everyone' ? 'Everyone on the farm' : ''), dm: false }));
  const dms = activeUsers().filter(u => u.id !== m.id).map(u => ({ id: dmId(m.id, u.id), name: u.name, about: 'Private', dm: true, other: u.id }));
  return [...chans, ...dms];
}
const chatMsgs = id => S.messages.filter(x => x.ch === id).sort((a, b) => a.ts.localeCompare(b.ts));
const unread = id => S.messages.filter(x => x.ch === id && x.by !== S.meId && !x.seen[S.meId]).length;

/* Opening a chat tells the database you have seen its messages (blue ticks for the sender). */
function markRead(id) {
  if (!unread(id)) return;
  S.messages.forEach(x => { if (x.ch === id && x.by !== S.meId) x.seen[S.meId] ||= nowIso(); });   // show it at once; the database confirms
  sb.rpc('mark_seen', { p_channel: id }).then(({ error }) => { if (error) toast(plainError(error), 'bad'); });
}
/* Having the app open means messages reached you ("delivered", two grey ticks), even before you open the chat. */
function markDelivered() {
  sb.rpc('mark_delivered').then(({ error }) => { if (error) console.warn('mark_delivered:', error.message); });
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
const snippet = m => (m.text ? m.text.slice(0, 70) : m.img ? 'Photo' : m.voice ? 'Voice note' : '');
const dayLabel = iso => { const d = isoDay(iso); return d === today() ? 'Today' : d === addDays(today(), -1) ? 'Yesterday' : fmtDay(d); };
const chatStore = () => { ui.chat.drafts ||= {}; ui.chat.last ||= {}; return ui.chat; };

function msgHtml(x, dm) {
  const mine = x.by === S.meId, orig = x.replyTo && S.messages.find(o => o.id === x.replyTo);
  const quote = orig ? `<button class="quote-ref" data-act="chat.jump" data-id="${orig.id}"><b>${esc(orig.by === S.meId ? 'You' : firstName(orig.by))}</b><span>${esc(snippet(orig))}</span></button>` : '';
  const reacts = Object.entries(x.reactions || {}).filter(([, who]) => who.length);
  const chipsHtml = reacts.length ? `<div class="reacts">${reacts.map(([e, who]) => `<button class="react ${who.includes(S.meId) ? 'mine' : ''}" data-act="chat.react" data-id="${x.id}" data-e="${e}" title="${esc(who.map(firstName).join(', '))}">${e}${who.length > 1 ? `<small>${who.length}</small>` : ''}</button>`).join('')}</div>` : '';
  const picker = ui.chat.picker === x.id ? `<div class="picker" role="menu" aria-label="Choose a reaction">${REACTIONS.map(e => `<button role="menuitem" data-act="chat.react" data-id="${x.id}" data-e="${e}" aria-label="React ${e}">${e}</button>`).join('')}</div>` : '';
  return `<div class="msg ${mine ? 'mine' : ''}" id="m-${x.id}">${avatar(x.by, 32)}<div class="bubble-wrap"><div class="bubble">${dm ? '' : mine ? '' : `<b>${esc(firstName(x.by))}</b>`}${quote}${x.text ? `<p>${mentionHtml(x.text)}</p>` : ''}${x.img ? zoomable(x.img, 'Photo sent in chat') : ''}${x.voice ? `<audio class="m-voice" controls preload="none" src="${esc(x.voice)}" aria-label="Voice note"></audio>` : ''}<span class="m-meta">${esc(fmtTime(x.ts))}${mine ? ticks(x) : ''}</span></div>${chipsHtml}${picker}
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
  /* Messages kept on this phone with no signal show at the end, marked as waiting. */
  const waiting = Outbox.list().filter(i => i.fn === 'send_message' && i.args.p_channel === cur.id);
  body += waiting.map(i => `<div class="msg mine waiting">${avatar(S.meId, 32)}<div class="bubble-wrap"><div class="bubble">${i.args.p_body ? `<p>${mentionHtml(i.args.p_body)}</p>` : ''}${i.files.p_image?.list.length ? `<p class="muted small">${ico('camera', 14)} Photo</p>` : i.files.p_voice?.list.length ? `<p class="muted small">${ico('mic', 14)} Voice note</p>` : ''}</div>
    <small class="meta">${ico('clock', 13)} ${i.problem ? `Not sent: ${esc(i.problem)}` : 'Waiting for signal'}</small></div></div>`).join('');
  const replyTo = st.reply && S.messages.find(m => m.id === st.reply && m.ch === cur.id);
  if (!replyTo) st.reply = null;
  const reply = replyTo ? `<div class="reply-bar">${ico('reply', 16)}<span class="grow"><b>Replying to ${esc(replyTo.by === S.meId ? 'yourself' : firstName(replyTo.by))}</b><small class="muted">${esc(snippet(replyTo))}</small></span><button class="icon-btn sm" data-act="chat.reply.cancel" aria-label="Cancel reply">${ico('x', 16)}</button></div>` : '';
  return `${pageHead('Chat', 'General chats for the whole farm, private chats for one person. Reply, react, and see when your message is read.')}
  <div class="chat ${st.pane === 'thread' ? 'show-thread' : ''}"><aside class="chat-list"><div class="seg chat-tabs" role="tablist">${tabBtn('general', 'General', totalUnread(false))}${tabBtn('private', 'Private', totalUnread(true))}</div>${tab === 'private' ? '<input type="search" id="chat-find" class="chat-find" placeholder="Find a person" aria-label="Find a person">' : ''}<div class="ch-list" role="list">${shown.map(row).join('')}</div></aside>
  <section class="chat-main"><header><button class="icon-btn back" data-act="chat.back" aria-label="Back to all chats">${ico('chev', 20)}</button><span class="grow head-text"><b>${cur.dm ? '' : '# '}${esc(cur.name)}</b><span class="muted small">${cur.dm ? `${ico('lock', 12)} Only you and ${esc(cur.name.split(' ')[0])} can read this` : esc(cur.about)}</span></span></header>
  <div class="msgs" id="msgs">${body || empty('No messages yet', 'Say hello.')}</div>
  <div class="composer-wrap">${reply}<div class="composer"><div id="mention-pop" class="mention-pop" hidden></div><button class="icon-btn attach" data-act="chat.voice" aria-label="Record a voice note">${ico('mic', 20)}</button><label class="icon-btn attach" aria-label="Attach photos">${ico('camera', 20)}<input type="file" id="chat-file" accept="image/*" multiple hidden></label><textarea id="chat-input" rows="1" placeholder="Write a message. Type @ to mention someone." aria-label="Message">${esc(st.drafts[cur.id] || '')}</textarea>${btn(ico('send', 18), 'chat.send', {}, 'primary icon-send')}</div><small id="attach-note" class="muted attach-note" hidden></small></div></section></div>`;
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
Acts['chat.react'] = async d => {
  ui.chat.picker = null;
  const { error } = await sb.rpc('react_to_message', { p_message: d.id, p_emoji: d.e });   // tapping your own reaction again removes it
  if (error) { toast(plainError(error), 'bad'); return; }
  await reload(); redrawChat();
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

let sending = false;
/* A voice note is its own message, like a photo. It uses the same recorder as the forms. */
Acts['chat.voice'] = () => {
  const st = chatStore(), ch = st.ch, reply = st.reply && S.messages.find(m => m.id === st.reply && m.ch === ch);
  openModal({ title: 'Voice note', submit: 'Send', body: voiceField('voice', 'Record, listen, then send'),
    onSubmit: async (f, files) => {
      if (!files.voice?.length) { toast('Record something first.', 'bad'); return false; }
      const r = await record('send_message', { p_channel: ch, p_body: '', p_reply_to: reply?.id || null },
        { files: { p_voice: { area: 'voice', list: files.voice, one: true } }, label: 'Message: a voice note', ok: 'Voice note sent.' });
      if (!r.ok) return false;
      st.reply = null;
    } });
};
Acts['chat.send'] = async () => {
  const box = $('#chat-input'), files = [...($('#chat-file')?.files || [])].slice(0, MAX_FILES); if (!box || sending) return;
  const text = box.value.trim(); if (!text && !files.length) return;
  const st = chatStore(), ch = st.ch, reply = st.reply && S.messages.find(m => m.id === st.reply && m.ch === ch);
  sending = true;
  try {
    /* Like other chat apps: each photo is its own message, and the text and reply go with the first one.
       With no signal, messages wait on this phone and are sent in order when it is back online. */
    const sends = files.length ? files.map((f, i) => ({ body: i ? '' : text, file: f, reply: i ? null : reply?.id || null })) : [{ body: text, file: null, reply: reply?.id || null }];
    let queued = 0;
    for (const [i, m] of sends.entries()) {
      const r = await record('send_message', { p_channel: ch, p_body: m.body, p_reply_to: m.reply },
        { files: { p_image: { area: 'chat', list: m.file ? [m.file] : [], one: true } }, label: `Message: ${m.body ? m.body.slice(0, 40) : 'a photo'}`, quiet: true });
      if (!r.ok) { if (i) { await reload(); render(); } return; }
      if (r.queued) queued++;
    }
    if (queued) toast(`No signal. ${queued > 1 ? `${queued} messages are` : 'Your message is'} kept on this phone and will be sent when you are back online.`, 'ok');
    st.drafts[ch] = ''; st.reply = null; st.picker = null;
    await reload(); render();
    $('#chat-input')?.focus();
  } finally { sending = false; }
};
document.addEventListener('keydown', e => {
  if (e.target.id !== 'chat-input') return;
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); Acts['chat.send'](); }
  if (e.key === 'Escape' && ui.chat.reply) { ui.chat.reply = null; redrawChat(); }
});
document.addEventListener('change', e => {
  if (e.target.id !== 'chat-file') return;
  const note = $('#attach-note'), n = e.target.files.length; if (!note) return;
  if (n > MAX_FILES) toast(`Only the first ${MAX_FILES} photos will be sent.`, 'bad');
  note.hidden = !n; note.textContent = n > 1 ? `📷 ${Math.min(n, MAX_FILES)} photos ready to send` : n ? `📷 Photo ready to send: ${e.target.files[0].name}` : '';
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
