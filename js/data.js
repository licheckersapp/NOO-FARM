'use strict';
/* Roles, permissions and the sample data the prototype starts with.
   All dates are relative to "today", so the demo always looks fresh. */

const ROLES = {
  developer: { label: 'Developer (Admin)', blurb: 'Technical helper. Sees everything the owner sees, plus system tools. Every admin action is shown in the audit trail.' },
  owner: { label: 'Owner', blurb: 'Full control of the farm.' },
  admin: { label: 'Admin', blurb: 'Same power as the developer. Only the developer can give this role.' },
  manager: { label: 'Farm manager', blurb: 'Runs the daily work. The owner chooses exactly what a manager may do.' },
  worker: { label: 'Worker', blurb: 'Does daily jobs. Can add and fix records, but can never delete anything.' },
};
const ROLE_ORDER = ['developer', 'owner', 'admin', 'manager', 'worker'];
const isTop = role => ['developer', 'owner', 'admin'].includes(role);

/* "locked" = this role can never have the permission, whatever anyone toggles. */
const PERMS = [
  { k: 'see_finance', g: 'Money', label: 'See money records', hint: 'Money in, money out and the balance.' },
  { k: 'add_finance', g: 'Money', label: 'Add money records', hint: 'A manager’s records wait for the owner to check them.' },
  { k: 'approve_finance', g: 'Money', label: 'Check and approve money records', hint: 'The second pair of eyes. Only the owner side can do this.', locked: ['manager', 'worker'] },
  { k: 'set_prices', g: 'Money', label: 'Change product prices', hint: 'Milk price, egg price and so on. Old prices are kept.' },
  { k: 'see_payroll', g: 'People', label: 'See all worker payments', hint: 'Without this, a worker only sees their own payments.' },
  { k: 'pay_workers', g: 'People', label: 'Record worker payments', hint: 'Needs a transaction ID for mobile money or bank.' },
  { k: 'manage_people', g: 'People', label: 'Add or remove people', hint: 'Removing needs a written reason.', locked: ['worker'] },
  { k: 'manage_access', g: 'People', label: 'Change what people can do', hint: 'This page. Owner side only.', locked: ['manager', 'worker'] },
  { k: 'add_records', g: 'Farm', label: 'Add farm records', hint: 'Daily reports, births, deaths, sales, treatments, milk.' },
  { k: 'edit_records', g: 'Farm', label: 'Edit records', hint: 'Allowed, but every change is shown and saved. Nothing is deleted.' },
  { k: 'void_records', g: 'Farm', label: 'Cancel (void) a record', hint: 'Needs a reason. The record stays visible, crossed out.', locked: ['manager', 'worker'] },
  { k: 'assign_tasks', g: 'Work', label: 'Give tasks to people', hint: 'The person gets a notice (SMS if no smartphone).' },
  { k: 'verify_tasks', g: 'Work', label: 'Confirm that work is done', hint: 'Looks at the photo proof. Cannot confirm their own proof.' },
  { k: 'manage_inventory', g: 'Work', label: 'Change the equipment list', hint: 'Add items, count stock, give items to people.' },
  { k: 'see_credentials', g: 'Safety', label: 'See private documents', hint: 'Farm papers, licences and credentials.' },
  { k: 'see_audit', g: 'Safety', label: 'See the audit trail', hint: 'Who did what, and when.' },
];
const permLocked = (perm, role) => !!PERMS.find(p => p.k === perm)?.locked?.includes(role);

function defaultPerms(role) {
  const all = Object.fromEntries(PERMS.map(p => [p.k, true]));
  const none = Object.fromEntries(PERMS.map(p => [p.k, false]));
  if (isTop(role)) return all;
  const on = role === 'manager'
    ? ['see_finance', 'add_finance', 'add_records', 'edit_records', 'assign_tasks', 'verify_tasks', 'manage_inventory']
    : ['add_records', 'edit_records'];
  return { ...none, ...Object.fromEntries(on.map(k => [k, true])) };
}

const EVENT_TYPES = {
  birth: { label: 'Birth', sign: 1, tone: 'ok' },
  purchase: { label: 'Bought', sign: 1, tone: 'info' },
  sale: { label: 'Sold', sign: -1, tone: 'acc' },
  death: { label: 'Death', sign: -1, tone: 'bad' },
  out: { label: 'Moved out / used', sign: -1, tone: 'mute' },
};
const EXPENSE_CATS = ['Medicine', 'Feed', 'Wages', 'Slashing & land work', 'Fuel', 'Vet fees', 'Transport', 'Equipment & repairs', 'Livestock purchase', 'Other'];
const INCOME_CATS = ['Milk', 'Cattle sales', 'Goat sales', 'Sheep sales', 'Hens & eggs', 'Turkey sales', 'Other income'];
const TASK_COLUMNS = [['todo', 'To do'], ['review', 'Waiting for a check'], ['done', 'Done and confirmed']];
const SCHEDULE_TYPES = { deworm: 'Deworming', spray: 'Spraying', vaccine: 'Vaccination', medicine: 'Medicine', other: 'Other' };
const INV_CATS = ['Tools', 'Materials', 'Machines', 'Medicines', 'Feed & supplies'];
const DOC_CATS = ['Farm photos', 'Medicines', 'Credentials', 'Receipts', 'Other'];

function seedState() {
  const T = today();
  const d = n => addDays(T, -n);
  const ts = (n, hh = 8, mm = 0) => { const x = parseYmd(d(n)); x.setHours(n === 0 ? Math.min(hh, 6) : hh, mm, 0, 0); return x.toISOString(); };

  /* ----- people ----- */
  const mk = (id, name, role, email, phone, smartphone, wage, sinceDays) => ({
    id, name, handle: name.split(' ')[0].toLowerCase(), role, email, phone, smartphone, status: 'active',
    since: d(sinceDays), wage, perms: defaultPerms(role),
  });
  const users = [
    mk('u_dad', 'Dad', 'owner', 'dad@noo.farm', '+256 700 000 001', true, 0, 2000),
    mk('u_dev', 'Danmark', 'developer', 'dev@noo.farm', '+256 700 000 002', true, 0, 300),
    mk('u_kato', 'Kato Joseph', 'manager', 'kato@noo.farm', '+256 700 000 003', true, 600000, 900),
    mk('u_sarah', 'Sarah Nakato', 'worker', 'sarah@noo.farm', '+256 700 000 004', true, 250000, 600),
    mk('u_moses', 'Moses Okello', 'worker', 'moses@noo.farm', '+256 700 000 005', false, 220000, 700),
    mk('u_peter', 'Peter Mugisha', 'worker', 'peter@noo.farm', '+256 700 000 006', true, 250000, 400),
    mk('u_grace', 'Grace Atim', 'worker', 'grace@noo.farm', '+256 700 000 007', true, 250000, 500),
    { ...mk('u_joel', 'Joel Ssemakula', 'worker', 'joel@noo.farm', '+256 700 000 008', true, 220000, 800), status: 'removed',
      removal: { reason: 'Misconduct', note: 'Sample: sold feed without permission. Final pay settled.', ts: ts(60), by: 'u_dad' } },
  ];

  /* ----- livestock ----- */
  const secDefs = [
    ['cattle', 'Cattle', '🐄', [['Bulls', 7], ['Castrates', 10], ['Cows', 38], ['Male calves', 34, { young: true, sex: 'm' }], ['Female calves', 53, { young: true, sex: 'f' }]]],
    ['goats', 'Goats', '🐐', [['Bucks', 6], ['Does', 41], ['Kids', 23, { young: true }]]],
    ['sheep', 'Sheep', '🐑', [['Rams', 4], ['Ewes', 36], ['Lambs', 19, { young: true }]]],
    ['hens', 'Hens & chickens', '🐓', [['Layers', 180], ['Growers', 60, { young: true }], ['Cockerels', 14]]],
    ['turkeys', 'Turkeys', '🦃', [['Toms', 5], ['Hens', 18], ['Poults', 12, { young: true }]]],
  ];
  const sections = secDefs.map(([id, name, icon, cats]) => ({
    id, name, icon,
    cats: cats.map(([n, target, x]) => ({ id: `${id}-${slug(n)}`, name: n, target, base: target, ...x })),
  }));
  const cid = (sec, name) => `${sec}-${slug(name)}`;
  const events = [
    { id: 'e1', ts: ts(1, 6, 30), date: d(1), cat: cid('cattle', 'Male calves'), type: 'birth', qty: 1, note: 'Male calf born from a local cow.', by: 'u_grace' },
    { id: 'e2', ts: ts(6, 7, 10), date: d(6), cat: cid('goats', 'Kids'), type: 'death', qty: 1, note: 'Pneumonia. Treated twice.', by: 'u_peter' },
    { id: 'e3', ts: ts(9, 12), date: d(9), cat: cid('goats', 'Does'), type: 'sale', qty: 2, note: 'Sold at the Saturday market.', by: 'u_kato', price: 900000, buyer: 'Saturday market buyer', vis: 'team', photos: [samplePhoto('animal', 21), samplePhoto('animal', 22)] },
    { id: 'e4', ts: ts(12, 9), date: d(12), cat: cid('sheep', 'Lambs'), type: 'birth', qty: 3, note: 'Three lambs, all healthy.', by: 'u_sarah' },
    { id: 'e5', ts: ts(14, 10), date: d(14), cat: cid('hens', 'Layers'), type: 'purchase', qty: 30, note: 'New layers from the hatchery.', by: 'u_kato', price: 600000 },
    { id: 'e6', ts: ts(20, 11), date: d(20), cat: cid('cattle', 'Castrates'), type: 'sale', qty: 2, note: 'Sold to a butcher.', by: 'u_dad', price: 3400000, buyer: 'Butcher in town', vis: 'owner', photos: [samplePhoto('animal', 23)] },
    { id: 'e7', ts: ts(8, 8), date: d(8), cat: cid('turkeys', 'Poults'), type: 'birth', qty: 4, note: '', by: 'u_grace' },
  ].map(e => ({ status: 'ok', edits: [], ...e }));
  // Counts are derived: base + events. Fix each base so today's counts equal the targets above.
  sections.forEach(s => s.cats.forEach(c => {
    c.base = c.target - events.filter(e => e.cat === c.id).reduce((a, e) => a + EVENT_TYPES[e.type].sign * e.qty, 0);
    delete c.target;
  }));

  const sp = (n, ago, by) => ({ data: samplePhoto('animal', n), ts: ts(ago, 9), by });
  const sick = [
    { id: 's1', sec: 'cattle', cat: cid('cattle', 'Male calves'), qty: 1, animal: '', problem: 'Foot rot', signs: 'Limping on the front left foot, swelling above the hoof.', treatment: 'Penicillin', since: d(3), status: 'treating', by: 'u_grace', photos: [sp(11, 3, 'u_grace')], edits: [] },
    { id: 's2', sec: 'cattle', cat: cid('cattle', 'Female calves'), qty: 1, animal: '', problem: 'ECF (East Coast fever)', signs: 'Salivating, swollen glands, not eating on pasture.', treatment: 'Parvexon Plus + OTC 20%', since: d(3), status: 'treating', by: 'u_grace', photos: [sp(12, 3, 'u_grace'), sp(13, 0, 'u_grace')], edits: [] },
    { id: 's3', sec: 'cattle', cat: cid('cattle', 'Cows'), qty: 1, animal: 'Ear tag 14', problem: 'Eye infection', signs: 'Watery red eye, keeps it half closed.', treatment: 'Penicillin', since: d(2), status: 'recovering', by: 'u_grace', photos: [sp(14, 2, 'u_grace')], edits: [] },
    { id: 's4', sec: 'goats', cat: cid('goats', 'Does'), qty: 1, animal: '', problem: 'Mange', signs: 'Hair loss and scratching.', treatment: 'Acaricide spray', since: d(10), status: 'recovered', by: 'u_peter', photos: [sp(15, 10, 'u_peter')], edits: [] },
  ];

  const checks = { kraal: true, clean: true, calves: true, feed: true };
  const reports = [
    { id: 'r1', sec: 'cattle', date: d(1), ts: ts(1, 18), by: 'u_grace', snapshot: { total: 142 }, birthsM: 1, birthsF: 0, treatments: 'Calf (m): penicillin against foot rot. Calf (f): Parvexon Plus + OTC 20% against ECF. All recovering positively.', checks, pasture: 'Pasture available', water: true, comments: 'A male calf was born from a local cow.', photos: [], edits: [] },
    { id: 'r2', sec: 'cattle', date: d(0), ts: ts(0, 6, 40), by: 'u_grace', snapshot: { total: 142 }, birthsM: 0, birthsF: 0, treatments: 'Cow: penicillin against eye infection. Calf (m): penicillin against foot rot. Calf (f): remained behind with the sick-paddock group.', checks: { ...checks, feed: false }, pasture: 'Pasture available', water: true, comments: 'A female weaner that started ECF treatment yesterday missed returning this evening. It was last seen salivating, with no concentration on pasture intake.', photos: [], edits: [] },
  ];

  const sched = (id, sec, type, name, product, every, lastAgo, time, notify) => ({
    id, sec, type, name, product, every, last: d(lastAgo), next: addDays(d(lastAgo), every), time, notify, edits: [],
  });
  const schedules = [
    sched('h1', 'cattle', 'deworm', 'Deworm all cattle', 'Albendazole', 60, 55, '07:00', ['u_dad', 'u_kato']),
    sched('h2', 'cattle', 'spray', 'Weekly acaricide spray', 'Acaricide', 7, 5, '06:30', ['u_kato', 'u_grace']),
    sched('h3', 'goats', 'spray', 'Weekly acaricide spray', 'Acaricide', 7, 9, '06:30', ['u_kato', 'u_peter']),
    sched('h4', 'cattle', 'vaccine', 'FMD vaccination', 'FMD vaccine', 365, 330, '08:00', ['u_dad', 'u_kato']),
    sched('h5', 'goats', 'deworm', 'Deworm all goats', 'Albendazole', 90, 40, '07:00', ['u_kato']),
    sched('h6', 'cattle', 'medicine', 'ECF treatment, second dose (female calf)', 'Parvexon Plus', 3, 1, '07:00', ['u_kato', 'u_grace']),
    sched('h7', 'hens', 'vaccine', 'Newcastle disease vaccine', 'Newcastle vaccine', 90, 70, '06:00', ['u_kato', 'u_sarah']),
  ];

  /* ----- production ----- */
  const am = [15, 16, 15, 14, 16, 17, 15, 16, 15, 14, 16, 15, 16, 15];
  const pm = [14, 13, 15, 14, 14, 15, 14, 13, 15, 14, 14, 15, 14, 13];
  const milk = am.map((a, i) => ({ id: uid('m'), date: d(13 - i), am: a, pm: pm[i], cows: 12, by: 'u_grace', edits: [] }));
  const products = [
    { id: 'p_milk', name: 'Milk', unit: 'litre', price: 800, perDay: 30, history: [{ ts: ts(120), price: 700, by: 'u_dad' }, { ts: ts(45), price: 800, by: 'u_dad' }], edits: [] },
    { id: 'p_eggs', name: 'Eggs', unit: 'tray of 30', price: 11000, perDay: 4.5, history: [{ ts: ts(90), price: 11000, by: 'u_dad' }], edits: [] },
  ];
  const plots = [
    { id: 'l1', name: 'North pasture', use: 'Napier grass', acres: 12, planted: d(200), harvest: '', status: 'Growing', edits: [] },
    { id: 'l2', name: 'Maize field', use: 'Maize', acres: 8, planted: d(40), harvest: addDays(T, 80), status: 'Growing', edits: [] },
    { id: 'l3', name: 'Bean plot', use: 'Beans', acres: 3, planted: d(25), harvest: addDays(T, 45), status: 'Growing', edits: [] },
    { id: 'l4', name: 'Banana plantation', use: 'Bananas', acres: 5, planted: d(700), harvest: '', status: 'Harvesting', edits: [] },
    { id: 'l5', name: 'Paddock A', use: 'Grazing', acres: 20, planted: '', harvest: '', status: 'Needs slashing', edits: [] },
  ];

  /* ----- money ----- */
  const ledger = [];
  const L = (type, cat, amount, ago, desc, by, o = {}) => ledger.push({
    id: o.id || uid('f'), type, cat, amount, date: d(ago), desc, by, txId: o.tx || '', receipt: null,
    createdAt: ts(o.entered ?? ago, 15), status: o.status || 'approved', reviewNote: o.note || '', reviewedBy: o.status === 'pending' ? null : 'u_dad',
    reviewedAt: o.status === 'pending' ? null : ts(o.entered ?? ago, 17), evId: o.ev || null, payId: o.pay || null, edits: o.edits || [],
  });
  [[21, 168000], [14, 171200], [7, 165600], [1, 172000]].forEach(([a, v]) => L('in', 'Milk', v, a, 'Weekly milk sales', 'u_kato', { tx: 'MP' + (260000 + a * 37) }));
  L('in', 'Hens & eggs', 330000, 5, 'Egg sales, week 47', 'u_kato', { tx: 'MP262841' });
  L('in', 'Cattle sales', 3400000, 20, 'Sold 2 castrates to butcher', 'u_dad', { ev: 'e6', tx: 'BK778120' });
  L('in', 'Goat sales', 900000, 9, 'Sold 2 does at market', 'u_kato', { ev: 'e3', tx: 'MP261530' });
  L('out', 'Livestock purchase', 600000, 14, 'Bought 30 layers', 'u_kato', { ev: 'e5', tx: 'MP260991' });
  L('out', 'Medicine', 185000, 2, 'Penicillin 10 vials and OTC 20%', 'u_kato', { status: 'pending', tx: 'MP262977' });
  L('out', 'Medicine', 240000, 16, 'Parvexon Plus, 3 vials', 'u_kato', { tx: 'MP260412' });
  L('out', 'Medicine', 310000, 40, 'Dewormer for cattle', 'u_kato', { tx: 'MP255300' });
  L('out', 'Feed', 760000, 4, 'Maize bran, 20 bags', 'u_kato', { tx: 'MP262610' });
  L('out', 'Feed', 400000, 25, 'Hay bales', 'u_kato', { tx: 'MP258010' });
  L('out', 'Slashing & land work', 150000, 3, 'Slashing Paddock A, 3 casual workers', 'u_kato', { status: 'pending' });
  L('out', 'Slashing & land work', 120000, 30, 'Slashing north pasture', 'u_kato', { tx: 'MP254417' });
  L('out', 'Fuel', 90000, 6, 'Diesel for the tractor', 'u_kato', { status: 'queried', note: 'Which day was the tractor used? The receipt photo is unclear.' });
  L('out', 'Vet fees', 120000, 11, 'Vet visit: calf with ECF', 'u_kato', { tx: 'MP260100' });
  L('out', 'Transport', 60000, 9, 'Transport of goats to market', 'u_kato', { tx: 'MP261520' });
  L('out', 'Equipment & repairs', 85000, 18, 'Repair water trough pipes', 'u_kato', { tx: 'MP259333', edits: [{ ts: ts(17, 9), by: 'u_dad', changes: [{ field: 'amount', label: 'Amount', from: 80000, to: 85000 }] }] });
  L('out', 'Medicine', 150000, 45, 'Deworming drug (entered late)', 'u_kato', { entered: 1, tx: 'MP250010' });

  const payments = [];
  const pay = (worker, amount, ago, period, method, tx, status, extra = {}) => {
    const id = uid('pay');
    payments.push({ id, worker, amount, paidOn: d(ago), time: '09:15', period, method, txId: tx, recordedAt: ts(ago, 9, 30), by: 'u_dad', status, confirmedAt: status !== 'recorded' ? ts(ago, 14) : null, confirmedBy: null, confirmMode: null, note: '', edits: [], ...extra });
    L('out', 'Wages', amount, ago, `${period}: ${users.find(u => u.id === worker).name}`, 'u_dad', { pay: id, tx });
  };
  pay('u_kato', 600000, 28, 'October salary', 'Mobile money', 'MP256001', 'matched', { confirmedBy: 'u_kato', confirmMode: 'self' });
  pay('u_sarah', 250000, 28, 'October salary', 'Mobile money', 'MP256002', 'matched', { confirmedBy: 'u_sarah', confirmMode: 'self' });
  pay('u_moses', 220000, 28, 'October salary', 'Mobile money', 'MP256003', 'confirmed', { confirmedBy: 'u_kato', confirmMode: 'proxy', note: 'Moses has no smartphone. Kato confirmed with a photo of the SMS.' });
  pay('u_peter', 250000, 28, 'October salary', 'Mobile money', 'MP256004', 'matched', { confirmedBy: 'u_peter', confirmMode: 'self' });
  pay('u_grace', 250000, 28, 'October salary', 'Mobile money', 'MP256005', 'matched', { confirmedBy: 'u_grace', confirmMode: 'self' });
  pay('u_moses', 70000, 4, 'Extra shift, week 47', 'Mobile money', 'MP262500', 'recorded');

  /* ----- work ----- */
  const tasks = [
    { id: 't1', title: 'Slash the north pasture', notes: 'Cut the grass short along the whole fence line.', assignee: 'u_moses', by: 'u_dad', due: d(0), priority: 'high', status: 'review', repeat: 'none', requireProof: true,
      proof: [{ id: 'x1', kind: 'before', data: samplePhoto('tall', 3), by: 'u_kato', onBehalf: 'u_moses', ts: ts(1, 8) }, { id: 'x2', kind: 'after', data: samplePhoto('short', 4), by: 'u_kato', onBehalf: 'u_moses', ts: ts(0, 6, 20) }],
      submittedBy: 'u_kato', submittedAt: ts(0, 6, 20), edits: [] },
    { id: 't2', title: 'Clean the kraal and milking area', notes: 'Wash the floor and clear manure.', assignee: 'u_sarah', by: 'u_kato', due: d(0), priority: 'normal', status: 'review', repeat: 'daily', requireProof: true,
      proof: [{ id: 'x3', kind: 'after', data: samplePhoto('kraal', 5), by: 'u_sarah', ts: ts(0, 6, 10) }], submittedBy: 'u_sarah', submittedAt: ts(0, 6, 10), edits: [] },
    { id: 't3', title: 'Slash Paddock A', notes: '', assignee: 'u_peter', by: 'u_dad', due: addDays(T, 2), priority: 'normal', status: 'todo', repeat: 'none', requireProof: true, proof: [], edits: [] },
    { id: 't4', title: 'Spray the goats with acaricide', notes: 'Use the pump from the store.', assignee: 'u_grace', by: 'u_kato', due: d(0), priority: 'high', status: 'todo', repeat: 'weekly', requireProof: true,
      proof: [{ id: 'x4', kind: 'after', data: samplePhoto('kraal', 9), by: 'u_grace', ts: ts(1, 16) }], backNote: 'The photo was too dark. Please take it again in daylight.', edits: [] },
    { id: 't5', title: 'Repair the water trough', notes: '', assignee: 'u_peter', by: 'u_kato', due: d(5), priority: 'normal', status: 'done', repeat: 'none', requireProof: true,
      proof: [{ id: 'x5', kind: 'after', data: samplePhoto('kraal', 11), by: 'u_peter', ts: ts(6, 15) }], submittedBy: 'u_peter', submittedAt: ts(6, 15), verifiedBy: 'u_kato', verifiedAt: ts(6, 17), edits: [] },
    { id: 't6', title: 'Count and tag the new calves', notes: '', assignee: 'u_kato', by: 'u_dad', due: addDays(T, 4), priority: 'normal', status: 'todo', repeat: 'none', requireProof: false, proof: [], edits: [] },
  ];

  const inv = (name, cat, expected, counted, unit, location, extra = {}) => ({ id: uid('i'), name, cat, expected, counted, unit, location, condition: 'Good', issued: [], checkedAt: ts(5, 10), checkedBy: 'u_kato', expiry: '', edits: [], ...extra });
  const inventory = [
    inv('Slashers', 'Tools', 4, 4, 'pcs', 'Tool store'),
    inv('Pangas', 'Tools', 18, 17, 'pcs', 'Tool store', { issued: [{ user: 'u_moses', qty: 2, ts: ts(2, 8) }] }),
    inv('Hoes', 'Tools', 15, 15, 'pcs', 'Tool store'),
    inv('Wheelbarrows', 'Tools', 4, 4, 'pcs', 'Feed store', { condition: 'One needs a new tyre' }),
    inv('Gumboots', 'Tools', 10, 10, 'pairs', 'Milking shed'),
    inv('Cement', 'Materials', 12, 12, 'bags', 'Main store'),
    inv('Spray pumps', 'Machines', 2, 2, 'pcs', 'Tool store'),
    inv('Milk cans', 'Machines', 6, 6, 'pcs', 'Milking shed'),
    inv('Penicillin', 'Medicines', 10, 6, 'vials', 'Medicine cabinet', { expiry: addDays(T, 150) }),
    inv('OTC 20%', 'Medicines', 6, 4, 'bottles', 'Medicine cabinet', { expiry: addDays(T, 20) }),
    inv('Parvexon Plus', 'Medicines', 3, 1, 'vials', 'Medicine cabinet', { expiry: addDays(T, 200) }),
    inv('Acaricide', 'Medicines', 2, 2, 'litres', 'Chemical store', { expiry: addDays(T, 300) }),
    inv('Maize bran', 'Feed & supplies', 20, 14, 'bags', 'Feed store'),
  ];

  const docs = [
    { id: 'd1', title: 'Land title (sample)', cat: 'Credentials', kind: 'file', data: null, mime: 'application/pdf', by: 'u_dad', ts: ts(200), note: 'Placeholder. Upload the real file in the full app.', priv: true, edits: [] },
    { id: 'd2', title: 'Veterinary licence (sample)', cat: 'Credentials', kind: 'file', data: null, mime: 'application/pdf', by: 'u_dad', ts: ts(150), note: '', priv: true, edits: [] },
    { id: 'd3', title: 'Medicine cabinet', cat: 'Medicines', kind: 'image', data: samplePhoto('meds', 2), mime: 'image/svg+xml', by: 'u_kato', ts: ts(5), note: 'Penicillin, OTC 20% and Parvexon Plus on the shelf.', priv: false, edits: [] },
    { id: 'd4', title: 'North pasture before slashing', cat: 'Farm photos', kind: 'image', data: samplePhoto('tall', 3), mime: 'image/svg+xml', by: 'u_kato', ts: ts(1), note: '', priv: false, edits: [] },
    { id: 'd5', title: 'North pasture after slashing', cat: 'Farm photos', kind: 'image', data: samplePhoto('short', 4), mime: 'image/svg+xml', by: 'u_kato', ts: ts(0, 6), note: '', priv: false, edits: [] },
    { id: 'd7', sec: 'cattle', title: 'Cows grazing, paddock A', cat: 'Farm photos', kind: 'image', data: samplePhoto('animal', 31), mime: 'image/svg+xml', by: 'u_grace', ts: ts(2, 10), note: 'All looking healthy.', priv: false, edits: [] },
    { id: 'd6', sec: 'cattle', title: 'Kraal after cleaning', cat: 'Farm photos', kind: 'image', data: samplePhoto('kraal', 5), mime: 'image/svg+xml', by: 'u_sarah', ts: ts(0, 6), note: '', priv: false, edits: [] },
  ];

  const stamp = (t, ids) => Object.fromEntries(ids.map(i => [i, t]));
  const farm = ['u_dad', 'u_dev', 'u_kato', 'u_sarah', 'u_grace', 'u_peter', 'u_moses'], others = (...ex) => farm.filter(i => !ex.includes(i));
  const milkers = ['u_dad', 'u_kato', 'u_sarah', 'u_grace', 'u_peter', 'u_moses'];
  const messages = [
    { id: 'c1', ch: 'general', by: 'u_dad', ts: ts(1, 9), text: 'Good morning team. Please send photos when the slashing is done.', mentions: [], delivered: stamp(ts(1, 9, 2), others('u_dad')), seen: stamp(ts(1, 9, 30), others('u_dad')) },
    { id: 'c2', ch: 'general', by: 'u_kato', ts: ts(1, 9, 20), text: 'Morning Dad. @moses is slashing the north pasture today. I will upload the photos.', mentions: ['u_moses'], replyTo: 'c1', reactions: { '👍': ['u_dad'], '🙏': ['u_moses'] }, delivered: stamp(ts(1, 9, 22), others('u_kato')), seen: stamp(ts(1, 9, 40), ['u_dad', 'u_moses']) },
    { id: 'c3', ch: 'milking', by: 'u_grace', ts: ts(0, 6, 5), text: 'Cow with ear tag 14 gave less milk this morning.', mentions: [], delivered: stamp(ts(0, 6, 6), milkers.filter(i => i !== 'u_grace')), seen: stamp(ts(0, 6, 8), ['u_kato', 'u_dad']) },
    { id: 'c4', ch: 'milking', by: 'u_kato', ts: ts(0, 6, 12), text: '@sarah please check her udder after milking.', mentions: ['u_sarah'], replyTo: 'c3', reactions: { '👀': ['u_sarah'] }, delivered: stamp(ts(0, 6, 13), milkers.filter(i => i !== 'u_kato')), seen: stamp(ts(0, 6, 15), ['u_sarah', 'u_grace']) },
    { id: 'c5', ch: 'dm:u_dad+u_kato', by: 'u_dad', ts: ts(1, 17), text: 'Kato, how many litres did we get yesterday?', mentions: [], delivered: stamp(ts(1, 17, 1), ['u_kato']), seen: stamp(ts(1, 17, 4), ['u_kato']) },
    { id: 'c6', ch: 'dm:u_dad+u_kato', by: 'u_kato', ts: ts(1, 17, 10), text: '34 litres. Two cows gave less.', mentions: [], replyTo: 'c5', delivered: stamp(ts(1, 17, 11), ['u_dad']), seen: stamp(ts(1, 17, 20), ['u_dad']) },
    { id: 'c7', ch: 'dm:u_dad+u_kato', by: 'u_dad', ts: ts(0, 5, 40), text: 'Good. Please send photos of the sick calves today.', mentions: [], reactions: {}, delivered: stamp(ts(0, 5, 41), ['u_kato']), seen: {} },
  ];

  const notes = [
    { id: uid('n'), ts: ts(0, 6, 22), to: 'u_dad', text: 'Moses’s slashing proof is ready for you to check.', go: { view: 'tasks', open: 't1' }, read: false },
    { id: uid('n'), ts: ts(0, 5, 50), to: 'u_dad', text: 'Kato added UGX 185,000 for Medicine. It waits for your check.', go: { view: 'money' }, read: false },
    { id: uid('n'), ts: ts(1, 16), to: 'u_grace', text: 'Kato sent your task back: “Spray the goats”. Photo too dark.', go: { view: 'tasks', open: 't4' }, read: false },
  ];

  const audit = [
    { id: uid('a'), ts: ts(60), by: 'u_dad', action: 'removed', entity: 'Person', summary: 'Removed Joel Ssemakula. Reason: Misconduct.' },
    { id: uid('a'), ts: ts(45), by: 'u_dad', action: 'changed', entity: 'Price', summary: 'Milk price changed from UGX 700 to UGX 800.' },
    { id: uid('a'), ts: ts(17, 9), by: 'u_dad', action: 'edited', entity: 'Money', summary: 'Edited “Repair water trough pipes”: Amount 80,000 → 85,000.' },
    { id: uid('a'), ts: ts(4, 9), by: 'u_dad', action: 'created', entity: 'Payment', summary: 'Recorded UGX 70,000 for Moses Okello (Extra shift, week 47).' },
    { id: uid('a'), ts: ts(3, 15), by: 'u_kato', action: 'created', entity: 'Money', summary: 'Added UGX 150,000 for Slashing & land work.' },
    { id: uid('a'), ts: ts(2, 15), by: 'u_kato', action: 'created', entity: 'Money', summary: 'Added UGX 185,000 for Medicine.' },
    { id: uid('a'), ts: ts(1, 16), by: 'u_kato', action: 'sent back', entity: 'Task', summary: 'Sent back “Spray the goats with acaricide”: photo too dark.' },
    { id: uid('a'), ts: ts(0, 6, 20), by: 'u_kato', action: 'created', entity: 'Task proof', summary: 'Uploaded proof for “Slash the north pasture” on behalf of Moses Okello.' },
  ];

  return {
    v: 1, meId: 'u_dad', users, sections, events, sick, reports, schedules, milk, products, plots,
    ledger, payments, tasks, inventory, docs, messages, notes, audit, reads: {},
  };
}
