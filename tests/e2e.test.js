/* End-to-end test of the real NOO app against the local stand-in (fake-supabase.js) with the real database rules.
   Five people sign in in separate browsers and do a normal farm day. Every step checks what the database really saved. */
const puppeteer = require('puppeteer-core');
const API = 'http://localhost:8801', APP = 'http://localhost:8800/';
const ok = [], bad = [];
const NAMES = { 'dev@example.test': 'Test Developer', 'dad@example.test': 'Dad Okecho', 'kato@example.test': 'Kato Joseph', 'sarah@example.test': 'Sarah Nakato', 'moses@example.test': 'Moses Okello' };
const post = (p, body) => fetch(API + p, { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
const sql = (q, params) => post('/__admin/sql', { sql: q, params });
const wait = ms => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGNgYGD4z8DAwMDAAAAMAAH0bE8dAAAAAElFTkSuQmCC', 'base64');
require('fs').writeFileSync('/tmp/cow.png', PNG);

async function check(name, fn) { try { await fn(); ok.push('ok   ' + name); } catch (e) { bad.push(`FAIL ${name}: ${e.message}`); } }
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };

(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'], headless: 'new' });
  const errors = [];
  async function person(email, password) {
    const ctx = await browser.createBrowserContext(), page = await ctx.newPage();
    await page.setViewport({ width: 1280, height: 860 });
    page.on('pageerror', e => errors.push(`${email}: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error' && !/websocket|realtime|ERR_CONNECTION|ERR_TUNNEL|404|Failed to load resource|ServiceWorker/i.test(m.text())) errors.push(`${email}: ${m.text()}`); });
    page.on('dialog', d => d.dismiss());
    await page.goto(APP); await page.waitForSelector('form[data-auth="signin"]', { timeout: 10000 });
    await page.type('form[data-auth="signin"] [name=email]', email); await page.type('form[data-auth="signin"] [name=password]', password);
    await page.click('form[data-auth="signin"] button.primary');
    await page.waitForSelector('#main, form[data-auth="details"]', { timeout: 15000 });
    if (await page.$('form[data-auth="details"]')) {   // first sign-in: the person writes their own name and phone
      await page.evaluate(n => { const f = document.querySelector('form[data-auth="details"]'); f.elements.name.value = n; f.elements.phone.value = '+256 700 000 111'; }, NAMES[email] || 'Test Person');
      await page.click('form[data-auth="details"] button.primary');
      await page.waitForSelector('#main', { timeout: 15000 });
    }
    return page;
  }
  const ev = (page, js) => page.evaluate(js);
  /* Fill and submit the open form, then wait until it closes (saved) or report the message shown. */
  async function submit(page, fields = {}, fileInputs = {}) {
    for (const [name, file] of Object.entries(fileInputs)) { const h = await page.$(`#modal-form input[type=file][name=${name}]`); await h.uploadFile(...[].concat(file)); }
    await page.evaluate(f => {
      for (const [k, v] of Object.entries(f)) {
        const el = document.querySelector(`#modal-form [name="${k}"]`); if (!el) throw new Error('no field ' + k);
        if (el.type === 'checkbox') el.checked = !!v; else if (el.type === 'radio') document.querySelector(`#modal-form [name="${k}"][value="${v}"]`).checked = true; else el.value = v;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      document.querySelector('#modal-form').requestSubmit();
    }, fields);
    for (let i = 0; i < 60; i++) { await wait(150); if (!(await page.$('#overlay .modal'))) return; }
    const msg = await page.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '));
    throw new Error('form did not close: ' + msg);
  }
  const act = (page, sel) => page.evaluate(s => { const el = document.querySelector(s); if (!el) throw new Error('missing ' + s); el.click(); }, sel);
  const go = (page, view, extra = '') => page.evaluate(`${extra};go('${view}')`);
  const noJunk = async (page, who) => { const h = await page.$eval('#main', e => e.innerHTML); const m = h.match(/.{40}(undefined|NaN|\[object Object\]|null<).{20}/); if (m) throw new Error(`${who}: ${m[0]}`); };

  /* ---------- developer: first sign-in, invites the family and workers ---------- */
  await post('/__admin/user', { email: 'dev@example.test', password: 'testpass123' });
  const dev = await person('dev@example.test', 'testpass123');
  await check('developer confirms own details; nothing is counted until a head count', async () => {
    eq(await ev(dev, 'me().role'), 'developer', 'role'); eq(await ev(dev, 'me().name'), 'Test Developer', 'own name saved');
    eq(await ev(dev, 'notCounted().length'), 17, 'all groups not counted');
    await go(dev, 'livestock', "ui.section='cattle'"); await act(dev, '[data-act="liv.count"]');
    await submit(dev, { 'c_cattle-bulls': 7, 'c_cattle-castrates': 10, 'c_cattle-cows': 38, 'c_cattle-male-calves': 34, 'c_cattle-female-calves': 53 });
    eq(await ev(dev, "sectionTotal(sectionById('cattle'))"), 142, 'cattle after head count');
    eq(await ev(dev, "sectionCounted(sectionById('cattle'))"), true, 'cattle counted');
  });
  const invite = async (page, email, role, smart = true) => {
    await go(page, 'people', "ui.peopleTab='team'"); await act(page, '[data-act="ppl.add"]');
    await submit(page, { email, role, smartphone: smart, wage: 250000 });
    await page.evaluate(() => closeOverlay());
  };
  await check('developer invites the owner, a manager and two workers', async () => {
    await invite(dev, 'dad@example.test', 'owner');
    await invite(dev, 'kato@example.test', 'manager');
    await invite(dev, 'sarah@example.test', 'worker');
    await invite(dev, 'moses@example.test', 'worker', false);
    eq((await sql("select count(*)::int n from invites where accepted_at is null and email like '%@example.test'")).at(0).n, 4, 'open invites');
  });
  for (const e of ['dad', 'kato', 'sarah', 'moses']) await post('/__admin/user', { email: `${e}@example.test`, password: 'testpass123' });
  await check('a stranger who was not invited waits for approval and sees no farm data', async () => {
    await post('/__admin/user', { email: 'stranger@example.test', password: 'testpass123' });
    const ctx = await browser.createBrowserContext(), p = await ctx.newPage();
    await p.goto(APP); await p.waitForSelector('form[data-auth="signin"]');
    await p.type('[name=email]', 'stranger@example.test'); await p.type('[name=password]', 'testpass123'); await p.click('form[data-auth="signin"] button.primary');
    await p.waitForFunction(() => /Waiting for approval/.test(document.body.textContent), { timeout: 10000 });
    eq(await p.evaluate(() => S), null, 'no farm data');
    await ctx.close();
  });

  const dad = await person('dad@example.test', 'testpass123');
  const kato = await person('kato@example.test', 'testpass123');
  const sarah = await person('sarah@example.test', 'testpass123');
  const moses = await person('moses@example.test', 'testpass123');
  const id = async email => (await sql('select id from profiles where email = $1', [email]))[0].id;
  const [dadId, katoId, sarahId, mosesId] = await Promise.all(['dad', 'kato', 'sarah', 'moses'].map(e => id(`${e}@example.test`)));

  /* ---------- owner sets things up ---------- */
  await check('owner sets the milk price and a spending rule stays off', async () => {
    await go(dad, 'production', "ui.prodTab='milk'"); await act(dad, '[data-act="calc.product"]');
    await submit(dad, { name: 'Milk', unit: 'litre', price: 800, perDay: 30 });
    eq((await sql("select price::int p from products where name='Milk'"))[0].p, 800, 'price');
  });
  await check('owner gives Kato permission to record worker payments', async () => {
    await go(dad, 'people', "ui.peopleTab='access'"); await ev(dad, `openAccess('${katoId}')`);
    await act(dad, `[data-act="acc.toggle"][data-k="pay_workers"]`); await wait(400);
    eq((await sql('select allowed from user_perms where user_id=$1 and perm=$2', [katoId, 'pay_workers']))[0]?.allowed, true, 'perm saved');
    await ev(dad, 'closeOverlay()');
  });
  await check('locked permission cannot be given (approve money to a manager)', async () => {
    await ev(dad, `openAccess('${katoId}')`);
    const disabled = await dad.$eval('[data-act="acc.toggle"][data-k="approve_finance"]', b => b.disabled || b.closest('li').textContent.includes('Locked'));
    eq(disabled, true, 'locked shown'); await ev(dad, 'closeOverlay()');
  });

  /* ---------- manager's day ---------- */
  await check('manager records a sale with a photo and price: count drops, money waits, sale is private', async () => {
    await go(kato, 'livestock', "ui.section='cattle'"); await ev(kato, "Acts['liv.event']()");
    await kato.evaluate(() => { const t = document.querySelector('[name=type]'); t.value = 'sale'; Changes['liv.type']('sale'); });
    await submit(kato, { type: 'sale', cat: 'cattle-bulls', qty: 1, price: 1800000, tx: 'MPTEST01', buyer: 'Butcher in town', note: 'Market day' }, { photos: '/tmp/cow.png' });
    eq(await ev(kato, "catCount(findCat('cattle-bulls').cat)"), 6, 'bulls');
    const l = (await sql("select status, amount::int a from ledger where category='Cattle sales'"))[0]; eq(l.status, 'pending', 'money waits'); eq(l.a, 1800000, 'amount');
    eq((await sql("select visibility v from livestock_events where type='sale'"))[0].v, 'owner', 'private');
    eq((await sql("select jsonb_array_length(photos) n from sale_details"))[0].n, 1, 'photo saved');
  });
  await check('manager reports a sick cow with a photo and the disease', async () => {
    await ev(kato, "ui.livTab='sick';go('livestock')"); await ev(kato, "Acts['liv.sick.add']()");
    await submit(kato, { cat: 'cattle-cows', qty: 1, animal: 'Ear tag 14', problem: 'Mastitis', signs: 'Hard, hot udder', treatment: 'Antibiotic', status: 'treating' }, { photos: '/tmp/cow.png' });
    eq(await ev(kato, "healthyCount(findCat('cattle-cows').cat)"), 37, 'healthy');
    eq(await kato.$$eval('.card.sick img', x => x.length) >= 1, true, 'photo shown');
    await kato.click('.card.sick .zoom'); await wait(300);
    const v = await kato.evaluate(() => { const el = document.querySelector('.viewer'); const img = el.querySelector('img'); return { open: !el.hidden, fit: getComputedStyle(img).objectFit, src: !!img.src }; });
    eq(v.open && v.fit === 'contain' && v.src, true, 'tapping the photo opens the full viewer, uncropped');
    await kato.evaluate(() => history.back()); await wait(350);
    eq(await kato.evaluate(() => document.querySelector('.viewer').hidden && ui.view === 'livestock'), true, 'back closes the viewer and stays on the page');
  });
  await check('manager sends the daily report with 2 births: calves go up', async () => {
    await ev(kato, "Acts['liv.report']()");
    await submit(kato, { date: await ev(kato, 'today()'), bm: 1, bf: 1, treatments: 'Cow 14: antibiotic', comments: 'Two calves born' });
    eq(await ev(kato, "catCount(findCat('cattle-male-calves').cat)"), 35, 'male calves'); eq(await ev(kato, "catCount(findCat('cattle-female-calves').cat)"), 54, 'female calves');
  });
  await check('manager records milk; a second record for the same day is refused', async () => {
    await go(kato, 'production', "ui.prodTab='milk'"); await ev(kato, "Acts['milk.add']()");
    await submit(kato, { am: 16, pm: 14, cows: 12 });
    await ev(kato, "Acts['milk.add']()");
    const day1 = await ev(kato, 'S.milk[0]?.date');
    let refused = false; try { await submit(kato, { date: day1, am: 1, pm: 1, cows: 1 }); } catch { refused = true; }   // the same day again
    eq(refused, true, 'duplicate refused'); await ev(kato, 'closeOverlay()');
  });
  await check('manager adds a medicine expense: waits for the owner', async () => {
    await go(kato, 'money'); await ev(kato, "Acts['fin.add']()");
    await submit(kato, { type: 'out', cat_out: 'Medicine', amount: 185000, desc: 'Penicillin 10 vials', txId: 'MPMED01' });
    eq((await sql("select status from ledger where category='Medicine'"))[0].status, 'pending', 'pending');
  });

  /* ---------- the owner checks ---------- */
  await check('owner sees the private sale price; worker does not', async () => {
    await ev(dad, "reload().then(()=>{ui.section='cattle';ui.livTab='sold';go('livestock')})"); await wait(500);
    const t = await dad.$eval('#main', e => e.textContent); if (!/1,800,000/.test(t)) throw new Error('owner cannot see price');
    await ev(sarah, "reload().then(()=>{ui.section='cattle';ui.livTab='events';go('livestock')})"); await wait(500);
    const w = await sarah.$eval('#main', e => e.textContent); if (/1,800,000|Butcher/.test(w)) throw new Error('worker sees private price');
  });
  await check('owner queries the medicine record with a comment; manager fixes it; owner approves', async () => {
    const medId = (await sql("select id from ledger where category='Medicine'"))[0].id;
    await ev(dad, `reload().then(()=>openFinance('${medId}'))`); await wait(400);
    await act(dad, '[data-act="fin.query"]'); await submit(dad, { note: 'Please attach the receipt amount: I think it was 165,000' });
    eq((await sql('select status from ledger where id=$1', [medId]))[0].status, 'queried', 'queried');
    await ev(kato, `reload().then(()=>openFinance('${medId}'))`); await wait(400); await act(kato, '[data-act="fin.edit"]');
    await submit(kato, { amount: 165000 });
    eq((await sql('select status from ledger where id=$1', [medId]))[0].status, 'pending', 'sent again');
    await ev(dad, `reload().then(()=>openFinance('${medId}'))`); await wait(400); await act(dad, '[data-act="fin.approve"]'); await wait(600);
    eq((await sql('select status, amount::int a from ledger where id=$1', [medId]))[0].status, 'approved', 'approved');
  });
  await check('owner shares the sale with everyone; worker can now see it', async () => {
    const evId = (await sql("select id from livestock_events where type='sale'"))[0].id;
    await ev(dad, "reload().then(()=>{ui.livTab='sold';go('livestock')})"); await wait(400); await act(dad, `[data-act="liv.sale.share"][data-id="${evId}"]`); await wait(600);
    await ev(sarah, "reload().then(()=>{ui.section='cattle';ui.livTab='sold';go('livestock')})"); await wait(500);
    if (!/1,800,000/.test(await sarah.$eval('#main', e => e.textContent))) throw new Error('shared sale not visible to worker');
  });

  /* ---------- payments ---------- */
  await check('Kato pays Sarah; the same transaction ID cannot be used twice', async () => {
    await ev(kato, `reload().then(()=>Acts['pay.add']({worker:'${sarahId}'}))`); await wait(400);
    await submit(kato, { amount: 250000, period: 'November salary', method: 'Mobile money', txId: 'MPPAY01' });
    await ev(kato, `Acts['pay.add']({worker:'${mosesId}'})`);
    let refused = false; try { await submit(kato, { amount: 220000, period: 'November salary', method: 'Mobile money', txId: 'mppay01' }); } catch { refused = true; }
    eq(refused, true, 'duplicate tx refused'); await ev(kato, 'closeOverlay()');
  });
  await check('Sarah confirms she received it; the owner matches it to the statement', async () => {
    const payId = (await sql('select id from payments where worker_id=$1', [sarahId]))[0].id;
    await ev(sarah, `reload().then(()=>openPayment('${payId}'))`); await wait(400); await act(sarah, '[data-act="pay.confirm"]'); await wait(250); await submit(sarah, {}); await wait(700);   // signing is optional
    await ev(dad, `reload().then(()=>openPayment('${payId}'))`); await wait(400); await act(dad, '[data-act="pay.match"]'); await wait(600);
    eq((await sql('select status from payments where id=$1', [payId]))[0].status, 'matched', 'matched');
  });
  await check('Moses (no smartphone) is paid; Kato cannot confirm a payment he made himself', async () => {
    await ev(kato, `Acts['pay.add']({worker:'${mosesId}'})`); await wait(200);
    await submit(kato, { amount: 220000, period: 'November salary', method: 'Mobile money', txId: 'MPPAY02' });
    const payId = (await sql('select id from payments where worker_id=$1', [mosesId]))[0].id;
    await ev(kato, `reload().then(()=>openPayment('${payId}'))`); await wait(400);
    eq(await kato.$('[data-act="pay.proxy"]'), null, 'no proxy button for the payer');
    await ev(kato, 'closeOverlay()');
  });

  /* ---------- jobs with photo proof ---------- */
  await check('owner gives Moses a weekly job; Kato sends proof for him; Kato cannot confirm; owner confirms; next week appears', async () => {
    await go(dad, 'tasks'); await ev(dad, "Acts['task.add']()");
    await submit(dad, { title: 'Slash the north pasture', assignee: mosesId, due: await ev(dad, 'today()'), priority: 'high', repeat: 'weekly', requireProof: true });
    const taskId = (await sql("select id from tasks where title='Slash the north pasture'"))[0].id;
    await ev(kato, `reload().then(()=>openTask('${taskId}'))`); await wait(400); await act(kato, '[data-act="task.proof"]');
    await submit(kato, {}, { before: '/tmp/cow.png', after: '/tmp/cow.png' });
    eq((await sql('select count(*)::int n from task_proofs where on_behalf_of=$1', [mosesId]))[0].n, 2, 'proof on behalf');
    await ev(kato, `reload().then(()=>openTask('${taskId}'))`); await wait(400);
    eq(await kato.$('[data-act="task.verify"]'), null, 'sender cannot confirm');
    await ev(kato, 'closeOverlay()');
    await ev(dad, `reload().then(()=>openTask('${taskId}'))`); await wait(400);
    if (!(await dad.$('.ba'))) throw new Error('no before/after slider');
    await act(dad, '[data-act="task.verify"]'); await wait(700);
    eq((await sql('select count(*)::int n from tasks where repeat_of=$1', [taskId]))[0].n, 1, 'repeat created');
  });

  /* ---------- chat ---------- */
  await check('chat: mention, private message, reply, reaction, blue ticks', async () => {
    await ev(sarah, "reload().then(()=>{ui.chat.ch='general';ui.chat.pane='thread';go('chat')})"); await wait(400);
    await sarah.evaluate(() => { document.querySelector('#chat-input').value = 'Morning. @dad the calves look strong.'; }); await act(sarah, '[data-act="chat.send"]'); await wait(700);
    eq((await sql("select count(*)::int n from notifications where to_user=$1 and text like '%mentioned you%'", [dadId]))[0].n, 1, 'mention notice');
    const dm = 'dm:' + [dadId, katoId].sort().join('+');
    await ev(dad, `reload().then(()=>{ui.chat.ch='${dm}';ui.chat.pane='thread';go('chat')})`); await wait(400);
    await dad.evaluate(() => { document.querySelector('#chat-input').value = 'Kato, how many litres today?'; }); await act(dad, '[data-act="chat.send"]'); await wait(700);
    eq((await sql("select count(*)::int n from messages where channel_id=$1", [dm]))[0].n, 1, 'dm saved');
    const seenNone = (await sql("select count(*)::int n from message_receipts r join messages m on m.id=r.message_id where m.channel_id=$1 and r.seen_at is not null", [dm]))[0].n;
    eq(seenNone, 0, 'not seen yet');
    await ev(kato, `reload().then(()=>{ui.chat.ch='${dm}';ui.chat.pane='thread';go('chat')})`); await wait(900);
    eq((await sql("select count(*)::int n from message_receipts r join messages m on m.id=r.message_id where m.channel_id=$1 and r.seen_at is not null", [dm]))[0].n, 1, 'seen after opening');
    const msgId = (await sql("select id from messages where channel_id=$1", [dm]))[0].id;
    await ev(kato, `Acts['chat.replyto']({id:'${msgId}'})`); await kato.evaluate(() => { document.querySelector('#chat-input').value = '30 litres.'; }); await act(kato, '[data-act="chat.send"]'); await wait(700);
    eq((await sql("select count(*)::int n from messages where reply_to=$1", [msgId]))[0].n, 1, 'reply');
    await ev(kato, `Acts['chat.react']({id:'${msgId}', e:'👍'})`); await wait(600);
    eq((await sql("select emoji from message_reactions where message_id=$1", [msgId]))[0].emoji, '👍', 'reaction');
    await ev(dad, `reload().then(()=>{ui.chat.ch='${dm}';ui.chat.pane='thread';go('chat')})`); await wait(500);
    if (!(await dad.$(`#m-${msgId} .ticks-btn.seen`))) throw new Error('no blue ticks for the owner');
    await ev(sarah, `reload().then(()=>{ui.chat.ch='general';go('chat')})`); await wait(300);
    eq(await ev(sarah, `S.messages.some(m => m.ch === '${dm}')`), false, 'worker cannot read the private chat');
  });

  /* ---------- equipment and documents ---------- */
  await check('equipment: add, give out, stock count reports what is missing', async () => {
    await go(kato, 'equipment'); await ev(kato, "Acts['inv.add']()");
    await submit(kato, { name: 'Pangas', cat: 'Tools', location: 'Tool store', expected: 18, unit: 'pcs' });
    const itemId = (await sql("select id from inventory_items where name='Pangas'"))[0].id;
    await ev(kato, `reload().then(()=>Acts['inv.issue']({id:'${itemId}'}))`); await wait(300); await submit(kato, { user: mosesId, qty: 2, note: 'Slashing' });
    await ev(kato, "Acts['inv.check']()"); await wait(200); await submit(kato, { [`c_${itemId}`]: 16 });
    eq((await sql("select count(*)::int n from notifications where to_user=$1 and text like '%missing%'", [dadId]))[0].n, 1, 'missing reported');
  });
  await check('private document hidden from workers', async () => {
    await go(dad, 'library'); await ev(dad, "Acts['doc.add']()");
    await submit(dad, { title: 'Land title', cat: 'Credentials', note: '' }, { file: '/tmp/cow.png' });
    await ev(sarah, "reload().then(()=>go('library'))"); await wait(400);
    eq(await ev(sarah, 'S.docs.length'), 0, 'worker sees no private docs');
  });

  /* ---------- removing someone needs a reason; they lose access ---------- */
  await check('owner removes Moses with a reason; Moses is locked out', async () => {
    await ev(dad, `reload().then(()=>openPerson('${mosesId}'))`); await wait(400); await act(dad, '[data-act="ppl.remove"]');
    await submit(dad, { reason: 'Contract ended', note: 'Seasonal work finished.' });
    await moses.reload(); await moses.waitForFunction(() => /Access removed/.test(document.body.textContent), { timeout: 10000 });
  });

  /* ---------- every screen renders for every role with real data ---------- */
  await check('a correction needs a reason; the number shown is exactly what was counted', async () => {
    await ev(dad, "reload().then(()=>{ui.section='cattle';go('livestock')})"); await wait(400); await act(dad, '[data-act="liv.count"]');
    let refused = false; try { await submit(dad, { 'c_cattle-cows': 40 }); } catch { refused = true; }
    eq(refused, true, 'no reason refused'); await ev(dad, 'closeOverlay()');
    await act(dad, '[data-act="liv.count"]'); await submit(dad, { 'c_cattle-cows': 40, reason: 'Recount with Kato' });
    eq(await ev(dad, "catCount(findCat('cattle-cows').cat)"), 40, 'cows');
  });
  await check('every screen renders cleanly for owner, developer, manager and worker', async () => {
    for (const [who, p] of [['dad', dad], ['dev', dev], ['kato', kato], ['sarah', sarah]]) {
      await ev(p, 'reload()');
      for (const v of ['home', 'livestock', 'health', 'production', 'money', 'people', 'tasks', 'equipment', 'library', 'chat', 'audit', 'settings']) {
        if (!(await ev(p, `allowed('${v}')`))) continue;
        for (const tab of v === 'livestock' ? ['healthy', 'sick', 'sold', 'events', 'reports'] : v === 'production' ? ['milk', 'calc', 'land'] : v === 'people' ? ['team', 'pay', 'access'] : [null]) {
          await ev(p, `${tab ? (v === 'livestock' ? `ui.livTab='${tab}';` : v === 'production' ? `ui.prodTab='${tab}';` : `ui.peopleTab='${tab}';`) : ''}go('${v}')`);
          await noJunk(p, `${who} ${v} ${tab || ''}`);
        }
      }
    }
  });
  await check('audit trail has the day, and the owner can read it', async () => {
    const n = (await sql('select count(*)::int n from audit_log'))[0].n; if (n < 20) throw new Error('only ' + n);
    await go(dad, 'audit'); const rows = await dad.$$eval('#main tr', x => x.length); if (rows < 10) throw new Error('audit rows ' + rows);
  });

  await check('back button walks back through the app and asks before leaving', async () => {
    const back = async () => { await dev.evaluate(() => history.back()); await wait(350); };
    const state = () => dev.evaluate(() => ({ view: ui.view, popup: !!document.querySelector('#overlay').innerHTML, toast: [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|') }));
    await dev.evaluate(() => go('home')); await wait(200);
    await dev.click('#nav [data-view="livestock"]'); await wait(200);
    await dev.click('[data-act="app.bell"]'); await wait(200);
    eq((await state()).popup, true, 'bell opens a popup');
    await back(); let s = await state(); eq(s.popup, false, 'back closes the popup'); eq(s.view, 'livestock', 'and stays on the page');
    await dev.click('[data-act="app.bell"]'); await wait(200); await dev.click('#overlay [data-act="close"]'); await wait(350);
    s = await state(); eq(s.popup, false, 'closing with × works'); eq(s.view, 'livestock', 'closing with × does not change page');
    await back(); s = await state(); eq(s.view, 'home', 'back returns to the page before');
  });
  await check('settings: own details, text size kept on the device, update check', async () => {
    await dev.evaluate(() => go('home')); await act(dev, '[data-act="app.more"]'); await wait(250);
    await act(dev, '#overlay [data-view="settings"]'); await wait(250);
    eq(await ev(dev, 'ui.view'), 'settings', 'menu opens settings');
    await act(dev, '[data-act="set.text"][data-k="large"]'); await wait(150);
    eq(await ev(dev, 'localStorage.getItem("noo-text-size") + "|" + document.documentElement.style.zoom'), 'large|1.12', 'text size saved and applied');
    await act(dev, '[data-act="set.text"][data-k="normal"]'); await wait(150);
    eq(await ev(dev, 'document.documentElement.style.zoom'), '', 'back to normal');
    await act(dev, '#main [data-act="ppl.edit"]'); await wait(200);
    await submit(dev, { phone: '+256 700 000 222' });
    eq(await ev(dev, 'me().phone'), '+256 700 000 222', 'own phone changed from settings');
  });
  await check('someone signs in without an invite, waits, and the owner approves them', async () => {
    await post('/__admin/user', { email: 'newhand@example.test', password: 'testpass123' });
    const ctx = await browser.createBrowserContext(), p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`newhand: ${e.message}`));
    await p.goto(APP); await p.waitForSelector('form[data-auth="signin"]');
    await p.type('form[data-auth="signin"] [name=email]', 'newhand@example.test'); await p.type('form[data-auth="signin"] [name=password]', 'testpass123');
    await p.click('form[data-auth="signin"] button.primary');
    await p.waitForSelector('[data-act="auth.retry"]', { timeout: 15000 });
    if (!/Waiting for approval/.test(await p.$eval('.login-card', e => e.textContent))) throw new Error('no waiting screen');
    eq(await p.evaluate(() => S), null, 'no farm data while waiting');
    await ev(dad, 'reload()'); await go(dad, 'people', "ui.peopleTab='team'"); await wait(200);
    if (!/newhand@example.test/.test(await dad.$eval('#main', e => e.textContent))) throw new Error('owner does not see the request');
    if (!(await ev(dad, "attention().some(a => /asking to join/.test(a.text))"))) throw new Error('not on the home screen list');
    await dad.evaluate(() => [...document.querySelectorAll('.join-box li')].find(li => li.textContent.includes('newhand@example.test')).querySelector('[data-act="join.approve"]').click());
    await wait(200); await submit(dad, { role: 'worker', job: 'Milker' });
    await p.click('[data-act="auth.retry"]');
    await p.waitForSelector('form[data-auth="details"]', { timeout: 15000 });
    await ctx.close();
  });
  await check('several photos at once: receipt pages, documents and chat', async () => {
    await go(dad, 'money'); await ev(dad, "Acts['fin.add']()");
    await submit(dad, { type: 'out', cat_out: 'Medicine', amount: 42000, date: await ev(dad, 'today()'), desc: 'Dewormer, three pages', txId: 'MPMULTI1' }, { receipts: ['/tmp/cow.png', '/tmp/cow.png', '/tmp/cow.png'] });
    eq((await sql("select cardinality(receipt_paths) n from ledger where tx_id='MPMULTI1'"))[0].n, 3, 'three receipt photos on one record');
    await ev(dad, "openFinance(S.ledger.find(e => e.txId === 'MPMULTI1').id)"); await wait(400);
    await dad.click('.drawer .zoom'); await wait(300);
    eq(await dad.$eval('.viewer-count', e => e.textContent), '1 / 3', 'viewer swipes through all three');
    await dad.evaluate(() => Viewer.close()); await dad.evaluate(() => closeOverlay()); await wait(300);
    await go(dad, 'library'); await ev(dad, "Acts['doc.add']()");
    await submit(dad, { title: 'Fence repair', cat: 'Farm photos', note: '' }, { file: ['/tmp/cow.png', '/tmp/cow.png'] });
    eq((await sql("select count(*)::int n from documents where title like 'Fence repair (_ of 2)'"))[0].n, 2, 'two files make two numbered documents');
    const before = (await sql("select count(*)::int n from messages where image_path is not null"))[0].n;
    await go(dad, 'chat'); await wait(300);
    const f = await dad.$('#chat-file'); await f.uploadFile('/tmp/cow.png', '/tmp/cow.png');
    await dad.$eval('#chat-input', el => { el.value = 'Two photos of the fence'; });
    await ev(dad, "Acts['chat.send']()"); await wait(1500);
    eq((await sql("select count(*)::int n from messages where image_path is not null"))[0].n - before, 2, 'two photos sent as two messages');
    eq((await sql("select count(*)::int n from messages where body = 'Two photos of the fence' and image_path is not null"))[0].n, 1, 'the text goes with the first photo');
  });
  await check('tick many: approve money, cancel jobs, download files, clear notices', async () => {
    await kato.evaluate(async () => { for (const n of [1, 2]) await sb.rpc('add_money', { p_kind: 'out', p_category: 'Feed', p_amount: 11000 * n, p_date: today(), p_desc: `Bulk test ${n}`, p_tx: `MPBT${n}`, p_receipts: [] }); });
    await ev(dad, 'reload()'); await go(dad, 'money', "ui.fin={period:'all',type:'all',cat:'all',status:'pending'}"); await wait(300);
    await act(dad, '[data-act="pick.start"][data-k="money"]'); await wait(200);
    for (const tx of ['MPBT1', 'MPBT2']) await dad.evaluate(t => [...document.querySelectorAll('tr[data-act="pick.tog"]')].find(r => r.textContent.includes(t)).click(), tx);
    await wait(200);
    eq(await dad.$eval('.pick-count b', e => e.textContent), '2', 'two ticked');
    await act(dad, '[data-act="fin.approveMany"]'); await wait(200); await submit(dad, {});
    eq((await sql("select count(*)::int n from ledger where tx_id in ('MPBT1','MPBT2') and status='approved'"))[0].n, 2, 'both approved at once');
    eq(await ev(dad, 'ui.pick'), null, 'select mode ends after the action');

    await dad.evaluate(async () => { for (const n of [1, 2]) await sb.rpc('create_task', { p_title: `Bulk job ${n}`, p_notes: '', p_assignee: S.meId, p_due: today(), p_priority: 'normal', p_repeat: 'none', p_require_proof: false }); });
    await ev(dad, 'reload()'); await go(dad, 'tasks'); await wait(300);
    await act(dad, '[data-act="pick.start"][data-k="tasks"]'); await wait(200);
    for (const t of ['Bulk job 1', 'Bulk job 2']) await dad.evaluate(x => [...document.querySelectorAll('.kcard[data-act="pick.tog"]')].find(c => c.textContent.includes(x)).click(), t);
    await act(dad, '[data-act="task.cancelMany"]'); await wait(200); await submit(dad, { note: 'Test of many at once' });
    eq((await sql("select count(*)::int n from tasks where title like 'Bulk job _' and status='cancelled'"))[0].n, 2, 'two jobs cancelled at once');

    await go(dad, 'library', "ui.docCat='all'"); await wait(300);
    await act(dad, '[data-act="pick.start"][data-k="docs"]'); await wait(200);
    for (const i of [0, 1]) await dad.evaluate(n => document.querySelectorAll('.gcard[data-act="pick.tog"]')[n].click(), i);   // each tap redraws the list
    await dad.evaluate(() => { window.__saved = null; window.saveBlob = (b, name) => { window.__saved = { name, size: b.size }; b.slice(0, 2).text().then(t => { window.__saved.head = t; }); }; });
    await act(dad, '[data-act="doc.downloadMany"]'); await wait(2500);
    const saved = await ev(dad, 'window.__saved');
    eq(!!saved && saved.name.endsWith('.zip') && saved.head === 'PK' && saved.size > 100, true, 'two files saved as one zip');
    await act(dad, '[data-act="pick.stop"]');

    await act(dad, '[data-act="app.bell"]'); await wait(300);
    const before = (await sql("select count(*)::int n from notifications where to_user = (select id from profiles where role='owner') and cleared_at is null"))[0].n;
    await act(dad, '[data-act="note.tick"]'); await wait(150);
    await dad.evaluate(() => document.querySelector('.drawer input[name="note"]').click());
    await act(dad, '[data-act="note.clear"]'); await wait(800);
    eq((await sql("select count(*)::int n from notifications where to_user = (select id from profiles where role='owner') and cleared_at is null"))[0].n, before - 1, 'one notice cleared');
    await dad.evaluate(() => closeOverlay());
  });
  await check('no signal: entries wait on the phone and are sent once when the signal is back', async () => {
    const count = async () => (await sql("select count(*)::int n from ledger where description = 'Offline diesel'"))[0].n;
    await go(kato, 'home'); await kato.setOfflineMode(true); await wait(300);
    eq(await kato.$eval('#offline-bar', e => !e.hidden), true, 'the no-signal bar shows');
    await go(kato, 'money'); await ev(kato, "Acts['fin.add']()");
    await submit(kato, { type: 'out', cat_out: 'Fuel', amount: 52000, date: await ev(kato, 'today()'), desc: 'Offline diesel', txId: 'MPOFFLINE1' }, { receipts: '/tmp/cow.png' });
    await wait(500);
    eq(await count(), 0, 'nothing reached the farm yet');
    eq(await ev(kato, 'Outbox.count()'), 1, 'one entry waits on the phone');
    eq(await kato.$eval('#outbox-chip', e => !e.hidden && e.textContent.includes('1')), true, 'the waiting count shows');
    await go(kato, 'chat', "ui.chat.ch='general'"); await wait(200);
    await kato.$eval('#chat-input', el => { el.value = 'Sent with no signal'; }); await ev(kato, "Acts['chat.send']()"); await wait(500);
    eq(await kato.$$eval('.msg.waiting', x => x.length), 1, 'the message shows as waiting');
    // the app opens from the saved copy with no signal
    await kato.evaluate(async () => { const { data } = await sb.auth.getSession(); ui.authed = false; S = null; $('#app').innerHTML = ''; await enter(data.session); });
    await wait(500);
    eq(await ev(kato, "ui.authed && ui.offline && !!document.querySelector('#main') && S.users.length > 0"), true, 'the app opens from the saved copy');
    await kato.setOfflineMode(false); await wait(4000);
    eq(await count(), 1, 'the money record arrived exactly once');
    eq((await sql("select cardinality(receipt_paths) n from ledger where description = 'Offline diesel'"))[0].n, 1, 'with its receipt photo');
    eq((await sql("select count(*)::int n from messages where body = 'Sent with no signal'"))[0].n, 1, 'the message arrived once');
    eq(await ev(kato, 'Outbox.count()'), 0, 'nothing left waiting');
    eq(await kato.$eval('#offline-bar', e => e.hidden), true, 'the no-signal bar is gone');
    await ev(kato, 'Outbox.flush()'); await wait(500);
    eq(await count(), 1, 'sending again changes nothing');
  });
  await check('downloads: Excel, CSV, PDF page and a full backup', async () => {
    await dad.evaluate(() => { window.__saved = []; window.saveBlob = (b, name) => { const rec = { name, size: b.size }; window.__saved.push(rec); b.slice(0, 2).text().then(t => { rec.head = t; }); }; });
    await go(dad, 'money'); await act(dad, '[data-act="dl.open"][data-k="money"]'); await wait(200);
    await submit(dad, { k: 'money', period: 'all', fmt: 'xlsx' });
    await dad.waitForFunction(() => window.__saved.at(-1)?.head !== undefined, { timeout: 5000 });   // reading the file's first bytes takes a moment
    let s = await ev(dad, 'window.__saved.at(-1)');
    if (!(/^oon-farm-money-records-.*\.xlsx$/.test(s.name) && s.head === 'PK')) throw new Error('excel: ' + JSON.stringify(s));
    const xlsx = await dad.evaluate(async () => { const t = reportTable(reportByKey('money'), periodRange('all')); const b = makeXlsx([t]); return Array.from(new Uint8Array(await b.arrayBuffer())); });
    require('fs').writeFileSync('/tmp/e2e-money.xlsx', Buffer.from(xlsx));
    await act(dad, '[data-act="dl.open"][data-k="money"]'); await wait(200);
    await submit(dad, { k: 'milk', period: 'all', fmt: 'csv' }); await wait(400);
    s = await ev(dad, 'window.__saved.at(-1)'); eq(s.name.endsWith('.csv'), true, 'milk as CSV');
    const pages = (await browser.pages()).length;
    // the real print screen would block the test browser: note that it was asked for instead
    await dad.evaluate(() => { const open = window.open; window.open = (...a) => { const w = open(...a); if (w) w.print = () => { w.__printed = true; }; window.__printWin = w; return w; }; });
    await act(dad, '[data-act="dl.open"][data-k="money"]'); await wait(200);
    await submit(dad, { k: 'money', period: 'all', fmt: 'pdf' }); await wait(1200);
    eq((await browser.pages()).length, pages + 1, 'PDF opens a print page');
    let pdfPage = null;
    for (const pg of await browser.pages()) if (await pg.evaluate(() => !!document.querySelector('.noprint')).catch(() => false)) pdfPage = pg;
    if (!pdfPage) throw new Error('print page not found');
    eq(await pdfPage.evaluate(() => document.querySelectorAll('tbody tr').length > 0 && !!document.querySelector('tfoot')), true, 'the print page has the rows and the balance');
    eq(await ev(dad, 'window.__printWin.__printed === true'), true, 'the print screen is opened for Save as PDF');
    await pdfPage.close(); await dad.bringToFront();   // a page in the background cannot be photographed
    await ev(dad, "Acts['dl.backup']()"); await wait(400);
    s = await ev(dad, 'window.__saved.at(-1)'); eq(/backup.*\.xlsx$/.test(s.name) && s.size > 2000, true, 'full backup');
  });
  await check('quick entry: + button, use again, smart milk day, several days of milk', async () => {
    await go(kato, 'home'); await wait(200);
    eq(await kato.$('.fab') !== null, true, 'the + button shows');
    await act(kato, '.fab'); await wait(200);
    eq(await kato.$$eval('.quick-item', x => x.length) >= 4, true, 'common entries offered');
    await act(kato, '[data-act="quick.go"][data-k="money"]'); await wait(300);
    eq(await kato.$$eval('#modal-form [data-act="fin.reuse"]', x => x.length) >= 1, true, 'recent records offered to use again');
    await act(kato, '#modal-form [data-act="fin.reuse"]'); await wait(200);
    eq(await kato.evaluate(() => { const f = document.querySelector('#modal-form'); return f.amount.value !== '' && f.desc.value !== '' && f.txId.value === ''; }), true, 'use again copies everything but the transaction ID');
    await kato.evaluate(() => closeOverlay());
    // milk: the form starts on the first day without a record
    const have = await ev(kato, 'S.milk.map(m => m.date)');
    await ev(kato, "Acts['milk.add']()"); await wait(200);
    const day = await kato.$eval('#modal-form [name=date]', e => e.value);
    eq(have.includes(day), false, 'the milk form starts on a day with no record');
    await kato.evaluate(() => closeOverlay());
    await ev(kato, "Acts['milk.week']()"); await wait(200);
    const open = await kato.$$eval('#modal-form input[name^="am_"]', x => x.map(i => i.name.slice(3)));
    const two = open.slice(0, 2);
    await submit(kato, Object.fromEntries(two.flatMap(d => [[`am_${d}`, 20], [`pm_${d}`, 15]])));
    eq((await sql("select count(*)::int n from milk_records where record_date = any($1::date[]) and am = 20 and pm = 15", [two]))[0].n, 2, 'two days of milk saved from one sheet');
  });
  await check('each animal: tag, scan, birth with tags, move, sale, history', async () => {
    await go(dad, 'livestock', "ui.section='cattle'; ui.livTab='animals'"); await wait(300);
    await act(dad, '[data-act="animal.add"]'); await wait(200);
    await submit(dad, { tag: 'ug 7', cat: 'cattle-cows', name: 'Nakato', sex: 'f', breed: 'Ankole', marks: 'White face' }, { photo: '/tmp/cow.png' });
    eq((await sql("select count(*)::int n from animals where tag = 'UG7' and photo_path is not null"))[0].n, 1, 'cow tagged with a photo');
    // the camera is stubbed: scanning "finds" the cow's farm QR link
    await dad.evaluate(() => { Scanner.scan = async () => tagFromCode(animalLink('UG7')); });
    await act(dad, '[data-act="animal.scan"]'); await wait(400);
    eq(await dad.$eval('.drawer', d => d.textContent.includes('UG7') && d.textContent.includes('Nakato') && d.textContent.includes('Tagged UG7')), true, 'scanning opens the cow with her history');
    await dad.evaluate(() => closeOverlay());
    // a birth: the calf is tagged and linked to its mother
    await ev(dad, "Acts['liv.event']()"); await wait(200);
    await dad.evaluate(() => { const f = document.querySelector('#modal-form'); f.type.value = 'birth'; f.type.dispatchEvent(new Event('change', { bubbles: true })); f.cat.value = 'cattle-female-calves'; f.cat.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait(100);
    await submit(dad, { qty: 1, newTags: 'UG 8', mother: 'UG7', note: '' });
    eq((await sql("select count(*)::int n from animals c join animals m on m.id = c.mother_id where c.tag = 'UG8' and m.tag = 'UG7'"))[0].n, 1, 'calf tagged at birth with its mother');
    // move the calf to the cows, by ticking it
    const calf = await ev(dad, "S.animals.find(a => a.tag === 'UG8').id");
    await ev(dad, `Acts['animal.move']({ id: '${calf}' })`); await wait(200);
    await dad.evaluate(() => { const f = document.querySelector('#modal-form'); f.to.value = 'cattle-cows'; });
    await submit(dad, {});
    eq((await sql("select category_id from animals where tag = 'UG8'"))[0].category_id, 'cattle-cows', 'calf moved with its tag');
    // sell the cow from her own page: the form starts on her, ticked
    const cow = await ev(dad, "S.animals.find(a => a.tag === 'UG7').id");
    await ev(dad, `Acts['animal.leave']({ id: '${cow}' })`); await wait(200);
    eq(await dad.$eval('#modal-form', f => f.type.value === 'sale' && f.cat.value === 'cattle-cows' && !!f.querySelector('input[name="animal"]:checked')), true, 'the sale form starts on the cow, ticked');
    await submit(dad, { qty: 5, note: 'Market' });
    eq(JSON.stringify((await sql("select a.status, e.qty from animals a join livestock_events e on e.id = a.left_event where a.tag = 'UG7'"))[0]), JSON.stringify({ status: 'sold', qty: 1 }), 'exactly that cow was sold');
    await ev(dad, `openAnimal('${cow}')`); await wait(300);
    eq(await dad.$eval('.drawer', d => d.textContent.includes('Gave birth to UG8') && d.textContent.includes('Sold')), true, 'her history shows the calf and the sale');
    await dad.evaluate(() => closeOverlay());
  });
  await check('voice note in chat and a signature for equipment', async () => {
    await ev(dad, "go('chat')"); await wait(300);
    await act(dad, '[data-act="chat.voice"]'); await wait(200);
    await act(dad, '#modal-form [data-act="voice.rec"]'); await wait(1600);
    await act(dad, '#modal-form [data-act="voice.stop"]');
    await dad.waitForFunction(() => document.querySelector('#modal-form [data-blob-field]')?.blob, { timeout: 5000 });
    await submit(dad, {}); await wait(900);
    const v = await sql("select voice_path from messages where voice_path is not null order by created_at desc limit 1");
    if (!v.length || !/^voice\//.test(v[0].voice_path)) throw new Error('no voice note saved');
    eq(await dad.evaluate(() => !!document.querySelector('audio.m-voice')), true, 'the voice note plays in the chat');
    // the person taking equipment signs on the screen
    const item = await ev(dad, 'S.inventory[0].id'), taker = await ev(dad, "activeUsers().find(u => u.role === 'worker').id");
    await ev(dad, `Acts['inv.issue']({ id: '${item}' })`); await wait(250);
    const pad = await dad.$('#modal-form canvas.sign-pad'), b = await pad.boundingBox();
    await dad.mouse.move(b.x + 20, b.y + 30); await dad.mouse.down(); await dad.mouse.move(b.x + 120, b.y + 60, { steps: 8 }); await dad.mouse.move(b.x + 200, b.y + 25, { steps: 8 }); await dad.mouse.up();
    await dad.waitForFunction(() => document.querySelector('#modal-form [data-blob-field]')?.blob, { timeout: 5000 });
    await submit(dad, { user: taker, qty: 1, note: 'Signed test' }); await wait(900);
    const sg = await sql("select signature_path from inventory_issues where note = 'Signed test'");
    if (!sg.length || !/^signatures\//.test(sg[0].signature_path)) throw new Error('no signature saved');
  });
  await check('farm map: a place, and a report that saves where it was sent from', async () => {
    await dad.browserContext().overridePermissions('http://localhost:8800', ['geolocation']);
    await dad.setGeolocation({ latitude: 0.3476, longitude: 32.5825, accuracy: 9 });
    await ev(dad, "go('map')"); await wait(400);
    await act(dad, '[data-act="map.add"]'); await wait(600);
    await act(dad, '#modal-form [data-act="map.here"]');
    await dad.waitForFunction(() => document.querySelector('#modal-form [name=lat]').value, { timeout: 5000 });
    await submit(dad, { name: 'Main kraal', kind: 'kraal' }); await wait(800);
    eq((await sql("select count(*)::int n from farm_places where name = 'Main kraal' and status = 'ok'"))[0].n, 1, 'place saved');
    eq(await dad.evaluate(() => document.querySelectorAll('#farm-map .leaflet-interactive').length >= 1), true, 'the place shows on the map');
    // a daily report picks up the location by itself
    await ev(dad, "ui.section = S.sections[0].id; Acts['liv.report']()"); await wait(300);
    await dad.waitForFunction(() => document.querySelector('#modal-form [data-gps] [name=lat]').value, { timeout: 5000 });
    await submit(dad, { comments: 'Report with location' }); await wait(800);
    const r = (await sql("select lat, lng, gps_acc from daily_reports where comments = 'Report with location'"))[0];
    eq(`${r.lat}/${r.lng}/${r.gps_acc}`, '0.3476/32.5825/9', 'the report keeps where it was sent from');
  });
  await check('checklists: the owner makes one, a worker fills it in, a "no" is a problem', async () => {
    await ev(dad, "go('checks')"); await wait(300);
    await act(dad, '[data-act="checks.new"]'); await wait(250);
    await dad.evaluate(() => { const f = document.querySelector('#modal-form'); f.lbl_0.value = 'Water troughs full'; f.lbl_1.value = 'Cows counted'; f.kind_1.value = 'number'; });
    await submit(dad, { title: 'Morning kraal check', about: 'Before milking' }); await wait(800);
    const cl = (await sql("select id, jsonb_array_length(items) n from checklists where title = 'Morning kraal check'"))[0];
    eq(cl.n, 2, 'empty rows are left out');
    await ev(kato, `reload().then(() => { go('checks'); Acts['checks.fill']({ id: '${cl.id}' }); })`); await wait(500);
    await kato.evaluate(() => { const f = document.querySelector('#modal-form'); f.querySelector('.yesno label.no input').checked = true; f.querySelector('input[type=number]').value = '40'; });
    await submit(kato, {}); await wait(800);
    const run = (await sql('select problems, answers from checklist_runs where checklist_id = $1', [cl.id]))[0];
    eq(run.problems, 1, 'the "no" counts as a problem');
    eq((await sql("select count(*)::int n from notifications where text like 'Morning kraal check: Water troughs full%'"))[0].n >= 1, true, 'the owner side is told');
  });
  await check('back on the first page stays and asks for a second press', async () => {
    const fresh = await person('dev@example.test', 'testpass123');
    await fresh.evaluate(() => history.back()); await wait(350);
    const s = await fresh.evaluate(() => ({ view: ui.view, main: !!document.querySelector('#main'), toast: [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|') }));
    eq(s.main && s.view, 'home', 'still in the app'); if (!/back again/.test(s.toast)) throw new Error('no "press back again" message: ' + s.toast);
    await wait(2900); eq(await fresh.evaluate(() => !!history.state && !history.state.edge), true, 'guard step comes back after the wait');
    await fresh.browserContext().close();
  });

  await dad.bringToFront(); await dad.screenshot({ path: require('path').join(require('os').tmpdir(), 'e2e-owner.png') });
  console.log(ok.join('\n')); console.log(bad.length ? bad.join('\n') : '\nAll steps passed.');
  console.log(errors.length ? 'PAGE ERRORS:\n' + [...new Set(errors)].join('\n') : 'No page errors.');
  await browser.close(); process.exit(bad.length || errors.length ? 1 : 0);
})();
