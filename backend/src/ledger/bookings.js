// Works out the money of a booking with the settings of the company, or with those it kept from an earlier save.
import { AppError } from '../lib/errors.js';
import { percentOf } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { ChargeField, CityTax, ServiceTemplate } from '../models/charges.js';
import { Currency } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { Vendor } from '../models/Vendor.js';
import { workOutBooking } from './charges.js';
import { amountsOfRates, rateWarnings } from './rates.js';

const refuse = (message) => { throw new AppError(422, message); };
const same = (one, other) => String(one ?? '') === String(other ?? '');
const SIDES = ['customer', 'supplier'];

// Gives the type of an account, such as 'Income', from its id.
export async function typesOf(session, ids) {
  const accounts = await Account.find({ _id: { $in: ids } }).select('type').session(session).lean();
  return (id) => accounts.find((account) => same(account._id, id))?.type;
}

// Loads each record once, for all bookings of an invoice.
export function pricing(session, books, currency) {
  const known = new Map();
  const once = (key, load) => {
    if (!known.has(key)) known.set(key, load());
    return known.get(key);
  };
  const one = (model, id) => (id ? once(`${model.modelName} ${id}`, () => model.findById(id).session(session).lean().exec()) : null);
  const party = async (id) => {
    const found = await one(Party, id);
    if (!found) return null;
    const account = await one(Account, found.account);
    const { precision } = await once(`Currency ${account.currency}`, () => Currency.findOne({ code: account.currency }).session(session).lean().exec());
    return { ...found, account, precision, isForeign: account.currency !== currency };
  };
  // What the settings say now: the charge fields of a service, those on its form, and the rows of the template.
  const settingsOf = (service) => once(`settings ${service}`, async () => {
    const [template, fields] = [
      await ServiceTemplate.findOne({ company: books.company, service }).session(session).lean(),
      await ChargeField.find({ company: books.company, service }).session(session).lean(),
    ];
    const place = (field) => template.fields.findIndex((item) => same(item.field, field._id));
    return { fields: fields.sort((a, b) => place(a) - place(b)), shown: template.fields.filter((item) => item.shown).map((item) => item.field), template: template.charges };
  });

  // `booking` has { service, supplier, vendor, ticketType, officer, customerRate, supplierRate, amounts, cityTaxes: [{ tax, customer, supplier }],
  // officerPercent, officerAmount }, and for a hotel or a visa what its rates are multiplied by. `kept` is the booking as it was saved, when its settings still count. `seat` is a seat of a group, whose
  // cost was paid with the block. Returns what the booking stores, and the lines that it posts.
  async function price(booking, { customer: customerId, kept = null, seat = null, refund = false }) {
    const [customer, supplier, vendor, officer] = [await party(customerId), await party(booking.supplier), await one(Vendor, booking.vendor), await party(booking.officer)];
    const current = await settingsOf(booking.service);
    const settings = kept ? keptSettings(kept, current, refund) : { ...current, mappings: { customer: customer.charges, supplier: supplier.charges, officer: officer?.charges, vendor: vendor.charges, template: current.template } };
    const taxes = [];
    for (const { tax, ...typed } of booking.cityTaxes ?? []) {
      const old = kept?.charges.filter((charge) => same(charge.tax, tax)) ?? [];
      const own = await one(CityTax, tax);
      if (!own && !old.length) refuse('A city tax on this booking no longer exists. Remove it and choose another one.');
      const accountOf = (side, column) => old.find((charge) => charge.side === side)?.[column] ?? null;
      taxes.push({ ...typed, tax: old.length ? { _id: old[0].tax, name: old[0].name, amount: own?.amount ?? 0, customerCredit: accountOf('customer', refund ? 'debit' : 'credit'), supplierDebit: accountOf('supplier', refund ? 'credit' : 'debit') } : own });
    }
    let amounts = booking.amounts ?? {};
    if (seat) amounts = seatAmounts(settings.fields, amounts, taxes, seat);
    const worked = amountsOfRates(booking);
    const typedOf = (side) => (role) => amounts[settings.fields.find((field) => field.role === role)?._id]?.[side] ?? null;
    if (booking.service === 'Hotel' && booking.costing === 'Pax' && SIDES.some((side) => typedOf(side)('extraBed'))) refuse('The costing option Pax has no extra bed charge. Add it to the room charge, or choose Bed or Room.');
    const warnings = SIDES.flatMap((side) => rateWarnings(booking, side, worked, typedOf(side), { customer, supplier }[side].precision));
    const input = {
      ...settings, refund, amounts, worked, cityTaxes: taxes, ticketType: booking.ticketType, vendor: booking.vendor,
      customer: sideOf(customer, booking.customerRate, 'customer'), supplier: seat ? { account: books.accounts.seatBlocks } : sideOf(supplier, booking.supplierRate, 'supplier'),
    };
    // The commission of the officer is worked out from the fare, so the charges come first.
    const draft = workOutBooking({ ...input, typeOf: () => 'Income' });
    const commission = officerOf(booking, officer, draft, kept);
    const accounts = [...draft.lines.map((line) => line.account), commission?.expense, commission?.account].filter(Boolean);
    const { charges, lines, totals } = workOutBooking({ ...input, officer: commission, typeOf: await typesOf(session, accounts) });
    const { officer: _amount, ...stored } = totals;
    return {
      charges, lines, totals: stored, worked, warnings,
      officer: commission ?? { party: null, percent: null, base: 0, amount: 0, typedAs: '', account: null, expense: null },
      customerRate: customer.isForeign ? booking.customerRate : null, supplierRate: supplier.isForeign && !seat ? booking.supplierRate : null,
    };
  }

  // Earned at the sale, on the customer's fare in company currency, to the whole rupee.
  function officerOf(booking, officer, { charges }, kept) {
    if (!officer) return null;
    const before = kept && same(kept.officer?.party, officer._id) ? kept.officer : null;
    const percent = booking.officerPercent ?? before?.percent ?? officer.commission ?? 0;
    const base = charges.filter((charge) => charge.side === 'customer' && charge.role === 'main').reduce((sum, charge) => sum + charge.companyAmount, 0);
    const amount = booking.officerAmount ?? percentOf(base, percent);
    if (amount && officer.isForeign) refuse(`${officer.name} is kept in ${officer.account.currency}. A commission is owed in ${currency}, so choose another sales officer, or set the commission to 0.`);
    const typedAs = (booking.officerAmount ?? null) !== null ? 'amount' : (booking.officerPercent ?? null) !== null ? 'percent' : '';
    return { party: officer._id, percent, base, amount, typedAs, account: before?.account ?? officer.account._id, expense: before?.expense ?? books.accounts.officerCommission };
  }

  // Whether the settings give this booking other accounts, percentages or values than those it kept.
  async function isOutdated(booking, customerId) {
    const text = (charges) => charges.filter((charge) => charge.field && (charge.shown || charge.amount)).map((charge) => [charge.field, charge.side, charge.formula, charge.typedAs ? '' : charge.value, charge.debit, charge.credit].map((one) => String(one ?? '')).join()).sort().join(';');
    try {
      return text((await price(inputOf(booking), { customer: customerId, seat: booking.block ? seatOf(booking) : null })).charges) !== text(booking.charges);
    } catch (error) {
      if (error instanceof AppError) return true;
      throw error;
    }
  }

  return { price, party, one, settingsOf, isOutdated };
}

// One side of a calculation: the account of the party, and its rate when that is in another currency.
export function sideOf({ account, precision, isForeign, name }, rate, side) {
  if (isForeign && !rate) refuse(`${name} is kept in ${account.currency}. Enter the exchange rate of the ${side}.`);
  return { account: account._id, currency: account.currency, ...(isForeign && { rate, precision }) };
}

// A seat of a group: the fare of the supplier is its share of the block. Everything else the supplier asks for is in the price of the group.
function seatAmounts(fields, amounts, taxes, seat) {
  for (const field of fields) {
    const typed = amounts[field._id] ?? {};
    if (field.role !== 'main' && (typed.supplier || typed.supplierPercent)) refuse(`${field.name}: a seat from a PNR block has no other supplier charges. Include it in the group cost, or enter a debit note.`);
  }
  if (taxes.some((tax) => tax.supplier)) refuse('A city tax on a seat from a PNR block has no supplier amount. Include it in the group cost, or enter a debit note.');
  taxes.forEach((tax) => { tax.supplier = 0; });
  return Object.fromEntries(fields.map((field) => {
    const { supplierPercent: _percent, ...typed } = amounts[field._id] ?? {};
    return [field._id, { ...typed, ...(field.supplier && { supplier: field.role === 'main' ? seat.cost : 0 }) }];
  }));
}
export const seatOf = (booking) => ({ cost: booking.charges.find((charge) => charge.side === 'supplier' && charge.role === 'main')?.amount ?? 0 });

// The settings that a booking kept, in the shape of the current ones: each row under the level that it came from.
function keptSettings({ charges, ticketType: _type }, current, refund) {
  const own = charges.filter((charge) => charge.field);
  const fields = [...new Set(own.map((charge) => String(charge.field)))].map((id) => {
    const sides = own.filter((charge) => same(charge.field, id));
    const [{ field, name, role, refundOnly, owed }] = sides;
    const service = current.fields.find((item) => same(item._id, id))?.service ?? current.fields[0]?.service;
    return { _id: field, name, role, refundOnly, service, payable: owed, active: true, ...Object.fromEntries(SIDES.map((side) => [side, sides.find((charge) => charge.side === side)?.effect ?? ''])) };
  });
  const mappings = {};
  for (const charge of own.filter((one) => one.level)) {
    const off = { active: false, exclude: false, debit: null, credit: null, value: null };
    (mappings[charge.level] ??= []).push({ field: charge.field, vendor: null, ticketType: null, refund, formula: charge.formula, customer: off, supplier: off, [charge.side]: { ...charge.row, active: true, value: charge.value } });
  }
  return { fields, shown: own.filter((charge) => charge.shown).map((charge) => charge.field), mappings, template: current.template };
}

// What staff typed on a saved booking, as the form would send it.
export function inputOf(booking) {
  const amounts = {};
  for (const charge of booking.charges.filter((one) => one.field && ['amount', 'percent'].includes(one.typedAs))) {
    const own = (amounts[charge.field] ??= {});
    if (charge.typedAs === 'amount') own[charge.side] = charge.amount;
    else own[`${charge.side}Percent`] = charge.value;
  }
  const taxes = [...new Set(booking.charges.filter((charge) => charge.tax).map((charge) => String(charge.tax)))];
  const { party: officer = null, percent, amount, typedAs } = booking.officer ?? {};
  return {
    service: booking.service, supplier: booking.supplier, vendor: booking.vendor, ticketType: booking.ticketType, customerRate: booking.customerRate, supplierRate: booking.supplierRate, amounts,
    cityTaxes: taxes.map((tax) => ({ tax, ...Object.fromEntries(SIDES.map((side) => [side, booking.charges.find((charge) => same(charge.tax, tax) && charge.side === side)?.amount ?? 0])) })),
    officer, officerPercent: typedAs === 'percent' ? percent : null, officerAmount: typedAs === 'amount' ? amount : null,
    ...Object.fromEntries(['rates', 'counts', 'checkIn', 'checkOut', 'costing', 'rooms', 'extraBeds'].map((key) => [key, booking[key]])),
  };
}

// The lines of a stored booking, or of a row of a refund, from its own charges. They are never worked out again.
export function linesOfBooking(booking, { customer, supplier }, isRefund = false) {
  const balances = new Map();
  const partyLines = [];
  const add = (account, amount) => balances.set(String(account), (balances.get(String(account)) ?? 0) + amount);
  for (const charge of booking.charges.filter((one) => one.amount)) {
    const [account, rate] = charge.side === 'customer' ? [customer, booking.customerRate] : [supplier, booking.supplierRate];
    for (const [column, id] of [['debit', charge.debit], ['credit', charge.credit]]) {
      if (rate && same(id, account)) partyLines.push({ account: id, debit: 0, credit: 0, [column]: charge.companyAmount, foreignAmount: charge.amount, rate });
      else add(id, column === 'debit' ? charge.companyAmount : -charge.companyAmount);
    }
  }
  if (booking.officer?.amount) {
    const amount = isRefund ? -booking.officer.amount : booking.officer.amount;
    add(booking.officer.expense, amount);
    add(booking.officer.account, -amount);
  }
  return [...partyLines, ...[...balances].filter(([, balance]) => balance).map(([account, balance]) => ({ account, debit: Math.max(balance, 0), credit: Math.max(-balance, 0) }))];
}
