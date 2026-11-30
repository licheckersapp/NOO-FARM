const { JSDOM, VirtualConsole } = require('jsdom');
const path = require('path');
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => !/fonts.googleapis/.test(e.message) && errors.push('JSDOM: ' + (e.detail?.stack || e.message)));
vc.on('error', e => errors.push('console.error: ' + e));

(async () => {
  const dom = await JSDOM.fromFile(path.resolve(__dirname, '../index.html'), { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.matchMedia = q => ({ matches: !!w.__phone && /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  await new Promise(r => setTimeout(r, 800));
  console.log('LOAD ERRORS:', errors.join('\n'));
  w.scrollTo = () => {};
  const ev = code => w.eval(code);
  const click = sel => { const el = w.document.querySelector(sel); if (!el) throw new Error('missing ' + sel); el.click(); };
  const step = (name, fn) => { try { fn(); } catch (e) { errors.push(`${name}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); } };
  const views = ['home', 'livestock', 'health', 'production', 'money', 'people', 'tasks', 'equipment', 'library', 'chat', 'audit'];

  step('login screen', () => { if (!w.document.querySelector('.login')) throw new Error('no login'); });
  // login failure & flows
  step('signin bad email', () => { const f = w.document.querySelector('[data-auth=signin]'); f.elements.email.value = 'nobody@x.com'; f.elements.password.value = 'abc'; f.requestSubmit(); if (!w.document.querySelector('.form-error')) throw new Error('no error shown'); });
  step('signup/verify', () => { click('[data-act="auth.step"][data-k="signup"]'); const f = w.document.querySelector('[data-auth=signup]'); f.elements.name.value = 'Kato'; f.elements.email.value = 'kato@noo.farm'; f.elements.password.value = 'longenough1'; f.requestSubmit(); const v = w.document.querySelector('[data-auth=verify]'); if (!v) throw new Error('no verify'); v.elements.code.value = '123456'; v.requestSubmit(); if (!ev('ui.authed')) throw new Error('not authed'); });
  step('signout', () => { ev("Acts['app.signout']()"); if (ev('ui.authed')) throw new Error('still authed'); });
  step('forgot flow', () => { click('[data-act="auth.step"][data-k="forgot"]'); const f = w.document.querySelector('[data-auth=forgot]'); f.elements.email.value = 'x@y.z'; f.requestSubmit(); click('[data-act="auth.step"][data-k="reset"]'); const r = w.document.querySelector('[data-auth=reset]'); r.elements.password.value = 'abcdefgh'; r.elements.again.value = 'abcdefgh'; r.requestSubmit(); });

  for (const who of ['u_dad', 'u_dev', 'u_kato', 'u_sarah', 'u_moses']) {
    step('signin ' + who, () => { ev(`signIn('${who}','test')`); });
    for (const v of views) {
      step(`${who} view ${v}`, () => {
        ev(`go('${v}')`);
        const html = w.document.querySelector('#main').innerHTML;
        if (!html || html.includes('undefined') || html.includes('[object Object]') || html.includes('NaN')) throw new Error(`bad html (${html.includes('undefined') ? 'undefined' : html.includes('NaN') ? 'NaN' : html.includes('[object') ? 'object' : 'empty'}): ` + html.match(/.{40}(undefined|NaN|\[object Object\]).{40}/)?.[0]);
      });
    }
  }

  // sub-tabs as owner
  ev("signIn('u_dad','test')");
  step('livestock tabs', () => { for (const s of ['cattle', 'goats', 'sheep', 'hens', 'turkeys']) for (const t of ['events', 'sick', 'reports']) { ev(`ui.section='${s}';ui.livTab='${t}';go('livestock')`); } });
  step('production tabs', () => { for (const t of ['milk', 'land', 'calc']) ev(`ui.prodTab='${t}';go('production')`); const t = w.document.querySelector('[data-o=month]').textContent; if (!t.includes('UGX')) throw new Error('calc not computed'); const milkRow = w.document.querySelector('#calc tbody tr'); if (!/UGX 24,000/.test(milkRow.querySelector('[data-o=day]').textContent)) throw new Error('milk 30x800 !=24000: ' + milkRow.querySelector('[data-o=day]').textContent); });
  step('people tabs', () => { for (const t of ['team', 'pay', 'access']) ev(`ui.peopleTab='${t}';go('people')`); });
  step('health months', () => { ev("go('health')"); click('[data-act="cal.move"][data-k="1"]'); click('[data-act="cal.move"][data-k="-1"]'); });
  step('finance filters', () => { ev("go('money')"); for (const p of ['week', 'month', 'year', 'all']) { ev(`ui.fin.period='${p}';render()`); } ev("ui.fin={period:'all',cat:'Medicine',type:'out',status:'all'};render()"); ev("ui.fin={period:'month',cat:'all',type:'all',status:'all'};render()"); });

  // drawers/modals
  step('open drawers', () => {
    ev("openFinance(S.ledger[0].id)"); ev("openPayment(S.payments[0].id)"); ev("openTask('t1')"); ev("openTask('t4')"); ev("openItem(S.inventory[1].id)"); ev("openDoc('d3')"); ev("openPerson('u_joel')"); ev("openPerson('u_kato')"); ev("openAccess('u_kato')");
    ev("Acts['app.bell']()"); ev("Acts['app.more']()"); ev("Acts['app.me']()");
  });
  step('modals render', () => {
    for (const a of ['liv.sec.add', 'liv.event', 'liv.sick.add', 'liv.report', 'health.add', 'milk.add', 'calc.product', 'plot.add', 'fin.add', 'ppl.add', 'pay.add', 'task.add', 'inv.add', 'inv.check', 'doc.add']) {
      ev(`ui.section='cattle';Acts['${a}']({})`); if (!w.document.querySelector('.modal')) throw new Error('no modal for ' + a); ev('closeOverlay()');
    }
    ev("Acts['liv.event.edit']({id:'e1'})"); ev('closeOverlay()'); ev("Acts['health.edit']({id:'h1'})"); ev('closeOverlay()'); ev("Acts['health.done']({id:'h1'})"); ev('closeOverlay()');
    ev("Acts['fin.edit']({id:S.ledger[0].id})"); ev('closeOverlay()'); ev("Acts['pay.edit']({id:S.payments[0].id})"); ev('closeOverlay()'); ev("Acts['task.edit']({id:'t3'})"); ev('closeOverlay()'); ev("Acts['inv.edit']({id:S.inventory[0].id})"); ev('closeOverlay()');
  });

  const submit = async () => { const f = w.document.querySelector('#modal-form'); if (!f) throw new Error('no form'); f.requestSubmit(); await new Promise(r => setTimeout(r, 60)); };
  const set = (name, v) => { const el = w.document.querySelector(`#modal-form [name="${name}"]`); if (!el) throw new Error('no field ' + name); if (el.type === 'checkbox') el.checked = v; else el.value = v; };

  // end-to-end flows
  const flows = [];
  flows.push(['owner adds money', async () => {
    ev("go('money')"); const n0 = ev('S.ledger.length'); ev("Acts['fin.add']({})"); set('cat_out', 'Feed'); set('amount', '55000'); set('desc', 'Test feed'); set('txId', 'T1'); await submit();
    if (ev('S.ledger.length') !== n0 + 1) throw new Error('not added'); if (ev("S.ledger.at(-1).status") !== 'approved') throw new Error('owner entry should be approved');
  }]);
  flows.push(['new category', async () => {
    ev("Acts['fin.add']({})"); set('cat_out', '__new'); set('newcat_out', 'Water'); set('amount', '1000'); set('desc', 'Water bill'); await submit();
    if (ev("S.ledger.at(-1).cat") !== 'Water') throw new Error('custom category failed');
  }]);
  flows.push(['manager money -> pending -> owner query -> manager fix -> approve', async () => {
    ev("S.meId='u_kato'"); ev("Acts['fin.add']({})"); set('cat_out', 'Medicine'); set('amount', '30000'); set('desc', 'Meds test'); await submit();
    const id = ev('S.ledger.at(-1).id'); if (ev("S.ledger.at(-1).status") !== 'pending') throw new Error('should be pending');
    ev("S.meId='u_dad'"); if (!ev(`S.notes.some(n=>n.to==='u_dad' && /Meds|Medicine/.test(n.text))`)) throw new Error('owner not notified');
    ev(`Acts['fin.query']({id:'${id}'})`); set('note', 'Receipt missing'); await submit(); if (ev(`S.ledger.find(e=>e.id==='${id}').status`) !== 'queried') throw new Error('not queried');
    ev("S.meId='u_kato'"); ev(`Acts['fin.edit']({id:'${id}'})`); set('amount', '32000'); await submit(); if (ev(`S.ledger.find(e=>e.id==='${id}').status`) !== 'pending') throw new Error('not resubmitted');
    ev("S.meId='u_dad'"); ev(`Acts['fin.approve']({id:'${id}'})`); if (ev(`S.ledger.find(e=>e.id==='${id}').status`) !== 'approved') throw new Error('not approved');
    if (!ev(`S.ledger.find(e=>e.id==='${id}').edits.length`)) throw new Error('edit not logged');
  }]);
  flows.push(['approved edit by manager goes back to pending', async () => {
    ev("S.meId='u_kato'"); const id = ev("S.ledger.find(e=>e.status==='approved' && e.by==='u_kato' && !e.payId).id"); ev(`Acts['fin.edit']({id:'${id}'})`); set('amount', '99999'); await submit();
    if (ev(`S.ledger.find(e=>e.id==='${id}').status`) !== 'pending') throw new Error('edit of approved should re-pend'); ev("S.meId='u_dad'");
  }]);
  flows.push(['worker cannot void / delete', async () => { ev("S.meId='u_sarah'"); if (ev("can('void_records')")) throw new Error('worker can void'); if (ev("can('approve_finance')")) throw new Error('worker can approve'); ev("S.meId='u_dad'"); }]);
  flows.push(['payment record/confirm/proxy/match', async () => {
    ev("S.meId='u_dad'"); ev("Acts['pay.add']({worker:'u_moses'})"); set('worker', 'u_moses'); set('amount', '50000'); set('period', 'Test pay'); set('txId', 'MPTEST1'); await submit();
    const id = ev('S.payments.at(-1).id'); if (ev(`S.ledger.some(e=>e.payId==='${id}')`) !== true) throw new Error('ledger link missing');
    ev("Acts['pay.add']({})"); set('worker', 'u_sarah'); set('amount', '1'); set('period', 'dup'); set('txId', 'MPTEST1'); await submit(); if (!w.document.querySelector('.modal')) throw new Error('duplicate tx should block'); ev('closeOverlay()');
    ev("Acts['pay.add']({})"); set('worker', 'u_sarah'); set('amount', '1'); set('period', 'notx'); set('method', 'Bank'); set('txId', ''); await submit(); if (!w.document.querySelector('.modal')) throw new Error('missing tx should block'); ev('closeOverlay()');
    ev("S.meId='u_sarah'"); const sid = ev("S.payments.find(p=>p.worker==='u_sarah'&&p.status==='recorded')?.id"); if (sid) { ev(`Acts['pay.confirm']({id:'${sid}'})`); }
    ev("S.meId='u_dad'"); ev(`Acts['pay.match']({id:'${id}'})`); // matching unconfirmed? allowed only via button when confirmed; direct call ok
    ev(`S.payments.find(p=>p.id==='${id}').status='recorded'`);
    ev(`Acts['pay.proxy']({id:'${id}'})`); await submit(); if (ev(`S.payments.find(p=>p.id==='${id}').status`) !== 'recorded') throw new Error('proxy needs photo');
    ev('closeOverlay()');
  }]);
  flows.push(['remove person with reason', async () => { ev("Acts['ppl.remove']({id:'u_peter'})"); set('reason', 'Misconduct'); set('note', 'Test'); await submit(); if (ev("userById('u_peter').status") !== 'removed') throw new Error('not removed'); ev("Acts['ppl.reinstate']({id:'u_peter'})"); }]);
  flows.push(['add person', async () => { ev("Acts['ppl.add']({})"); set('name', 'Test Person'); set('email', 'test@noo.farm'); set('phone', '+256'); set('role', 'worker'); await submit(); if (!ev("S.users.some(u=>u.email==='test@noo.farm')")) throw new Error('not added'); }]);
  flows.push(['role change: owner cannot make admin; dev can', async () => {
    ev("S.meId='u_dad'"); ev("Changes['acc.role']('admin', {dataset:{id:'u_kato'}})"); if (ev("userById('u_kato').role") === 'admin') throw new Error('owner made admin');
    ev("S.meId='u_dev'"); ev("Changes['acc.role']('admin', {dataset:{id:'u_kato'}})"); if (ev("userById('u_kato').role") !== 'admin') throw new Error('dev could not'); ev("Changes['acc.role']('manager', {dataset:{id:'u_kato'}})"); ev("S.meId='u_dad'");
  }]);
  flows.push(['perm toggle & locks', async () => { ev("Acts['acc.toggle']({id:'u_kato',k:'approve_finance'})"); if (ev("userById('u_kato').perms.approve_finance")) throw new Error('locked perm toggled'); ev("Acts['acc.toggle']({id:'u_kato',k:'see_payroll'})"); if (!ev("userById('u_kato').perms.see_payroll")) throw new Error('toggle failed'); }]);
  flows.push(['livestock event updates count', async () => {
    ev("ui.section='cattle'"); const before = ev("sectionTotal(sectionById('cattle'))"); ev("Acts['liv.event']({})"); set('type', 'birth'); set('qty', '2'); await submit(); if (ev("sectionTotal(sectionById('cattle'))") !== before + 2) throw new Error('count not +2');
    ev("Acts['liv.event']({})"); set('type', 'sale'); set('cat', 'cattle-castrates'); set('qty', '1'); set('price', '1500000'); await submit(); if (ev("sectionTotal(sectionById('cattle'))") !== before + 1) throw new Error('count not +1 after sale'); if (!ev("S.ledger.some(e=>e.cat==='Cattle sales' && e.amount===1500000)")) throw new Error('sale money record missing');
    const eid = ev("S.events.at(-1).id"); ev(`Acts['liv.event.void']({id:'${eid}'})`); set('note', 'Entered by mistake'); await submit(); if (ev("sectionTotal(sectionById('cattle'))") !== before + 2) throw new Error('void did not reverse');
    ev("Acts['liv.event']({})"); set('type', 'death'); set('qty', '5000'); set('note', 'x'); await submit(); if (!w.document.querySelector('.modal')) throw new Error('over-removal should block'); ev('closeOverlay()');
  }]);
  flows.push(['daily report + births', async () => { const b = ev("sectionTotal(sectionById('cattle'))"); ev("Acts['liv.report']({})"); set('bm', '1'); set('treatments', 'test'); await submit(); if (ev("sectionTotal(sectionById('cattle'))") !== b + 1) throw new Error('report births not counted'); const rid = ev("S.reports.at(-1).id"); ev(`Acts['liv.report.edit']({id:'${rid}'})`); set('comments', 'edited'); set('kraal', false); await submit(); if (!ev(`S.reports.find(r=>r.id==='${rid}').edits.length`)) throw new Error('report edit not logged'); }]);
  flows.push(['health done moves next date', async () => { const before = ev("S.schedules[1].next"); ev("Acts['health.done']({id:'h2'})"); await submit(); if (ev("S.schedules.find(s=>s.id==='h2').next") === before) throw new Error('next not moved'); }]);
  flows.push(['task flow', async () => {
    ev("S.meId='u_dad'"); ev("Acts['task.add']({})"); set('title', 'Test job'); set('assignee', 'u_moses'); await submit(); const id = ev('S.tasks.at(-1).id');
    if (!ev(`S.notes.some(n=>n.to==='u_moses' && n.sms && /Test job/.test(n.text))`)) throw new Error('no SMS note for no-smartphone worker');
    ev("S.meId='u_kato'"); ev(`Acts['task.proof']({id:'${id}'})`); await submit(); // no file => blocked
    if (!w.document.querySelector('.modal')) throw new Error('proof without photo should block'); ev('closeOverlay()');
    // simulate proof by data
    ev(`(()=>{const t=S.tasks.find(x=>x.id==='${id}'); t.proof.push({id:'z',kind:'after',data:samplePhoto('short',2),by:'u_kato',onBehalf:'u_moses',ts:nowIso()}); t.status='review'; t.submittedBy='u_kato'; t.submittedAt=nowIso();})()`);
    ev(`openTask('${id}')`); if (/Confirm: work is done/.test(w.document.querySelector('.drawer').innerHTML)) { ev("S.meId='u_kato'"); } // kato submitted -> should not see verify
    ev("S.meId='u_kato'"); ev(`openTask('${id}')`); if (/Confirm: work is done/.test(w.document.querySelector('.drawer').innerHTML)) throw new Error('submitter can verify own proof');
    ev("S.meId='u_dad'"); ev(`openTask('${id}')`); if (!/Confirm: work is done/.test(w.document.querySelector('.drawer').innerHTML)) throw new Error('owner cannot verify');
    ev(`Acts['task.verify']({id:'${id}'})`); if (ev(`S.tasks.find(t=>t.id==='${id}').status`) !== 'done') throw new Error('not done');
    ev(`Acts['task.back']({id:'t2'})`); set('note', 'redo'); await submit();
  }]);
  flows.push(['inventory count', async () => { ev("Acts['inv.check']({})"); const inp = w.document.querySelector('#modal-form input[name^="c_"]'); inp.value = '0'; await submit(); if (!ev("S.audit[0].summary.includes('Stock count')")) throw new Error('stock count not logged'); ev(`Acts['inv.issue']({id:S.inventory[0].id})`); set('qty', '1'); await submit(); }]);
  flows.push(['chat', async () => {
    ev("S.meId='u_dad'; ui.chat.ch='general'; go('chat')"); w.document.querySelector('#chat-input').value = 'Hello @kato and @all'; await ev("Acts['chat.send']()"); await new Promise(r => setTimeout(r, 50));
    if (!ev("S.messages.at(-1).text.includes('@kato')")) throw new Error('not sent'); if (!ev("S.notes.some(n=>n.to==='u_kato'&&/mentioned/.test(n.text))")) throw new Error('mention notification missing');
    ev("S.meId='u_sarah'"); if (ev("canReadChannel('dm:u_dad+u_kato')")) throw new Error('private dm leaked'); ev("S.meId='u_dad'");
    ev("ui.chat.ch=dmId('u_dad','u_kato'); render()"); w.document.querySelector('#chat-input').value = 'private'; await ev("Acts['chat.send']()"); await new Promise(r => setTimeout(r, 50));
    ev("S.meId='u_sarah'; render()"); const found = ev("buildIndex().some(i=>i.title==='private')"); if (found) throw new Error('DM visible in search of other user'); ev("S.meId='u_dad'");
  }]);
  flows.push(['search', async () => { ev("go('home')"); ev("runSearch('cows')"); if (!ev('searchHits.length')) throw new Error('no hits for cows'); if (!ev("searchHits.some(h=>/Cows/.test(h.title))")) throw new Error('cows group not found'); ev("runSearch('MP262977')"); if (!ev("searchHits.some(h=>h.type==='Money')")) throw new Error('tx id search failed'); ev("S.meId='u_sarah'"); ev("runSearch('Medicine')"); if (ev("searchHits.some(h=>h.type==='Money')")) throw new Error('worker sees money in search'); ev("S.meId='u_dad'"); }]);
  flows.push(['calc save price audit', async () => { ev("ui.prodTab='calc';go('production')"); const q = w.document.querySelector('#calc [data-calc=p]'); q.value = '900'; q.dispatchEvent(new w.Event('input', { bubbles: true })); if (!/UGX 27,000/.test(w.document.querySelector('#calc [data-o=day]').textContent)) throw new Error('live calc wrong'); ev("Acts['calc.save']()"); if (ev("productById('p_milk').price") !== 900) throw new Error('price not saved'); if (!ev("S.audit.some(a=>/Milk price changed/.test(a.summary))")) throw new Error('price change not audited'); }]);
  flows.push(['audit visible only to permitted', async () => { ev("S.meId='u_sarah'"); if (ev("allowed('audit')")) throw new Error('worker sees audit'); ev("S.meId='u_dad'"); if (!ev("allowed('audit')")) throw new Error('owner cannot see audit'); }]);
  flows.push(['all views again after mutations', async () => { for (const who of ['u_dad', 'u_kato', 'u_sarah']) { ev(`S.meId='${who}'`); for (const v of views) { ev(`go('${v}')`); const h = w.document.querySelector('#main').innerHTML; if (/undefined|NaN|\[object Object\]/.test(h)) throw new Error(`${who}/${v}: ` + h.match(/.{40}(undefined|NaN|\[object Object\]).{20}/)?.[0]); } } ev("S.meId='u_dad'"); }]);
  for (const [name, fn] of flows) { try { await fn(); console.log('ok  ', name); } catch (e) { errors.push(`FLOW ${name}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); console.log('FAIL', name); } }

  console.log(errors.length ? '\nERRORS:\n' + errors.join('\n') : '\nNo errors.');
  process.exit(0);
})();
