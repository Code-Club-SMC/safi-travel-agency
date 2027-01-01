// What a refund does to the ledger. Each of its rows gives back a part of one booking, and has an entry of its own.
// The accounts are those of the sale turned round. Section 4 of ACCOUNTING.md has the rules, and section 8 what a refund settles.
// Each function that saves runs inside the caller's transaction, after openBooks.
import { recordChange } from '../lib/audit.js';
import { dateText } from '../lib/dates.js';
import { AppError, fieldError } from '../lib/errors.js';
import { convert, foreignText, moneyText, rateText, splitByWeight } from '../lib/money.js';
import { Booking } from '../models/Booking.js';
import { PAX_TYPES } from '../models/bookingChoices.js';
import { Invoice } from '../models/Invoice.js';
import { Party } from '../models/Party.js';
import { PartyOpening } from '../models/PartyOpening.js';
import { PnrBlock } from '../models/PnrBlock.js';
import { Refund, rowsOf } from '../models/Refund.js';
import { SERVICE_NAMES, vendorName } from '../models/serviceDetails.js';
import { TicketType } from '../models/sharedLists.js';
import { Vendor } from '../models/Vendor.js';
import { allocate, changeDay, fitAllocations, openItems } from './allocations.js';
import { linesOfBooking, pricing, sideOf, typesOf } from './bookings.js';
import { chargesOf, sumUp } from './charges.js';
import { cancel, checkCredit, copyFigures, dateOf, describe, moveDates, planCorrection, refundsOf } from './invoices.js';
import { freeSeat } from './pnrBlocks.js';
import { liveEntries, postDocument } from './posting.js';
import { amountsOfRates } from './rates.js';

const refuse = (message, fields) => { throw new AppError(422, message, fields); };
const same = (one, other) => String(one ?? '') === String(other ?? '');
const total = (list, value) => list.reduce((sum, item) => sum + value(item), 0);
const SIDES = ['customer', 'supplier'];
const idOf = (charge) => String(charge.field ?? charge.tax);
const keyOf = (charge) => `${charge.side} ${idOf(charge)}`;
export const nameOfRow = (row) => `${SERVICE_NAMES[row.service]}${row.number ? ` ${row.number}` : ''}`;

// ---------- What is left to refund ----------
// What the posted refunds gave back of some bookings: { booking id: { charge: amount, officer } }. `except` is the refund that is being changed.
export async function usedOn(session, bookings, except = null) {
  const used = new Map(bookings.map((one) => [String(one._id), { officer: 0 }]));
  for (const refund of await refundsOf(session, { 'rows.booking': { $in: bookings.map((one) => one._id) }, state: 'posted' })) {
    if (same(refund._id, except)) continue;
    for (const row of rowsOf(refund)) {
      const own = used.get(String(row.booking));
      if (!own) continue;
      for (const charge of row.charges.filter((one) => one.role !== 'keptBack')) own[keyOf(charge)] = (own[keyOf(charge)] ?? 0) + charge.amount;
      own.officer += row.officer?.amount ?? 0;
    }
  }
  return used;
}
// The charges of a booking that were sold, each with what is left of it.
export const leftOf = (booking, used) => booking.charges.filter((charge) => charge.amount).map((charge) => ({ charge, key: idOf(charge), left: charge.amount - (used[keyOf(charge)] ?? 0) }));
export const isAllRefunded = (booking, used) => leftOf(booking, used).every((one) => !one.left);

// ---------- The amounts of one row ----------
// These follow the main charge: what was a percentage of it, and what was taken off. All refunds of a booking then add up to the sale.
const follows = ({ role, formula, effect }) => role !== 'main' && Boolean(formula || effect === 'less');
const partOf = (left, returned, stays) => (returned + stays ? splitByWeight(left, [returned * 100, stays * 100])[0] : left);

// Works out what is given back of a booking. `typed` has { supplier, vendor, customerRate, supplierRate, people, seatFree, cc: { customer, supplier }, officerAmount, officerTyped,
// amounts: [{ key, customer, supplier, customerTyped, supplierTyped }] }. An empty amount is worked out. `kept` is the row as it was saved.
export async function workOutRow(session, books, prices, { invoice, booking, used, kept = null }, typed, fail) {
  const sold = leftOf(booking, used);
  const isBlock = Boolean(booking.block);
  for (const one of typed.amounts) {
    for (const side of SIDES) if (one[side] && !sold.some(({ key, charge }) => key === one.key && charge.side === side)) fail('an amount is for a charge that was not sold on this booking. Reload the page and try again.');
  }
  const parties = { customer: await prices.party(invoice.customer), supplier: await prices.party(booking.supplier) };
  const seller = parties.supplier;
  if (!same(typed.supplier, booking.supplier)) {
    parties.supplier = await prices.party(typed.supplier);
    if (isBlock) fail('a seat from a PNR block goes back to the block, so its supplier cannot change.');
    if (parties.supplier.account.currency !== seller.account.currency) fail(`${parties.supplier.name} is kept in ${parties.supplier.account.currency}, and the booking was bought in ${seller.account.currency}. Choose a supplier in the same currency.`);
  }
  const sides = {
    customer: sideOf(parties.customer, typed.customerRate, 'customer'),
    supplier: isBlock ? { account: books.accounts.seatBlocks } : sideOf(parties.supplier, typed.supplierRate, 'supplier'),
  };
  const sellerAccount = isBlock ? books.accounts.seatBlocks : seller.account._id;

  // The main charge comes first, because others follow it.
  const counts = Object.fromEntries(PAX_TYPES.map((type) => [type.toLowerCase(), typed.people.filter((one) => one.type === type).length]));
  const worked = booking.service === 'Visa' ? amountsOfRates({ ...booking.toObject(), counts }) : {};
  const amounts = new Map();
  const mains = {};
  for (const { charge, key, left } of sold.toSorted((a, b) => (b.charge.role === 'main') - (a.charge.role === 'main'))) {
    const { side } = charge;
    const given = typed.amounts.find((one) => one.key === key);
    let amount = given?.[side] ?? null;
    const precision = sides[side].precision;
    if (isBlock && side === 'supplier') {
      const whole = typed.seatFree ? left : 0;
      if (amount !== null && amount !== whole && given.supplierTyped) fail('the cost of a seat goes back to the block as a whole, or not at all. What the supplier keeps belongs in the return of the seats, or in a debit note.');
      amount = whole;
    }
    if (amount === null) {
      const main = mains[side];
      if (follows(charge) && main) amount = partOf(left, main.amount, main.left - main.amount);
      else if (charge.role === 'main' && charge.typedAs === 'rate' && worked[side]?.main) amount = Math.min(left, worked[side].main.amount);
      else amount = left;
    }
    if (amount > left) fail(`${charge.name} for the ${side}: ${left ? `only ${moneyText(left, precision)} is` : 'nothing is'} left to refund.`);
    if (charge.role === 'main') mains[side] = { amount, left };
    amounts.set(charge, { amount, isTyped: Boolean(given?.[`${side}Typed`]) || (amount === 0 && given?.[side] === 0) });
  }

  const vendor = await prices.one(Vendor, booking.vendor);
  const charges = sold.map(({ charge }) => {
    const { amount, isTyped } = amounts.get(charge);
    const { rate, precision } = sides[charge.side];
    const [debit, credit] = accountsOf(charge, booking, vendor, sellerAccount).map((account) => (charge.side === 'supplier' && same(account, sellerAccount) ? sides.supplier.account : account));
    const companyAmount = rate ? convert(amount, rate, precision) : amount;
    if (amount && !companyAmount) fail(`${charge.name} is worth less than half a paisa. Correct the amount or the rate.`);
    const { row, ...plain } = charge.toObject();
    return { ...plain, amount, companyAmount, debit, credit, typedAs: isTyped ? 'amount' : '', value: charge.typedAs === 'amount' ? null : charge.value, row: { debit: row?.credit ?? null, credit: row?.debit ?? null, exclude: row?.exclude ?? false } };
  });

  if (isBlock && typed.cc.supplier) fail('a seat from a PNR block has no CC for the supplier. What the supplier keeps belongs in the return of the seats, or in a debit note.');
  charges.push(...await keptBack(prices, { parties, sides, booking, vendor, kept: same(kept?.supplier, typed.supplier) ? kept : null }, typed.cc, fail));

  const officer = await officerOf(prices, booking, used, mains.customer, typed, fail);
  const typeOf = await typesOf(session, [...charges.flatMap((one) => [one.debit, one.credit]), officer.account, officer.expense].filter(Boolean));
  let worth;
  try {
    worth = sumUp(charges, { ...sides, officer, refund: true, typeOf });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    fail(error.message.replace(/^The/, 'the'));
  }
  const { officer: _amount, ...totals } = worth.totals;
  const warnings = [];
  if (!same(typed.supplier, booking.supplier)) warnings.push(`${parties.supplier.name} gives the money back, so it is free credit there. ${seller.name} is still owed for the sale.`);
  if (!totals.supplier.net && booking.totals.supplier.net && !isBlock && totals.customer.net) warnings.push('The supplier gives nothing back. It is better to return the supplier amounts too, and to enter what the supplier keeps as CC.');
  if (!totals.customer.net && totals.supplier.net && booking.totals.customer.net) warnings.push('The customer gets nothing back. It is better to return the customer amounts too, and to enter what you keep as CC.');
  return {
    warnings,
    row: {
      supplier: typed.supplier, vendor: typed.vendor, ticketType: booking.ticketType, customerRate: parties.customer.isForeign ? typed.customerRate : null, supplierRate: parties.supplier.isForeign && !isBlock ? typed.supplierRate : null,
      charges: charges.filter((charge) => charge.amount || charge.typedAs), officer, totals, block: booking.block, seat: booking.seat, seatFree: isBlock && typed.seatFree,
    },
  };
}

// The accounts of a charge turned round. A vendor can have its own accounts for refunds, for a charge that used those of the vendor or the template.
function accountsOf(charge, booking, vendor, supplierAccount) {
  if (['vendor', 'template'].includes(charge.level)) {
    const { side } = charge;
    const own = (vendor?.charges ?? []).filter((row) => row.refund && same(row.field, charge.field) && row[side].active && row[side].exclude === (charge.row?.exclude ?? false) && (!row.ticketType || same(row.ticketType, booking.ticketType)))
      .sort((a, b) => Boolean(b.ticketType) - Boolean(a.ticketType))[0]?.[side];
    const party = side === 'supplier' ? supplierAccount : charge.effect === 'adds' ? charge.debit : charge.credit;
    if (own) return [own.debit ?? (charge.payable ? charge.owed : party), own.credit ?? (charge.payable ? charge.owed : party)];
  }
  return [charge.credit, charge.debit];
}

// CC is only on refunds, so the sale has no accounts for it. It takes those of today, and keeps them once it is saved.
async function keptBack(prices, { parties, sides, booking, vendor, kept }, cc, fail) {
  if (!cc.customer && !cc.supplier) return [];
  const settings = await prices.settingsOf(booking.service);
  const field = settings.fields.find((one) => one.role === 'keptBack' && one.active);
  if (!field) fail('there is no charge field for what is kept back. Choose one on the Fixed charge fields page.');
  const officer = booking.officer?.party ? await prices.party(booking.officer.party) : null;
  return SIDES.filter((side) => cc[side]).map((side) => {
    const old = kept?.charges.find((one) => one.role === 'keptBack' && one.side === side);
    const { rate, precision } = sides[side];
    if (old) return { ...old.toObject(), amount: cc[side], companyAmount: rate ? convert(cc[side], rate, precision) : cc[side], typedAs: 'amount' };
    const [placed] = chargesOf({
      refund: true, fields: [field], shown: [field._id], amounts: { [field._id]: { [side]: cc[side] } }, worked: {}, cityTaxes: [], vendor: booking.vendor, ticketType: booking.ticketType, ...sides,
      mappings: { customer: parties.customer.charges, supplier: parties.supplier.charges, officer: officer?.charges, vendor: vendor?.charges, template: settings.template },
    }, side);
    return placed;
  });
}

// The commission that the sales officer gives back follows the fare that the customer gets back. What is kept back does not change it.
async function officerOf(prices, booking, used, main, typed, fail) {
  const own = booking.officer?.toObject?.() ?? booking.officer;
  if (!own?.party) return { party: null, percent: null, base: 0, amount: 0, typedAs: '', account: null, expense: null };
  const left = own.amount - used.officer;
  const amount = typed.officerAmount ?? (main ? partOf(left, main.amount, main.left - main.amount) : left);
  if (amount > left) fail(`the commission of the sales officer: ${left ? `only ${moneyText(left)} is` : 'nothing is'} left to take back.`);
  return { ...own, amount, typedAs: typed.officerTyped ? 'amount' : '' };
}

// ---------- The form ----------
// Puts a checked form on a refund of a sale invoice. Nothing is saved yet.
export async function fillRefund(session, request, books, refund, input) {
  const invoice = await Invoice.findById(refund.invoice).session(session);
  if (invoice.state !== 'posted') refuse(`${invoice.number} is not posted, so nothing can be refunded on it.`, { invoice: `${invoice.number} is not posted.` });
  if (!input.rows.length) refuse('Choose at least one booking to refund.', { rows: 'Choose at least one booking to refund.' });
  if (input.date < invoice.date) throw fieldError('date', `${invoice.number} is dated ${dateText(invoice.date)}. A refund cannot be earlier.`);
  const adjustmentDate = input.adjustmentDate || input.date;
  const isMoved = adjustmentDate !== refund.adjustmentDate;
  const old = new Map(rowsOf(refund).map((row) => [String(row._id), row]));
  refund.set({ type: input.type, date: input.date, adjustmentDate, remarks: input.remarks, customer: invoice.customer, branchRate: invoice.branchRate, groupRate: invoice.groupRate });

  const bookings = await Booking.find({ _id: { $in: input.rows.map((row) => row.booking) }, invoice: invoice._id }).session(session);
  const used = await usedOn(session, bookings, refund._id);
  const prices = pricing(session, books, request.branch.company.currency);
  const [rows, warnings] = [[], []];
  for (const [index, typed] of input.rows.entries()) {
    const booking = bookings.find((one) => one._id.equals(typed.booking)) ?? refuse('A booking of this refund no longer exists. Reload the page and try again.');
    const name = nameOfRow(booking);
    const fail = (message) => refuse(`${name}: ${message}`, { [`rows.${index}`]: `${name}: ${message}` });
    if (booking.removed || booking.voided) fail(booking.voided ? 'this ticket was voided, so there is nothing to refund.' : 'this booking was taken off the invoice.');
    if (rows.some((row) => same(row.booking, booking._id))) fail('it is on this refund twice.');
    const found = typed._id ? old.get(typed._id) ?? refuse('This refund was changed after you opened it. Reload the page and make your change again.') : null;
    const values = await checkRow(session, books, invoice, booking, typed, fail);
    const { row, warnings: own } = await workOutRow(session, books, prices, { invoice, booking, used: used.get(String(booking._id)), kept: found }, values, fail);
    if (!row.totals.customer.net && !row.totals.supplier.net) fail('nothing is given back. Enter an amount, or take the booking off this refund.');
    const ownDate = found && !isMoved ? found.ownDate : '';
    if ((ownDate || adjustmentDate) < dateOf(invoice, booking)) throw fieldError('adjustmentDate', `${name} was sold on ${dateText(dateOf(invoice, booking))}. The refund cannot count from an earlier day.`);
    rows.push({ ...(found && { _id: found._id }), booking: booking._id, service: booking.service, number: values.number, people: values.people, remarks: typed.remarks, ownDate, ...row });
    warnings.push(...own.map((one) => `${name}: ${one}`));
  }
  const drafts = (await refundsOf(session, { 'rows.booking': { $in: bookings.map((one) => one._id) }, state: 'draft', _id: { $ne: refund._id } })).map((one) => one.number);
  if (drafts.length) warnings.push(`${drafts.join(' and ')} ${drafts.length > 1 ? 'are drafts' : 'is a draft'} for the same booking. Only what is left can be posted.`);
  setRows(refund, rows);
  return { warnings, invoice };
}

// Rows that were posted once stay on the refund, marked as removed, because the reports of older days still read them.
function setRows(refund, rows) {
  const gone = refund.rows.filter((row) => row.removed || (refund.postings && !rows.some((one) => same(one._id, row._id)))).map((row) => ({ ...row.toObject(), removed: true }));
  refund.set({ rows: [...rows, ...gone] });
  refund.set({ total: total(rowsOf(refund), (row) => row.totals.customer.companyNet), payable: total(rowsOf(refund), (row) => row.totals.supplier.companyNet) });
}

async function checkRow(session, books, invoice, booking, typed, fail) {
  const mayNumber = books.rules.get('refundTicketNumber') && booking.service === 'Ticket';
  const mayParty = books.rules.get('refundSupplier');
  const supplier = typed.supplier || String(booking.supplier);
  const vendor = typed.vendor || String(booking.vendor);
  if (!mayParty && (!same(supplier, booking.supplier) || !same(vendor, booking.vendor))) fail('the supplier and vendor cannot change here. The rule checkboxes can allow it.');
  if (!await Party.exists({ _id: supplier, company: books.company, kind: 'supplier' }).session(session)) fail('choose the supplier from the list.');
  if (!await Vendor.exists({ _id: vendor, company: books.company, service: booking.service }).session(session)) fail(`choose the ${vendorName(booking.service).toLowerCase()} from the list.`);
  const travellers = invoice.passengers.filter((pax) => [booking.pax, ...booking.paxes].some((one) => one && pax._id.equals(one)));
  const chosen = typed.people ? travellers.filter((pax) => typed.people.includes(String(pax._id))) : travellers;
  if (travellers.length && !chosen.length) fail('choose at least one passenger.');
  return {
    ...typed, supplier, vendor, number: mayNumber && typed.number ? typed.number : booking.number, people: chosen.map((pax) => pax.toObject()),
    customerRate: typed.customerRate ?? booking.customerRate, supplierRate: typed.supplierRate ?? booking.supplierRate,
  };
}

// A saved refund as its form sends it back. A draft is worked out again with it before it posts, because the sale or its other refunds can have changed.
export const formOf = (refund) => ({
  type: refund.type, date: refund.date, adjustmentDate: refund.adjustmentDate, remarks: refund.remarks,
  rows: rowsOf(refund).map((row) => {
    const amounts = {};
    for (const charge of row.charges.filter((one) => one.role !== 'keptBack')) Object.assign(amounts[idOf(charge)] ??= { key: idOf(charge) }, { [charge.side]: charge.amount, [`${charge.side}Typed`]: charge.typedAs === 'amount' });
    const cc = (side) => row.charges.find((one) => one.role === 'keptBack' && one.side === side)?.amount ?? 0;
    return {
      _id: String(row._id), booking: String(row.booking), number: row.number, people: row.people.map((one) => String(one._id)), remarks: row.remarks, seatFree: row.seatFree, supplier: String(row.supplier), vendor: String(row.vendor), customerRate: row.customerRate, supplierRate: row.supplierRate,
      amounts: Object.values(amounts), cc: { customer: cc('customer'), supplier: cc('supplier') }, officerAmount: row.officer?.party ? row.officer.amount : null, officerTyped: row.officer?.typedAs === 'amount',
    };
  }),
});

// Puts the ticket of an opening refund on it, with the settings of today or those that it kept.
export async function fillOpening(session, request, books, refund, { ticket, head }) {
  const old = rowsOf(refund)[0] ?? null;
  const digits = ticket.numbers;
  const sold = digits.length && await Booking.findOne({ company: books.company, numbers: { $in: digits }, removed: false }).populate('invoice', 'number state type').session(session);
  if (sold && sold.invoice.state !== 'deleted' && sold.invoice.type !== 'Quotation') throw fieldError('ticket.number', `This ticket was sold on ${sold.invoice.number}. Use a refund invoice for it.`);
  if (ticket.issueDate && ticket.issueDate >= books.goLive) throw fieldError('ticket.issueDate', `An opening refund is for tickets from before ${dateText(books.goLive)}. Use a sale invoice and a refund invoice for this one.`);
  const adjustmentDate = head.adjustmentDate || head.date;
  if (adjustmentDate < books.goLive) throw fieldError('adjustmentDate', `The books start on ${dateText(books.goLive)}. Choose that date or a later one.`);
  const keeps = old && !ticket.refresh && same(refund.customer, head.customer) && ['supplier', 'vendor', 'ticketType'].every((key) => same(old[key], ticket[key]));
  const isMoved = adjustmentDate !== refund.adjustmentDate;
  refund.set({ ...head, adjustmentDate });
  const { lines: _lines, worked: _worked, warnings, ...priced } = await pricing(session, books, request.branch.company.currency).price(
    { ...ticket, officer: null, amounts: Object.fromEntries(ticket.amounts.map(({ field, ...typed }) => [field, typed])) }, { customer: head.customer, kept: keeps ? old.toObject() : null, refund: true },
  );
  if (!priced.totals.customer.net && !priced.totals.supplier.net) refuse('Nothing is given back. Enter the amounts of the ticket.', { 'ticket.amounts': 'Enter the amounts of the ticket.' });
  const { number, pax, paxType, supplier, vendor, ticketType, remarks, block, ...details } = ticket;
  setRows(refund, [{
    ...(old && { _id: old._id, ownDate: isMoved ? '' : old.ownDate }), service: 'Ticket', number, remarks, supplier, vendor, ticketType, ...priced, people: [{ ...(old && { _id: old.people[0]._id }), name: pax, type: paxType }], ticket: { ...details, block },
  }]);
  const twice = number && await Refund.findOne({ company: books.company, opening: true, 'rows.number': number, state: { $ne: 'deleted' }, _id: { $ne: refund._id } }).session(session);
  return [...warnings, ...(twice ? [`Ticket ${number} is also on ${twice.number}.`] : [])];
}

// ---------- The ledger ----------
async function postRows(session, request, books, refund, rows, reason) {
  const branch = request.branches.find((one) => one._id.equals(refund.branch)) ?? refuse(`${refund.number} is in a branch that is not assigned to you, or is switched off. Ask your administrator if you need it.`);
  const accountOf = async (party) => (await Party.findById(party).session(session)).account;
  const saved = [];
  for (const row of rows) {
    const date = dateOf(refund, row);
    if (row.block && row.seatFree) await freeSeat(session, { _id: row.booking }, row.block, date);
    const lines = linesOfBooking(row, { customer: await accountOf(refund.customer), supplier: row.block ? books.accounts.seatBlocks : await accountOf(row.supplier) }, true).map((line) => ({ ...line, description: describe(refund, row, nameOfRow(row)) }));
    const [entry] = await postDocument(session, request, books, {
      kind: 'refund', typeName: refund.opening ? 'Opening refund' : 'Refund invoice', document: refund._id, documentNumber: refund.number, documentDate: refund.date, date, version: refund.postings, reason,
      entries: [{ branch, part: String(row._id), service: row.service, branchRate: refund.branchRate, groupRate: refund.groupRate, lines }],
    });
    await copyFigures(session, refund, row, entry, { fields: { invoice: refund.invoice, booking: row.booking, refund: refund._id, refundRow: row._id } });
    saved.push(entry);
  }
  return saved;
}

// When a refund changes, the booking needs its seat of the group back.
async function takeSeatsBack(session, rows) {
  for (const row of rows.filter((one) => one.block && one.seatFree)) {
    const block = await PnrBlock.findById(row.block).session(session);
    const seat = block.seats.find((one) => one.number === row.seat);
    if (seat?.state !== 'free') {
      const other = seat?.booking && await Booking.findById(seat.booking).populate('invoice', 'number').session(session);
      refuse(`Seat ${row.seat} of ${block.title} is free since this refund, and was ${other ? `sold again on ${other.invoice.number}` : 'given back to the supplier or written off'}. Take that back first.`);
    }
    if (seat.cost !== row.totals.supplier.companyNet) refuse(`The cost of the seats of ${block.title} was changed since this refund. Change it back first.`);
    Object.assign(seat, { state: 'sold', booking: row.booking, freeFrom: '' });
    await block.save({ session });
  }
}

// A refund settles its own invoice first, for the customer, each supplier and the sales officer. The rest is free credit.
async function settleRefund(session, request, books, refund, reason) {
  const accountOf = async (party) => (await Party.findById(party).session(session)).account;
  const rows = rowsOf(refund);
  const once = (ids) => [...new Map(ids.map((id) => [String(id), id])).values()];
  const accounts = [await accountOf(refund.customer)];
  if (!refund.opening) for (const supplier of once(rows.filter((row) => !row.block).map((row) => row.supplier))) accounts.push(await accountOf(supplier));
  accounts.push(...once(rows.filter((row) => row.officer?.amount).map((row) => row.officer.account)));
  const sale = refund.opening ? await oldInvoiceOf(session, refund) : refund.invoice;
  if (!sale) return;
  for (const [index, account] of accounts.entries()) {
    const items = await openItems({ accounts: [account], session });
    const [used, owed] = index ? ['debit', 'credit'] : ['credit', 'debit'];
    const own = items.find((item) => item.document.equals(refund._id) && item.side === used);
    const open = items.find((item) => item.document.equals(sale) && item.side === owed && item.branch.equals(refund.branch));
    if (!own || !open) continue;
    const at = ({ document, branch }) => ({ document, branch });
    await allocate(session, request, books, { account, [used]: at(own), [owed]: at(open), amount: Math.min(own.open, open.open), reason });
  }
}
// The opening invoice of the customer with the number that staff typed.
const plain = (text) => text.replace(/\s/g, '').toUpperCase();
async function oldInvoiceOf(session, refund) {
  if (!refund.oldInvoice) return null;
  const openings = await PartyOpening.find({ party: refund.customer, branch: refund.branch, form: 'invoice', type: 'Invoice', deleted: false }).session(session);
  return openings.find((one) => plain(one.invoiceNumber) === plain(refund.oldInvoice))?._id ?? null;
}

export async function postRefund(session, request, books, refund, reason = '') {
  refund.postings += 1;
  refund.state = 'posted';
  const saved = await postRows(session, request, books, refund, rowsOf(refund), reason);
  await settleRefund(session, request, books, refund, reason);
  return saved;
}

export async function unpostRefund(session, request, books, refund, reason) {
  const from = await changeDay(session, books, refund._id);
  await takeSeatsBack(session, rowsOf(refund));
  const { saved } = await cancel(session, request, books, await liveEntries(session, refund._id), reason, from);
  await fitAllocations(session, request, books, refund._id, reason, from);
  refund.state = 'draft';
  return { saved, warnings: await creditWarning(session, books, refund) };
}

// `before` is what each posted row held, by its id, and `old` those rows as they were.
export async function correctRefund(session, request, books, refund, { before, old, reason }) {
  const rows = rowsOf(refund);
  const { changed, old: entries, day } = await planCorrection(session, books, refund, rows, before);
  if (!changed.length && !entries.length) return { saved: [], warnings: [] };
  await takeSeatsBack(session, old.filter((row) => entries.some((entry) => entry.part === String(row._id))));
  const { saved, moved } = await cancel(session, request, books, entries, reason, day);
  moveDates(refund, rows, changed, moved);
  refund.postings += 1;
  saved.push(...await postRows(session, request, books, refund, changed, reason));
  await fitAllocations(session, request, books, refund._id, reason, day);
  await settleRefund(session, request, books, refund, reason);
  return { saved, warnings: await creditWarning(session, books, refund) };
}

// The money that is owed again can take the customer over the limit. A refund that was wrong must still go, so this only warns.
async function creditWarning(session, books, refund) {
  try {
    return await checkCredit(session, books, refund.customer);
  } catch (error) {
    if (error instanceof AppError) return [error.message];
    throw error;
  }
}

// ---------- History ----------
const STATES = { draft: 'Draft', posted: 'Posted', deleted: 'Deleted' };
export async function refundText(session, books, refund, currency) {
  const { party, one } = pricing(session, books, currency);
  const customer = await party(refund.customer);
  const invoice = refund.invoice && await Invoice.findById(refund.invoice).select('number').session(session).lean();
  const text = {
    'Refund against': invoice?.number ?? refund.oldInvoice, Customer: customer.name, 'Refund type': refund.type, Status: STATES[refund.state], Locked: refund.locked ? 'Yes' : 'No', 'Refund date': dateText(refund.date), 'Adjustment date': dateText(refund.adjustmentDate), Remarks: refund.remarks,
    Total: moneyText(refund.total), Payable: moneyText(refund.payable),
  };
  if (refund.state === 'posted') {
    const item = (await openItems({ accounts: [customer.account._id], settled: true, session })).find((found) => found.document.equals(refund._id));
    text['Not used yet'] = moneyText(item?.openCompany ?? 0);
  }
  for (const row of rowsOf(refund)) {
    const title = nameOfRow(row);
    const supplier = await party(row.supplier);
    Object.assign(text, {
      [title]: row.people.map((pax) => pax.name).join(', '), [`${title}: supplier`]: supplier.name, [`${title}: ${vendorName(row.service).toLowerCase()}`]: (await one(Vendor, row.vendor))?.name, [`${title}: adjustment date`]: dateText(dateOf(refund, row)), [`${title}: remarks`]: row.remarks,
      [`${title}: customer rate`]: row.customerRate ? rateText(row.customerRate) : '', [`${title}: supplier rate`]: row.supplierRate ? rateText(row.supplierRate) : '', ...(row.ticketType && { [`${title}: ticket type`]: (await one(TicketType, row.ticketType))?.name }),
      ...(row.block && { [`${title}: the seat can be sold again`]: row.seatFree ? 'Yes' : 'No' }),
    });
    if (row.ticket) Object.assign(text, { [`${title}: PNR`]: row.ticket.pnr, [`${title}: issue date`]: dateText(row.ticket.issueDate), [`${title}: sector`]: row.ticket.sector, [`${title}: document type`]: row.ticket.documentType });
    for (const charge of row.charges.filter((found) => found.amount)) {
      const [own, rate] = charge.side === 'customer' ? [customer, row.customerRate] : [supplier, row.supplierRate];
      text[`${title}: ${charge.name}, ${charge.side}`] = rate ? `${foreignText({ foreignAmount: charge.amount, rate }, own.account.currency, own.precision)}, ${moneyText(charge.companyAmount)}` : moneyText(charge.amount);
    }
    if (row.officer?.party) text[`${title}: commission taken back`] = `${(await party(row.officer.party)).name}, ${moneyText(row.officer.amount)}`;
    text[`${title}: customer total`] = moneyText(row.totals.customer.companyNet);
    text[`${title}: supplier total`] = moneyText(row.totals.supplier.companyNet);
  }
  return text;
}

// Saves the refund, and records the change in its own history and in that of its sale invoice.
export async function finishRefund(session, request, books, refund, { action, reason, before, was = null, saved = [] }) {
  await refund.save({ session });
  const branch = request.assignedBranches.find((one) => one._id.equals(refund.branch));
  await recordChange(session, request, {
    module: refund.opening ? 'Opening refund' : 'Refund invoice', reference: refund.number, document: refund._id, action, before, after: await refundText(session, books, refund, request.branch.company.currency), reason, branch,
    ...(saved.length && { version: refund.postings, entries: saved.map((entry) => entry.number) }),
  });
  if (refund.opening) return;
  const now = figuresOf(refund);
  if (was === now) return;
  const invoice = await Invoice.findById(refund.invoice).select('number').session(session).lean();
  const label = `Refund ${refund.number}`;
  await recordChange(session, request, { module: 'Sale invoice', reference: invoice.number, document: invoice._id, action: !now ? 'Refund cancelled' : was ? 'Refund corrected' : 'Refunded', before: { [label]: was ?? '' }, after: { [label]: now }, reason, branch });
}
export const figuresOf = (refund) => (refund.state === 'posted' ? `Customer ${moneyText(refund.total)}, supplier ${moneyText(refund.payable)}: ${rowsOf(refund).map(nameOfRow).join(', ')}` : '');
