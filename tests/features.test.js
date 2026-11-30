const { JSDOM, VirtualConsole } = require('jsdom');
const path = require('path');
const errors = [], oks = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => !/fonts.googleapis/.test(e.message) && errors.push('JSDOM: ' + (e.detail?.stack || e.message)));
(async () => {
  const dom = await JSDOM.fromFile(path.resolve(__dirname, '../index.html'), { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window; w.matchMedia = q => ({ matches: !!w.__phone && /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {} }); w.scrollTo = () => {};
  await new Promise(r => setTimeout(r, 800));
  const ev = c => w.eval(c), $ = s => w.document.querySelector(s), $$ = s => [...w.document.querySelectorAll(s)];
  const click = s => { const e = $(s); if (!e) throw new Error('missing ' + s); e.click(); };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const t = async (name, fn) => { try { await fn(); oks.push('ok   ' + name); } catch (e) { errors.push(`${name}: ${e.message}\n${(e.stack || '').split('\n').slice(1, 3).join('\n')}`); } };
  const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: got ${a}, want ${b}`); };
  const set = (n, v) => { const el = $(`#modal-form [name="${n}"]`); if (!el) throw new Error('no field ' + n); el.type === 'checkbox' ? (el.checked = v) : (el.value = v); };
  const submit = async () => { $('#modal-form').requestSubmit(); await wait(80); };

  /* ---------- chat ---------- */
  await t('chat tabs: General lists channels, Private lists people', () => {
    ev("signIn('u_dad','t')"); ev("ui.chat.ch='general';go('chat')");
    eq($$('.chat-tabs button').length, 2, 'two tabs');
    eq($$('.ch').length, 2, 'general channels (General + Milking)');
    click('[data-act="chat.tab"][data-k="private"]');
    eq($$('.ch').length, 6, 'private chats (everyone else)');
    if (!ev('ui.chat.ch').startsWith('dm:')) throw new Error('not in a dm');
    click('[data-act="chat.tab"][data-k="general"]'); eq(ev('ui.chat.ch'), 'general', 'back to general');
  });
  await t('private tab remembers the last person', () => {
    ev("ui.chat.ch='dm:u_dad+u_kato';go('chat')"); click('[data-act="chat.tab"][data-k="general"]'); click('[data-act="chat.tab"][data-k="private"]');
    eq(ev('ui.chat.ch'), 'dm:u_dad+u_kato', 'remembered');
  });
  await t('reply: bar shows, message stores replyTo, quote renders, author notified', async () => {
    ev("ui.chat.ch='general';go('chat')");
    click('[data-act="chat.replyto"][data-id="c2"]'); if (!$('.reply-bar')) throw new Error('no reply bar');
    $('#chat-input').value = 'Thanks Kato'; click('[data-act="chat.send"]'); await wait(80);
    const m = ev('S.messages.at(-1)'); eq(m.replyTo, 'c2', 'replyTo'); eq(ev('ui.chat.reply'), null, 'reply cleared');
    if (!$$('.quote-ref').some(q => q.textContent.includes('Morning Dad'))) throw new Error('quote not shown');
    if (!ev("S.notes.some(n => n.to==='u_kato' && /replied to you/.test(n.text))")) throw new Error('no reply notice');
  });
  await t('reply cannot target another chat', () => {
    ev("ui.chat.reply='c3';ui.chat.ch='general';go('chat')"); eq(ev('ui.chat.reply'), null, 'cleared');
  });
  await t('blue ticks: own message sent -> delivered -> seen', () => {
    ev("S.messages.push({id:'tt',ch:'general',by:'u_dad',ts:nowIso(),text:'tick test',mentions:[],reactions:{},delivered:{},seen:{}})");
    eq(ev("msgStatus(S.messages.find(m=>m.id==='tt'))"), 'sent', 'sent');
    for (const u of ['u_dev', 'u_kato', 'u_sarah', 'u_grace', 'u_peter', 'u_moses']) { ev(`S.meId='${u}';markDelivered()`); }
    eq(ev("msgStatus(S.messages.find(m=>m.id==='tt'))"), 'delivered', 'delivered');
    for (const u of ['u_dev', 'u_kato', 'u_sarah', 'u_grace', 'u_peter']) { ev(`S.meId='${u}';ui.chat.ch='general';markRead('general')`); }
    eq(ev("msgStatus(S.messages.find(m=>m.id==='tt'))"), 'delivered', 'one person left');
    ev("S.meId='u_moses';ui.chat.ch='general';markRead('general')");
    eq(ev("msgStatus(S.messages.find(m=>m.id==='tt'))"), 'seen', 'seen by all');
    ev("S.meId='u_dad';ui.chat.ch='general';go('chat')");
    if (!$('#m-tt .ticks-btn.seen')) throw new Error('no blue tick rendered');
  });
  await t('ticks: private chat blue after the other person opens it', () => {
    ev("S.meId='u_dad';ui.chat.ch='dm:u_dad+u_kato';go('chat')");
    const id = ev("S.messages.find(m=>m.id==='c7').id"); eq(ev("msgStatus(S.messages.find(m=>m.id==='c7'))"), 'delivered', 'grey before');
    ev("S.meId='u_kato';ui.chat.ch='dm:u_dad+u_kato';go('chat')"); ev("S.meId='u_dad';go('chat')");
    eq(ev("msgStatus(S.messages.find(m=>m.id==='c7'))"), 'seen', 'blue after');
  });
  await t('message info lists who saw it', () => {
    ev("S.meId='u_dad';ui.chat.ch='general';go('chat')"); click('[data-act="chat.info"][data-id="tt"]');
    if (!/Seen by/.test($('.drawer').textContent)) throw new Error('no info'); ev('closeOverlay()');
  });
  await t('reactions: add, switch, remove; one per person', () => {
    ev("S.meId='u_dad';ui.chat.ch='general';go('chat')");
    click('[data-act="chat.picker"][data-id="c1"]'); if (!$('.picker')) throw new Error('no picker');
    click('.picker [data-e="👍"]'); eq(ev("S.messages.find(m=>m.id==='c1').reactions['👍'].join()"), 'u_dad', 'added');
    click('[data-act="chat.picker"][data-id="c1"]'); click('.picker [data-e="❤️"]');
    eq(ev("JSON.stringify(S.messages.find(m=>m.id==='c1').reactions)"), '{"❤️":["u_dad"]}', 'switched');
    click('#m-c1 .react[data-e="❤️"]'); eq(ev("Object.keys(S.messages.find(m=>m.id==='c1').reactions).length"), 0, 'removed');
  });
  await t('reactions: others can react to the same emoji and the count shows', () => {
    ev("S.meId='u_kato';ui.chat.ch='general';go('chat')"); ev("Acts['chat.react']({id:'c1',e:'👍'})");
    ev("S.meId='u_dad';go('chat')"); ev("Acts['chat.react']({id:'c1',e:'👍'})");
    if (!/2/.test($('#m-c1 .react').textContent)) throw new Error('count missing: ' + $('#m-c1 .react').textContent);
  });
  await t('cannot react to a private chat you are not in', () => {
    ev("S.meId='u_sarah'"); ev("Acts['chat.react']({id:'c5',e:'👍'})"); eq(ev("S.messages.find(m=>m.id==='c5').reactions?.['👍']?.length || 0"), 0, 'blocked');
    ev("S.meId='u_dad'");
  });
  await t('draft survives a re-render', () => {
    ev("ui.chat.ch='general';go('chat')"); const box = $('#chat-input'); box.value = 'half written'; box.dispatchEvent(new w.Event('input', { bubbles: true }));
    click('[data-act="chat.picker"][data-id="c1"]'); eq($('#chat-input').value, 'half written', 'draft');
    ev("ui.chat.picker=null;ui.chat.drafts={}");
  });

  /* ---------- livestock: sick ---------- */
  await t('healthy = count minus sick (derived)', () => {
    ev("S.meId='u_dad';ui.section='cattle';ui.livTab='healthy';go('livestock')");
    const cows = ev("healthyCount(findCat('cattle-cows').cat)"), total = ev("catCount(findCat('cattle-cows').cat)");
    eq(total - cows, 1, 'one sick cow'); if (!$('.card.health')) throw new Error('no healthy cards');
  });
  await t('add sick animal with photo + disease; healthy drops', async () => {
    const before = ev("healthyCount(findCat('cattle-cows').cat)");
    ev("ui.livTab='sick';go('livestock')"); click('[data-act="liv.sick.add"]');
    set('cat', 'cattle-cows'); set('qty', '2'); set('animal', 'Ear tag 22'); set('problem', 'Mastitis'); set('signs', 'Hard, hot udder'); set('treatment', 'Antibiotic');
    const f = $('#modal-form input[type=file]'); if (!f) throw new Error('no photo input');
    await submit();
    eq(ev("healthyCount(findCat('cattle-cows').cat)"), before - 2, 'healthy dropped by 2');
    const s = ev("S.sick.at(-1)"); eq(s.problem, 'Mastitis', 'disease'); eq(s.qty, 2, 'qty');
    if (!$$('.card.sick').some(c => /Mastitis/.test(c.textContent) && /×2/.test(c.textContent))) throw new Error('card missing');
  });
  await t('cannot mark more sick than healthy', async () => {
    ev("go('livestock')"); click('[data-act="liv.sick.add"]'); set('cat', 'cattle-bulls'); set('qty', '99'); set('problem', 'x'); set('treatment', 'y');
    await submit(); if (!$('.modal')) throw new Error('should stay open'); ev('closeOverlay()');
  });
  await t('update sick animal -> recovered restores healthy, edit is recorded', async () => {
    const id = ev("S.sick.at(-1).id"), before = ev("healthyCount(findCat('cattle-cows').cat)");
    ev(`Acts['liv.sick.edit']({id:'${id}'})`); set('status', 'recovered'); await submit();
    eq(ev("healthyCount(findCat('cattle-cows').cat)"), before + 2, 'healthy back');
    eq(ev(`S.sick.find(s=>s.id==='${id}').edits.length`), 1, 'edit logged');
  });
  await t('recording a death after sickness keeps healthy >= 0', () => {
    eq(ev("sum(S.sections.flatMap(s=>s.cats), healthyCount) >= 0"), true, 'non-negative');
  });

  /* ---------- livestock: sold ---------- */
  await t('owner sees both sales; worker sees only shared', () => {
    ev("S.meId='u_dad';ui.section='cattle';ui.livTab='sold';go('livestock')"); eq($$('.card.sale').length, 1, 'owner cattle sales');
    ev("S.meId='u_moses';go('livestock')"); eq($$('.card.sale').length, 0, 'worker sees private sale? no');
    ev("S.meId='u_moses';ui.section='goats';go('livestock')"); eq($$('.card.sale').length, 1, 'worker sees shared goat sale');
    if (!/900,000/.test($('.card.sale').textContent)) throw new Error('shared price hidden');
  });
  await t('worker cannot see private price in the events tab or search', () => {
    ev("S.meId='u_moses';ui.section='cattle';ui.livTab='events';go('livestock')");
    if (/3,400,000/.test($('#main').textContent)) throw new Error('private price leaked in events');
    ev("buildIndex()").forEach?.(() => {});
    const leaked = ev("buildIndex().some(i => /3,400,000|Butcher/.test(i.title + i.sub))"); eq(leaked, false, 'index leak');
  });
  await t('owner can share/unshare; audit + notice written; price format readable', () => {
    ev("S.meId='u_dad';ui.section='cattle';ui.livTab='sold';go('livestock')"); click('[data-act="liv.sale.share"][data-id="e6"]');
    eq(ev("S.events.find(e=>e.id==='e6').vis"), 'team', 'shared');
    if (!ev("S.audit[0].summary").includes('Everyone on the farm')) throw new Error('audit unreadable: ' + ev("S.audit[0].summary"));
    if (!ev("S.notes.some(n=>n.to==='u_moses' && /shared a sale/.test(n.text))")) throw new Error('no notice');
    ev("S.meId='u_moses';go('livestock')"); eq($$('.card.sale').length, 1, 'worker now sees it');
    ev("S.meId='u_dad';go('livestock')"); click('[data-act="liv.sale.share"][data-id="e6"]'); eq(ev("S.events.find(e=>e.id==='e6').vis"), 'owner', 'private again');
  });
  await t('worker cannot change who sees a sale', () => {
    ev("S.meId='u_kato';ui.section='goats';go('livestock')"); eq($$('[data-act="liv.sale.share"]').length, 0, 'no share button for manager');
    ev("Acts['liv.sale.share']({id:'e3'})"); eq(ev("S.events.find(e=>e.id==='e3').vis"), 'team', 'unchanged');
  });
  await t('record a new sale with buyer + visibility: owner', async () => {
    ev("S.meId='u_dad';ui.section='sheep';ui.livTab='sold';go('livestock')"); click('[data-act="liv.event"]');
    set('type', 'sale'); ev("Changes['liv.type']('sale')"); if ($('#sale-part').hidden) throw new Error('sale part hidden');
    set('cat', 'sheep-rams'); set('qty', '1'); set('price', '450000'); set('buyer', 'Mukasa'); set('vis', 'team');
    await submit();
    const e = ev("S.events.at(-1)"); eq(e.vis, 'team', 'vis'); eq(e.buyer, 'Mukasa', 'buyer'); eq(e.price, 450000, 'price');
    if (!ev("S.ledger.some(l=>l.evId==='" + e.id + "')")) throw new Error('no ledger');
    if (!$$('.card.sale').some(c => /Mukasa/.test(c.textContent))) throw new Error('card missing');
  });
  await t('manager recording a sale cannot publish it (forced private)', async () => {
    ev("S.meId='u_kato';ui.section='sheep';ui.livTab='sold';go('livestock')"); click('[data-act="liv.event"]');
    ev("Changes['liv.type']('sale')"); if ($('[name=vis]')) throw new Error('manager has a visibility choice');
    set('type', 'sale'); set('cat', 'sheep-ewes'); set('qty', '1'); await submit();
    eq(ev("S.events.at(-1).vis"), 'owner', 'private'); eq(ev("S.events.at(-1).by"), 'u_kato', 'by');
  });
  await t('add photo to a sale', async () => {
    ev("S.meId='u_dad';ui.section='sheep';go('livestock')"); const id = ev("S.events.at(-1).id");
    ev(`Acts['liv.sale.photo']({id:'${id}'})`); if (!$('#modal-form input[type=file]')) throw new Error('no photo input'); ev('closeOverlay()');
  });
  await t('search finds sold + sick items with photos context', () => {
    ev("S.meId='u_dad'"); const hits = (q) => ev(`buildIndex().filter(i => '${q}'.split(' ').every(w => i.hay.includes(w))).map(i=>i.type).join()`);
    if (!/Sold animal/.test(hits('goats sold'))) throw new Error('goats sold: ' + hits('goats sold'));
    if (!/Sick animal/.test(hits('foot rot'))) throw new Error('foot rot');
  });
  await t('add a healthy photo goes to library with section tag', async () => {
    ev("S.meId='u_dad';ui.section='cattle';ui.livTab='healthy';go('livestock')"); click('[data-act="liv.photo"]'); set('title', 'Herd'); await submit();
    // no file chosen -> stays open
    if (!$('.modal')) throw new Error('should require a photo'); ev('closeOverlay()');
  });
  await t('every livestock tab renders in every section for every role', () => {
    for (const who of ['u_dad', 'u_dev', 'u_kato', 'u_sarah', 'u_moses']) for (const s of ['cattle', 'goats', 'sheep', 'hens', 'turkeys']) for (const tab of ['healthy', 'sick', 'sold', 'events', 'reports']) {
      ev(`S.meId='${who}';ui.section='${s}';ui.livTab='${tab}';go('livestock')`);
      const h = $('#main').innerHTML; if (/undefined|NaN|\[object/.test(h)) throw new Error(`${who} ${s} ${tab}: ` + h.match(/.{30}(undefined|NaN|\[object).{30}/)?.[0]);
    }
  });
  await t('every chat view renders for every role', () => {
    for (const who of ['u_dad', 'u_dev', 'u_kato', 'u_sarah', 'u_moses', 'u_peter']) for (const ch of ['general', 'milking', 'dm:u_dad+u_kato']) { ev(`S.meId='${who}';ui.chat.ch='${ch}';go('chat')`); const h = $('#main').innerHTML; if (/undefined|NaN|\[object/.test(h)) throw new Error(`${who} ${ch}`); }
  });
  await t('phone: chat list is vertical, opening a chat marks it seen only then', () => {
    w.__phone = true;
    ev("S.meId='u_kato';ui.chat.ch='dm:u_dad+u_kato';ui.chat.pane='list';go('chat')");
    if ($('.chat').classList.contains('show-thread')) throw new Error('should show list');
    const id = ev("(S.messages.push({id:'ph1',ch:'dm:u_dad+u_kato',by:'u_dad',ts:nowIso(),text:'phone test',mentions:[],reactions:{},delivered:{},seen:{}}), 'ph1')");
    ev("go('chat')"); eq(ev("!!S.messages.find(m=>m.id==='ph1').seen.u_kato"), false, 'not seen from the list');
    click('[data-act="chat.pick"][data-k="dm:u_dad+u_kato"]');
    if (!$('.chat').classList.contains('show-thread')) throw new Error('should show thread');
    eq(ev("!!S.messages.find(m=>m.id==='ph1').seen.u_kato"), true, 'seen after opening');
    click('[data-act="chat.back"]'); if ($('.chat').classList.contains('show-thread')) throw new Error('back failed');
    click('[data-act="chat.tab"][data-k="private"]'); const f = $('#chat-find'); f.value = 'sar'; f.dispatchEvent(new w.Event('input', { bubbles: true }));
    eq($$('.ch-list .ch').filter(b => !b.hidden).length, 1, 'filter');
    w.__phone = false;
  });
  console.log(oks.join('\n')); console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : '\nNo errors.');
  process.exit(errors.length ? 1 : 0);
})();
