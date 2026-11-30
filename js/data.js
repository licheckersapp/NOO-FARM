'use strict';
/* Roles and the fixed lists the screens use. All farm data comes from the database. */

const ROLES = {
  developer: { label: 'Developer (Admin)', blurb: 'Technical helper. Sees everything the owner sees, plus system tools. Every admin action is shown in the audit trail.' },
  owner: { label: 'Owner', blurb: 'Full control of the farm.' },
  admin: { label: 'Admin', blurb: 'Same power as the developer. Only the developer can give this role.' },
  manager: { label: 'Farm manager', blurb: 'Runs the daily work. The owner chooses exactly what a manager may do.' },
  worker: { label: 'Worker', blurb: 'Does daily jobs. Can add and fix records, but can never delete anything.' },
};
const ROLE_ORDER = ['developer', 'owner', 'admin', 'manager', 'worker'];
const isTop = role => ['developer', 'owner', 'admin'].includes(role);

/* The list of permissions comes from the database (table `permissions`), so the app and the database always agree. */
let PERMS = [];
const permLocked = (perm, role) => !!PERMS.find(p => p.k === perm)?.locked?.includes(role);
const defaultPerms = role => permsFor(PERMS, role, {});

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
