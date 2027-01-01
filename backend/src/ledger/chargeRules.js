// What a charge row may hold, checked whenever a service template, a vendor, a customer, a supplier or a sales officer is saved.
import { fieldError } from '../lib/errors.js';
import { MAX_PERCENT, moneyText } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Branch } from '../models/Branch.js';
import { ChargeField, CityTax, ServiceTemplate } from '../models/charges.js';
import { Party } from '../models/Party.js';
import { TicketType } from '../models/sharedLists.js';
import { Vendor } from '../models/Vendor.js';
import { partyIsDebited } from './charges.js';
import { isUnder } from './posting.js';

const label = (account) => `${account.code} ${account.title}`;
const same = (one, other) => String(one ?? '') === String(other ?? '');
const SIDES = [['customer', 'supplier'], ['supplier', 'customer']];
// Two rows with the same key would set the same charge twice.
export const rowKey = (row) => `${row.field} ${row.vendor ?? ''} ${row.ticketType ?? ''} ${row.refund}`;

// The accounts that charges can post to besides the party: income, expenses, advances and other liabilities. Never money, a party or capital.
export const isChargeAccount = (account, { accounts }) => (['Income', 'Expense'].includes(account.type) && !account._id.equals(accounts.exchangeDifference))
  || isUnder(account, accounts.advances) || isUnder(account, accounts.otherLiabilities);

export async function chargeAccounts(session, books, currency) {
  const taken = await Party.distinct('account', { company: books.company }).session(session); // staff and officers sit among the other liabilities
  const found = await Account.find({ company: books.company, isControl: false, active: true, personal: { $ne: true }, currency, _id: { $nin: taken } }).sort('code').select('code title type path branches').session(session).lean();
  return found.filter((account) => isChargeAccount(account, books));
}

// `owner` is 'template', 'vendor' or 'party', `service` limits a template or a vendor to its own charges, and `before` holds the rows as they were.
// A wrong row is refused with the name of its charge.
export async function checkRows(session, books, currency, rows, { service, owner, before = [] }) {
  const isVendor = owner === 'vendor';
  if (!rows.length) return [];
  const [fields, types, vendors, accounts] = [
    await ChargeField.find({ company: books.company, ...(service && { service }) }).session(session).lean(),
    await TicketType.find().session(session).lean(),
    await Vendor.find({ company: books.company, _id: { $in: rows.map((row) => row.vendor) } }).select('name service').session(session).lean(),
    await chargeAccounts(session, books, currency),
  ];
  const seen = new Set();
  for (const row of rows) {
    const field = fields.find((item) => item._id.equals(row.field));
    if (!field) throw fieldError('charges', 'A charge does not belong to this service. Remove it and choose one from the list.');
    const isTicket = field.service === 'Ticket';
    const type = types.find((item) => same(item._id, row.ticketType));
    const vendor = vendors.find((item) => same(item._id, row.vendor));
    const refuse = (message) => { throw fieldError('charges', `${[field.name, vendor?.name, type?.name, isVendor && row.refund && 'refund'].filter(Boolean).join(', ')}: ${message}`); };

    if (!field.active && !before.some((old) => same(old.field, row.field))) refuse('this charge field is switched off.');
    if (isTicket && !type && (row.ticketType || owner !== 'party')) refuse('choose the ticket type.');
    if (!isTicket && row.ticketType) refuse('only tickets have a ticket type.');
    if (row.vendor && (owner !== 'party' || vendor?.service !== field.service)) refuse('choose a vendor of this service from the list.');
    if (field.refundOnly && !row.refund) refuse('this charge is for refunds only, so it belongs with the refund charges.');
    if (!isVendor && row.refund !== field.refundOnly) refuse('there is one set of accounts here. Refunds use it with the sides swapped.');
    const key = rowKey(row);
    if (seen.has(key)) refuse('this charge is set twice. Remove one of them.');
    seen.add(key);

    if (!row.customer.active && !row.supplier.active) refuse('activate the customer side or the supplier side.');
    if (row.formula && ['main', 'extraBed'].includes(field.role)) refuse('this is a main charge, and other charges are worked out from it. It cannot have a formula.');
    if (row.formula === 'WHT AIRLINE') {
      if (!isTicket) refuse('only tickets have an airline withholding tax.');
      if (field.role === 'commission') refuse('the tax is worked out from this commission. Use PERCENTAGE instead.');
      if (row.customer.active) refuse('WHT AIRLINE is a percentage of the commission, which only the supplier side has. Switch off the customer side.');
    }
    for (const [side, other] of SIDES) {
      const { active, exclude, debit, credit, value } = row[side];
      if (!active) continue;
      if (!field[side]) refuse(`this charge has no ${side} side.`);
      if (row.formula && value === null) refuse(`enter the percentage for the ${side} side. 0 switches it off.`);
      if (row.formula && value > MAX_PERCENT) refuse('a percentage can be at most 100.');
      const chosen = [debit, credit].filter(Boolean).map((id) => accounts.find((account) => account._id.equals(id)));
      if (chosen.includes(undefined)) {
        refuse(`choose the ${side} side's account from the list. It must be an active income, expense, advance or other liability account in ${currency}.`);
      }
      if (exclude) {
        if (field.role === 'main') refuse(`this is the main charge, so the ${side} cannot be excluded.`);
        if (side === 'supplier' && field.payable) refuse('this charge is other payable, so the supplier is already left out. Untick Exclude supplier.');
        if (chosen.length < 2) refuse(`with the ${side} excluded, choose both a debit and a credit account.`);
        if (same(debit, credit)) refuse('the debit and credit accounts must be different.');
      } else if (chosen.length !== 1 || (partyIsDebited(side, field[side], row.refund) ? debit : credit)) {
        const column = partyIsDebited(side, field[side], row.refund) ? 'debit' : 'credit';
        refuse(`the ${side} must be on the ${column} side, with an account on the other one. The ${other} never appears here.`);
      }
      const owed = field.payable && chosen.find((account) => account._id.equals(field.payable));
      if (owed) refuse(`${label(owed)} is already owed this charge as other payable, so here the amount would cancel out or count twice. Choose another account for the ${side} side.`);
    }
  }
  return branchWarnings(session, books, rows, accounts);
}

// Bookings of a branch cannot use an account that is not assigned to it.
async function branchWarnings(session, books, rows, accounts) {
  const branches = await Branch.find({ company: books.company, active: true }).select('name').session(session).lean();
  const used = new Set(rows.flatMap((row) => SIDES.flatMap(([side]) => (row[side].active ? [row[side].debit, row[side].credit] : []))).filter(Boolean).map(String));
  return accounts.filter((account) => used.has(String(account._id))).flatMap((account) => {
    const without = branches.filter((branch) => !account.branches.some((id) => id.equals(branch._id))).map((branch) => branch.name);
    return without.length ? [`${label(account)} is not assigned to ${without.join(', ')}. Bookings there cannot use this charge until it is.`] : [];
  });
}

// Every row in words, for the audit trail: { 'FARE, Domestic, customer': 'Debit $CUSTOMER, credit 4110000002 Ticket sale domestic' }.
// `own` is { side, currency } of the party that the rows belong to, because its fixed values are in its own currency.
export async function rowsText(session, rows, own = {}) {
  if (!rows.length) return {};
  const ids = (key) => rows.map((row) => row[key]);
  const [fields, types, vendors, accounts] = [
    await ChargeField.find({ _id: { $in: ids('field') } }).session(session).lean(),
    await TicketType.find({ _id: { $in: ids('ticketType') } }).session(session).lean(),
    await Vendor.find({ _id: { $in: ids('vendor') } }).select('name').session(session).lean(),
    await Account.find({ _id: { $in: rows.flatMap(({ customer, supplier }) => [customer.debit, customer.credit, supplier.debit, supplier.credit]) } }).session(session).lean(),
  ];
  const text = {};
  for (const row of rows) {
    const name = [[fields, row.field], [vendors, row.vendor], [types, row.ticketType]].map(([list, id]) => list.find((item) => same(item._id, id))?.name)
      .concat(row.refund && 'refund').filter(Boolean).join(', ');
    for (const [side] of SIDES) {
      const { active, exclude, debit, credit, value } = row[side];
      if (!active) continue;
      const account = (id) => { const found = accounts.find((item) => same(item._id, id)); return found ? label(found) : `$${side.toUpperCase()}`; };
      const worth = value === null ? '' : row.formula ? `${row.formula} ${value / 100}%` : side === own.side ? `value ${own.currency.code} ${moneyText(value, own.currency.precision)}` : `value ${moneyText(value)}`;
      text[`${name}, ${side}`] = [`Debit ${account(debit)}`, `credit ${account(credit)}`, exclude && `${side} excluded`, worth || row.formula].filter(Boolean).join(', ');
    }
  }
  return text;
}

// Whether a saved value or percentage is now different. That needs a reason, like every change of an amount.
export function valuesChanged(before, after) {
  const values = (rows) => new Map(rows.filter((row) => SIDES.some(([side]) => row[side].active && row[side].value !== null))
    .map((row) => [rowKey(row), [row.formula, ...SIDES.map(([side]) => (row[side].active ? row[side].value : null))].join(' ')]));
  const now = values(after);
  return [...values(before)].some(([name, value]) => now.get(name) !== value);
}

// Which charge settings use an account, in words, or an empty text.
export async function chargeUse(session, account) {
  const rows = { $or: ['customer.debit', 'customer.credit', 'supplier.debit', 'supplier.credit'].map((path) => ({ [`charges.${path}`]: account._id })) };
  const template = await ServiceTemplate.findOne(rows).session(session);
  if (template) return `the service template for ${template.service}`;
  const vendor = await Vendor.findOne(rows).session(session);
  if (vendor) return `the charges of the vendor ${vendor.name}`;
  const party = await Party.findOne(rows).session(session);
  if (party) return `the charges of ${party.name}`;
  const tax = await CityTax.findOne({ $or: [{ customerCredit: account._id }, { supplierDebit: account._id }] }).session(session);
  if (tax) return `the city tax ${tax.name}`;
  const field = await ChargeField.findOne({ payable: account._id }).session(session);
  return field ? `the other payable charge ${field.name}` : '';
}

// Every charge row of the company, whoever it belongs to.
export async function allRows(session, books) {
  const owners = [];
  for (const model of [ServiceTemplate, Vendor, Party]) owners.push(...await model.find({ company: books.company }).select('charges').session(session).lean());
  return owners.flatMap((owner) => owner.charges);
}

// The accounts that charges post to: { used, payable }, where `payable` are those of the other payable charges.
export async function accountsInUse(session, books) {
  const own = { company: books.company };
  const used = [
    ...(await allRows(session, books)).flatMap(({ customer, supplier }) => [customer.debit, customer.credit, supplier.debit, supplier.credit]),
    ...(await CityTax.find(own).session(session).lean()).flatMap((tax) => [tax.customerCredit, tax.supplierDebit]),
  ].filter(Boolean);
  return { used, payable: await ChargeField.distinct('payable', { ...own, payable: { $ne: null } }).session(session) };
}

// An account that a charge uses, but that the settings no longer allow: { account, use, key }, where `key` is the setting to blame.
export async function lostChargeAccount(session, books) {
  const { used, payable } = await accountsInUse(session, books);
  for (const account of await Account.find({ _id: { $in: [...used, ...payable] } }).session(session)) {
    const isPayable = payable.some((id) => id.equals(account._id));
    if (isChargeAccount(account, books) && (!isPayable || isUnder(account, books.accounts.otherLiabilities))) continue;
    const key = account._id.equals(books.accounts.exchangeDifference) ? 'exchangeDifference' : account.type === 'Assets' ? 'advances' : 'otherLiabilities';
    return { account, key, use: await chargeUse(session, account) };
  }
  return null;
}

// What a template still lacks for a charge: { type, side } for each side without accounts. A ticket type that has no accounts at all is left alone.
export function missingSides(field, rows, types) {
  const wanted = field.service === 'Ticket' ? types.filter((type) => rows.some((row) => same(row.ticketType, type._id))) : [{ _id: null }];
  return wanted.flatMap((type) => SIDES.filter(([side]) => field[side] && !rows.some((row) => same(row.field, field._id) && same(row.ticketType, type._id) && row[side].active))
    .map(([side]) => [type.name, side].filter(Boolean).join(' ')));
}

