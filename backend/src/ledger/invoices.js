// What a sale invoice does to the ledger. Every booking has an entry of its own, so changing one leaves the others alone.
// Section 7 of ACCOUNTING.md has the rules. Each function runs inside the caller's transaction, after openBooks.
import { recordChange } from '../lib/audit.js';
import { dateText } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import { foreignText, moneyText, rateText } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Booking, BookingPosting, PRICE_FIELDS, travellersOf } from '../models/Booking.js';
import { Invoice } from '../models/Invoice.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { Currency } from '../models/lists.js';
import { OpeningCheque } from '../models/OpeningCheque.js';
import { Party } from '../models/Party.js';
import { PnrBlock } from '../models/PnrBlock.js';
import { Receipt } from '../models/Receipt.js';
import { Refund } from '../models/Refund.js';
import { detailsOf, isRecord, SERVICE_NAMES, vendorName } from '../models/serviceDetails.js';
import { BookingCategory, DynamicField, FlightClass, Gds, IataNumber, TicketType, TourDocument, VisitType } from '../models/sharedLists.js';
import { User } from '../models/User.js';
import { Vendor } from '../models/Vendor.js';
import { changeDay, fitAllocations, openItems } from './allocations.js';
import { inputOf, linesOfBooking, pricing, seatOf } from './bookings.js';
import { balancesByBranch } from './partyBalance.js';
import { freeSeat, nextSeat, takeSeat } from './pnrBlocks.js';
import { liveEntries, postDocument, reverseEntries } from './posting.js';
import { nightsOf } from './rates.js';
import { settleSale } from './receipts.js';

const refuse = (message, fields) => { throw new AppError(422, message, fields); };
const same = (one, other) => String(one ?? '') === String(other ?? '');
const total = (list, value) => list.reduce((sum, item) => sum + value(item), 0);
const currencyOf = (request) => request.branch.company.currency;

// The bookings that are in force. A voided ticket is not: it only has its charge.
export const bookingsOf = (session, invoice) => Booking.find({ invoice: invoice._id, removed: false, voided: null }).sort('position').session(session);
export const voidedOf = (session, invoice) => Booking.find({ invoice: invoice._id, voided: { $ne: null } }).sort('position').session(session);
export const isVoidPart = (part) => part.endsWith(' void'); // the charge for a void has an entry of its own
// The refunds of an invoice or a booking that are not deleted.
export const refundsOf = (session, filter) => Refund.find({ state: { $ne: 'deleted' }, ...filter }).sort('number').session(session);
export const dateOf = (invoice, booking) => booking.ownDate || invoice.adjustmentDate;
export const nameOf = (booking) => `${SERVICE_NAMES[booking.service]} ${booking.number || booking.position}`;
// "Example/One, Example/Two and 3 more"
const someOf = (names) => (names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', '));
export const isForeign = (bookings) => bookings.some((booking) => booking.customerRate || booking.supplierRate);

// Everything about a booking that its ledger entry and its posted figures depend on. Who travels is in it,
// because reports count them. A corrected name, a PNR or a remark is not.
// A refund and its rows are read in the same way.
export function contentOf(invoice, booking) {
  const charges = booking.charges.filter((one) => one.amount).map((one) => [one.field ?? one.tax, one.side, one.amount, one.companyAmount, one.debit, one.credit].join()).sort();
  const { party, amount, account, expense } = booking.officer ?? {};
  const people = peopleOf(invoice, booking).map((one) => `${one._id} ${one.type}`).sort();
  return [dateOf(invoice, booking), invoice.date, invoice.customer, invoice.branchRate, invoice.groupRate, booking.supplier, booking.vendor, booking.ticketType, booking.block, booking.customerRate, booking.supplierRate, party, amount, amount ? account : '', amount ? expense : '', ...people, ...charges].map((one) => String(one ?? '')).join('|');
}

const peopleOf = (invoice, booking) => booking.people ?? travellersOf(booking, invoice.passengers);

// ---------- The ledger ----------
// Keeps what a booking was worth in its entry. `more` says what it belongs to when it is a refund, or the charge for a void.
export async function copyFigures(session, invoice, booking, entry, more = {}) {
  const price = { ...booking.toObject(), ...more.price };
  await BookingPosting.create([{
    ...Object.fromEntries(PRICE_FIELDS.map((key) => [key, price[key]])),
    company: invoice.company, branch: invoice.branch, invoice: invoice._id, booking: booking._id, service: booking.service, customer: invoice.customer, branchRate: entry.branchRate, groupRate: entry.groupRate,
    entry: entry._id, entryNumber: entry.number, date: entry.date, documentDate: entry.documentDate, sign: 1, people: peopleOf(invoice, booking).map((one) => one.toObject()), ...more.fields,
  }], { session });
}

export async function postBookings(session, request, books, invoice, bookings, reason) {
  const branch = request.branches.find((one) => one._id.equals(invoice.branch)) ?? refuse(`${invoice.number} is in a branch that is not assigned to you, or is switched off. Ask your administrator if you need it.`);
  const accountOf = async (party) => (await Party.findById(party).session(session)).account;
  const saved = [];
  for (const booking of bookings) {
    checkReady(booking);
    const date = dateOf(invoice, booking);
    await checkOldNumber(session, invoice, booking, date);
    const description = describe(invoice, booking);
    const lines = linesOfBooking(booking, { customer: await accountOf(invoice.customer), supplier: booking.block ? books.accounts.seatBlocks : await accountOf(booking.supplier) }).map((line) => ({ ...line, description }));
    const [entry] = await postDocument(session, request, books, {
      kind: 'invoice', typeName: 'Sale invoice', document: invoice._id, documentNumber: invoice.number, documentDate: invoice.date, date, version: invoice.postings, reason,
      entries: [{ branch, part: String(booking._id), service: booking.service, branchRate: invoice.branchRate, groupRate: invoice.groupRate, lines }],
    });
    await copyFigures(session, invoice, booking, entry);
    saved.push(entry);
  }
  return saved;
}

export const describe = (invoice, booking, name = nameOf(booking)) => [name, someOf(peopleOf(invoice, booking).map((one) => one.name))].filter(Boolean).join(', ');

// A booking without a price is a mistake, and one without a cost may be: staff confirm that.
function checkReady(booking) {
  const { totals, noCost } = booking;
  const name = nameOf(booking);
  if (!totals.customer.net && !totals.supplier.net) refuse(`${name} has no amounts yet. Enter its charges first.`);
  if (!totals.supplier.net && !noCost) refuse(`${name} has no supplier cost. Enter it, or tick "There is no supplier cost".`);
}

// The booking status is a label: only the state of the invoice decides what posts.
export const pendingWarnings = (bookings) => bookings.filter((one) => one.status === 'Pending').map((one) => `${nameOf(one)} is still Pending. Its amounts count in the accounts from now on.`);

// A ticket that was cancelled on a later date still counts until then, so the same number cannot start again before it.
async function checkOldNumber(session, invoice, booking, date) {
  if (!booking.numbers.length) return;
  const others = await Booking.find({ company: invoice.company, numbers: { $in: booking.numbers }, _id: { $ne: booking._id } }).distinct('_id').session(session);
  if (!others.length) return;
  const mirrors = await JournalEntry.find({ part: { $in: others.map(String) }, reverses: { $ne: null } }).populate('reverses', 'date').session(session).lean();
  const free = mirrors.filter((mirror) => mirror.date > mirror.reverses.date).map((mirror) => mirror.date).sort().at(-1) ?? '';
  if (date < free) refuse(`${nameOf(booking)} was cancelled on ${dateText(free)} on another invoice, and still counts until then. Give this one an adjustment date of ${dateText(free)} or later.`);
}

// Cancels the entries of some bookings, each on its own date or on `from`, and notes the same in the posted figures.
export async function cancel(session, request, books, entries, reason, from) {
  const saved = [];
  const moved = new Map();
  for (const entry of entries) {
    const { saved: [mirror], date } = await reverseEntries(session, request, books, [entry], reason, from);
    saved.push(mirror);
    if (date > entry.date) moved.set(entry.part, date);
    const posted = await BookingPosting.findOne({ entry: entry._id }).session(session).lean();
    if (!posted) continue;
    const { _id, __v, ...copy } = posted;
    await BookingPosting.create([{ ...copy, entry: mirror._id, entryNumber: mirror.number, date, sign: -1, reverses: _id, sameDay: date === entry.date }], { session });
  }
  return { saved, moved };
}

// A seat of a group gets its cost when it is sold. The booking keeps its own settings.
export async function takeSeats(session, request, books, invoice, bookings) {
  const prices = pricing(session, books, currencyOf(request));
  for (const booking of bookings.filter((one) => one.block)) {
    const seat = await takeSeat(session, invoice, booking, dateOf(invoice, booking));
    booking.seat = seat.number;
    if (seatOf(booking).cost !== seat.cost) booking.set(await prices.price(inputOf(booking), { customer: invoice.customer, kept: booking.toObject(), seat }));
  }
}

// An invoice is worth its bookings in force, and what was charged for voids.
export async function setTotals(session, invoice, bookings) {
  const all = [...bookings, ...(await voidedOf(session, invoice)).map((one) => one.voided)];
  invoice.set({ total: total(all, (one) => one.totals.customer.companyNet), payable: total(all, (one) => one.totals.supplier.companyNet) });
}
const saveAll = async (session, bookings) => { for (const booking of bookings) await booking.save({ session }); };

export async function postInvoice(session, request, books, invoice, bookings, reason = '') {
  if (invoice.type === 'Quotation') refuse(`${invoice.number} is a quotation, so it never posts. Make a booking from it first.`);
  if (!bookings.length) refuse('Add at least one booking before you post this invoice.', { bookings: 'Add at least one booking.' });
  invoice.postings += 1;
  invoice.state = 'posted';
  await takeSeats(session, request, books, invoice, bookings);
  const saved = await postBookings(session, request, books, invoice, bookings, reason);
  await setTotals(session, invoice, bookings);
  await saveAll(session, bookings);
  for (const receipt of await Receipt.find({ invoice: invoice._id, state: 'posted' }).sort('_id').session(session)) await settleSale(session, request, books, receipt, reason);
  return saved;
}

export async function unpostInvoice(session, request, books, invoice, bookings, reason) {
  const from = await changeDay(session, books, invoice._id);
  const { saved } = await cancel(session, request, books, await liveEntries(session, invoice._id), reason, from);
  for (const booking of bookings) { await freeSeat(session, booking); booking.seat = null; }
  await fitAllocations(session, request, books, invoice._id, reason, from);
  await saveAll(session, bookings);
  invoice.state = 'draft';
  return saved;
}

// Which entries a correction cancels, and the day from which all of it counts. `before` is what each posted booking held, by its id.
export async function planCorrection(session, books, invoice, bookings, before, from = '') {
  const entries = (await liveEntries(session, invoice._id)).filter((entry) => !isVoidPart(entry.part));
  let changed = bookings.filter((booking) => before.get(String(booking._id)) !== contentOf(invoice, booking));
  const stays = new Set(bookings.filter((booking) => !changed.includes(booking)).map((booking) => String(booking._id)));
  let old = entries.filter((entry) => !stays.has(entry.part));
  const dayOf = async () => [from, await changeDay(session, books, invoice._id, old)].sort().at(-1);
  let day = await dayOf();
  // In another currency the whole invoice counts from one day, because its rate belongs to all of it.
  if (old.length && isForeign(bookings) && old.some((entry) => day > entry.date) && changed.length < bookings.length) {
    [changed, old] = [bookings, entries];
    day = await dayOf();
  }
  return { changed, old, day };
}

// The new version of what was cancelled on a later day counts from that day. `moved` has those days.
export function moveDates(invoice, bookings, changed, moved) {
  const late = changed.filter((booking) => (moved.get(String(booking._id)) ?? '') > dateOf(invoice, booking));
  if (late.length && (isForeign(bookings) || late.length === bookings.length)) {
    invoice.adjustmentDate = [...moved.values()].sort().at(-1);
    for (const booking of bookings) booking.ownDate = '';
  } else for (const booking of late) booking.ownDate = moved.get(String(booking._id));
}

export async function correctInvoice(session, request, books, invoice, bookings, { before, reason, oldBlocks = new Map(), removed = [], plan }) {
  const { changed, old, day } = plan ?? await planCorrection(session, books, invoice, bookings, before);
  if (!changed.length && !old.length) return [];
  const { saved, moved } = await cancel(session, request, books, old, reason, day);
  moveDates(invoice, bookings, changed, moved);

  for (const booking of removed) { await freeSeat(session, booking); booking.seat = null; }
  for (const booking of changed) {
    const block = oldBlocks.get(String(booking._id));
    if (block && !same(block, booking.block)) { await freeSeat(session, booking, block); booking.seat = null; }
  }
  await takeSeats(session, request, books, invoice, changed);
  invoice.postings += 1;
  saved.push(...await postBookings(session, request, books, invoice, changed, reason));
  await setTotals(session, invoice, bookings);
  await saveAll(session, [...bookings, ...removed]);
  await fitAllocations(session, request, books, invoice._id, reason, day);
  return saved;
}

// The cost of a block changed after some of its seats were sold. `day` is the day that all of it counts from.
export async function seatsOfOthers(session, request, books, block) {
  const seats = block.seats.filter((seat) => seat.state === 'sold');
  const bookings = await Booking.find({ _id: { $in: seats.map((seat) => seat.booking) } }).session(session);
  const plans = [];
  for (const invoice of await Invoice.find({ _id: { $in: bookings.map((one) => one.invoice) } }).sort('number').session(session)) {
    const own = await bookingsOf(session, invoice);
    const before = new Map(own.map((one) => [String(one._id), contentOf(invoice, one)]));
    const text = await invoiceText(session, invoice, own);
    const prices = pricing(session, books, currencyOf(request));
    for (const booking of own) {
      const seat = seats.find((one) => same(one.booking, booking._id));
      const wanted = seat && { supplier: block.supplier, vendor: booking.vendor };
      if (seat) booking.set({ supplier: wanted.supplier, ...await prices.price({ ...inputOf(booking), ...wanted }, { customer: invoice.customer, kept: booking.toObject(), seat }) });
    }
    const plan = await planCorrection(session, books, invoice, own, before);
    if (!plan.changed.length) continue;
    if (invoice.locked) refuse(`A seat of this block is sold on ${invoice.number}, which is locked. Unlock it first.`);
    await mustNotBeRefunded(session, plan.changed);
    plans.push({ invoice, own, before, text, plan });
  }
  return plans;
}
export async function correctSeats(session, request, books, plans, day, reason) {
  for (const { invoice, own, before, text } of plans) {
    const plan = await planCorrection(session, books, invoice, own, before, day);
    const saved = await correctInvoice(session, request, books, invoice, own, { before, reason, plan });
    await finishChange(session, request, invoice, own, { action: 'Corrected', reason, before: text, saved });
  }
}

// ---------- Refunds of a sale ----------
// A refund copied the accounts, the rates and the limits of its booking, so that one stays as it was.
export async function mustNotBeRefunded(session, bookings, withDrafts = false) {
  const ids = bookings.map((one) => one._id);
  const refund = (await refundsOf(session, { 'rows.booking': { $in: ids } })).find((one) => (withDrafts || one.state === 'posted') && one.rows.some((row) => !row.removed && ids.some((id) => id.equals(row.booking))));
  if (!refund) return;
  const booking = bookings.find((one) => refund.rows.some((row) => !row.removed && one._id.equals(row.booking)));
  refuse(`${nameOf(booking)} was refunded on ${refund.number}. ${refund.state === 'posted' ? 'Unpost that refund first, or enter a debit or credit note' : 'Delete that refund first'}.`, { bookings: `${nameOf(booking)} was refunded on ${refund.number}.` });
}

// ---------- Checks ----------
// The digits of a ticket number, so that dashes and spaces make no difference.
export const digitsOf = (number) => number.replace(/[^0-9a-z]/gi, '').toUpperCase();

export async function checkDuplicates(session, books, invoice, bookings) {
  const seen = new Map();
  for (const booking of bookings) {
    for (const number of booking.numbers) {
      if (seen.has(number)) refuse(`Ticket ${booking.number || number} is on this invoice twice. Correct one of the numbers.`, { bookings: `Ticket ${number} is on this invoice twice.` });
      seen.set(number, booking);
    }
  }
  if (invoice.type === 'Quotation') return;
  const elsewhere = async (filter) => (await Booking.find({ company: books.company, removed: false, voided: null, invoice: { $ne: invoice._id }, ...filter }).populate('invoice', 'number type state branch').session(session).lean())
    .filter((one) => one.invoice.type !== 'Quotation' && one.invoice.state !== 'deleted');
  const inBranch = (one) => one.invoice.branch.equals(invoice.branch);
  const twice = (await elsewhere({ numbers: { $in: [...seen.keys()] } })).find((one) => !books.rules.get('sameTicketOtherBranch') || inBranch(one));
  if (twice) refuse(`Ticket ${twice.number} is already on ${twice.invoice.number}. Correct the number, or remove it there first.`, { bookings: `Ticket ${twice.number} is already on ${twice.invoice.number}.` });
  if (!books.rules.get('duplicatePnr')) return;
  const pnrs = [...new Set(bookings.map((one) => one.pnr).filter(Boolean))];
  const pnr = (await elsewhere({ pnr: { $in: pnrs } })).find(inBranch);
  if (pnr) refuse(`PNR ${pnr.pnr} is already on ${pnr.invoice.number} in this branch. Add the tickets there, or correct the PNR.`, { bookings: `PNR ${pnr.pnr} is already on ${pnr.invoice.number}.` });
}

// What a customer uses of the credit limit: the balance in every branch, and cheques that the bank did not clear yet.
export async function creditUsed(session, books, customer, withOpening = true) {
  const balance = total(await balancesByBranch([customer.account], {}, session), (row) => row.balance);
  const cheques = total(await Receipt.find({ target: customer.account, purpose: 'customer-receipt', state: 'posted', chequeNumber: { $ne: '' }, chequeStatus: { $ne: 'Cleared' } }).session(session).lean(), (one) => one.amount);
  const older = total(await OpeningCheque.find({ party: customer._id, out: false, status: { $in: ['Processing', 'In transit'] } }).session(session).lean(), (one) => one.amount);
  const opening = withOpening ? 0 : total((await openItems({ accounts: [customer.account], session })).filter((item) => item.kind === 'opening'), (item) => (item.side === 'debit' ? 1 : -1) * item.openCompany);
  return balance + cheques + older - opening;
}

// Refuses or warns when the invoice takes the customer over the limit. `used` is what they used before a correction, when they were the customer already.
export async function checkCredit(session, books, customerId, used = null) {
  const customer = await Party.findById(customerId).session(session).lean();
  if (customer.creditLimit === null || customer.creditLimit === undefined) return [];
  const withOpening = Boolean(books.rules.get('creditLimitWithOpening')) || !books.rules.get('creditLimit');
  const now = await creditUsed(session, books, customer, withOpening);
  if (now <= customer.creditLimit || (used !== null && now <= used[withOpening ? 'all' : 'own'])) return [];
  const message = `${customer.name} would use ${moneyText(now)}, and the credit limit is ${moneyText(customer.creditLimit)}. That is ${moneyText(now - customer.creditLimit)} too much.`;
  if (books.rules.get('creditLimit') || books.rules.get('creditLimitWithOpening')) refuse(`${message} Take a payment first, or raise the limit on the page of the customer.`);
  return [message];
}
export async function usedBefore(session, books, customerId) {
  const customer = await Party.findById(customerId).session(session).lean();
  return { all: await creditUsed(session, books, customer), own: await creditUsed(session, books, customer, false) };
}

// The seat that a draft would get now, only to show its cost.
export async function likelySeat(session, books, invoice, booking) {
  const block = await PnrBlock.findOne({ _id: booking.block, company: books.company, state: 'posted' }).session(session);
  if (!block) refuse('Choose a PNR group from the list.', { bookings: 'Choose a PNR group from the list.' });
  if (!block.branch.equals(invoice.branch)) refuse(`The block ${block.title} belongs to another branch, and its seats are sold there.`);
  const held = block.seats.find((seat) => same(seat.booking, booking._id));
  const seat = held ?? await nextSeat(session, block, invoice.customer);
  return { block, seat: seat ?? block.seats[0], isFree: Boolean(seat) };
}

// ---------- History ----------
const STATES = { draft: 'Draft', posted: 'Posted', deleted: 'Deleted' };

// Everything of an invoice in words. Each amount is a line of its own, so the history shows the old and the new one.
export async function invoiceText(session, invoice, bookings) {
  const known = new Map();
  const nameIn = async (model, id, show = (one) => one.name) => {
    if (!id) return '';
    const key = `${model.modelName} ${id}`;
    if (!known.has(key)) { const found = await model.findById(id).session(session).lean(); known.set(key, found ? show(found) : ''); }
    return known.get(key);
  };
  const customer = await Party.findById(invoice.customer).session(session).lean();
  const text = {
    'Invoice type': invoice.type, Status: STATES[invoice.state], Locked: invoice.locked ? 'Yes' : 'No', 'May be corrected once by': await nameIn(User, invoice.permission?.user, (one) => one.username), 'Payment mode': invoice.mode, 'Invoice date': dateText(invoice.date), 'Adjustment date': dateText(invoice.adjustmentDate),
    Customer: customer.name, 'Visit type': await nameIn(VisitType, invoice.visitType), 'Print name': invoice.printName, SPO: await nameIn(Party, invoice.officer), Staff: await nameIn(Party, invoice.staff),
    'Client XO': invoice.clientXo, Remarks: invoice.remarks, 'IATA number': await nameIn(IataNumber, invoice.iataNumber),
    'Customer exchange rate': invoice.customerRate ? rateText(invoice.customerRate) : '', 'Branch exchange rate': rateText(invoice.branchRate), 'Group exchange rate': rateText(invoice.groupRate),
    ...Object.fromEntries(invoice.passengers.map((pax, index) => [`Passenger ${index + 1}`, [pax.name, pax.type, pax.passport && `passport ${pax.passport}`, pax.passportExpiry && `valid until ${dateText(pax.passportExpiry)}`, pax.cnic, pax.phone, pax.email, pax.ntn].filter(Boolean).join(', ')])),
    ...(invoice.voucherOff && { 'Public voucher link': 'Switched off' }), Total: moneyText(invoice.total), Payable: moneyText(invoice.payable),
  };
  for (const [index, { document, reference, status, count }] of invoice.documents.entries()) text[`Document ${index + 1}`] = [await nameIn(TourDocument, document), reference, status, count && `${count} documents`].filter(Boolean).join(', ');
  if (invoice.state === 'posted') {
    const item = (await openItems({ accounts: [customer.account], settled: true, session })).find((one) => one.document.equals(invoice._id));
    text.Due = moneyText(item?.openCompany ?? 0);
  }
  for (const booking of await voidedOf(session, invoice)) {
    const { date, own, reason, totals, charges } = booking.voided;
    const sides = [];
    for (const [side, party, rate] of [['customer', customer, booking.customerRate], ['supplier', await Party.findById(booking.supplier).session(session).lean(), booking.supplierRate]]) {
      const charge = charges.find((one) => one.side === side);
      sides.push(`${side} ${charge && rate ? `${await foreignTextOf(session, party, charge.amount, rate)}, ` : ''}${moneyText(totals[side].companyNet)}`);
    }
    text[`${SERVICE_NAMES[booking.service]} ${booking.position}: voided`] = [booking.number, dateText(date), ...sides, own && 'cancelled by us', reason].filter(Boolean).join(', ');
  }
  for (const booking of bookings) {
    const title = `${SERVICE_NAMES[booking.service]} ${booking.position}`;
    const supplier = await Party.findById(booking.supplier).session(session).lean();
    const classes = [];
    for (const route of booking.routes) classes.push(await nameIn(FlightClass, route.flightClass));
    const routes = (list) => list.map((one) => [`${one.from}-${one.to}`, one.airline + one.flight, dateText(one.date), one.departure, one.arrival, one.fareBasis].filter(Boolean).join(' ')).join('; ');
    Object.assign(text, {
      [`${title}`]: [booking.number, ...travellersOf(booking, invoice.passengers).map((one) => one.name), await nameIn(TicketType, booking.ticketType)].filter(Boolean).join(', '),
      [`${title}: supplier`]: supplier?.name, [`${title}: ${vendorName(booking.service).toLowerCase()}`]: await nameIn(Vendor, booking.vendor), [`${title}: adjustment date`]: dateText(dateOf(invoice, booking)), [`${title}: issue date`]: dateText(booking.issueDate),
      [`${title}: PNR`]: booking.pnr, [`${title}: XO`]: booking.xo, [`${title}: document type`]: booking.documentType, [`${title}: sector`]: booking.sector, [`${title}: GDS`]: await nameIn(Gds, booking.gds), [`${title}: tour code`]: booking.tourCode,
      [`${title}: category`]: await nameIn(BookingCategory, booking.category), [`${title}: booking status`]: booking.status, [`${title}: remarks`]: booking.remarks, [`${title}: routes`]: routes(booking.routes),
      [`${title}: flight classes`]: classes.filter(Boolean).join(', '),
      [`${title}: conjunction tickets`]: booking.conjunctions.map((one) => [one.number, routes(one.routes)].filter(Boolean).join(' ')).join('; '), [`${title}: no supplier cost`]: booking.noCost ? 'Confirmed' : '',
      [`${title}: PNR group`]: booking.block ? [await nameIn(PnrBlock, booking.block, (one) => one.title), booking.seat && `seat ${booking.seat}`].filter(Boolean).join(', ') : '',
      [`${title}: customer rate`]: booking.customerRate ? rateText(booking.customerRate) : '', [`${title}: supplier rate`]: booking.supplierRate ? rateText(booking.supplierRate) : '',
    });
    for (const [key, [label, kind]] of Object.entries(detailsOf(booking.service))) {
      if (['number', 'status'].includes(key)) continue;
      const value = isRecord(kind) ? await nameIn(kind, booking[key]) : kind === 'day' ? dateText(booking[key]) : booking[key];
      text[`${title}: ${label.toLowerCase()}`] = value === null || value === undefined ? '' : String(value);
    }
    if (booking.service === 'Hotel') text[`${title}: nights`] = String(nightsOf(booking));
    if (booking.flights.length) text[`${title}: flights`] = booking.flights.map((one) => [one.sector, one.flight, dateText(one.date), one.departure, one.arrival, dateText(one.arrivalDate)].filter(Boolean).join(' ')).join('; ');
    for (const [side, party] of [['customer', customer], ['supplier', supplier]]) {
      for (const [name, rate] of Object.entries(booking.toObject().rates?.[side] ?? {}).filter(([, value]) => (value ?? null) !== null)) text[`${title}: ${name} rate, ${side}`] = moneyText(rate, await precisionOf(session, party));
    }
    for (const { field, value } of booking.dynamicFields) text[`${title}: ${await nameIn(DynamicField, field)}`] = value;
    for (const charge of booking.charges.filter((one) => one.amount)) {
      const rate = charge.side === 'customer' ? booking.customerRate : booking.supplierRate;
      const amount = rate ? `${await foreignTextOf(session, charge.side === 'customer' ? customer : supplier, charge.amount, rate)}, ${moneyText(charge.companyAmount)}` : moneyText(charge.amount);
      text[`${title}: ${charge.name}, ${charge.side}`] = `${amount}${charge.formula && !['amount', 'rate'].includes(charge.typedAs) ? ` (${charge.value / 100}%)` : ''}${charge.typedAs === 'amount' && ['Hotel', 'Visa'].includes(booking.service) ? ' (typed)' : ''}`;
    }
    const { party, amount, percent } = booking.officer ?? {};
    if (party) text[`${title}: commission of the sales officer`] = `${await nameIn(Party, party)}, ${moneyText(amount)}${percent ? ` (${percent / 100}%)` : ''}`;
    text[`${title}: customer total`] = moneyText(booking.totals.customer.companyNet);
    text[`${title}: supplier total`] = moneyText(booking.totals.supplier.companyNet);
  }
  return text;
}
async function precisionOf(session, party) {
  const { currency } = await Account.findById(party.account).session(session).lean();
  return (await Currency.findOne({ code: currency }).session(session).lean()).precision;
}
async function foreignTextOf(session, party, foreignAmount, rate) {
  const { currency } = await Account.findById(party.account).session(session).lean();
  const { precision } = await Currency.findOne({ code: currency }).session(session).lean();
  return foreignText({ foreignAmount, rate }, currency, precision);
}

// Saves the invoice, and records what changed with old and new values in the same transaction.
export async function finishChange(session, request, invoice, bookings, { action, reason, before, saved = [] }) {
  await invoice.save({ session });
  await recordChange(session, request, {
    module: invoice.type === 'Quotation' ? 'Quotation' : 'Sale invoice', reference: invoice.number, document: invoice._id, action, before, after: await invoiceText(session, invoice, bookings), reason,
    branch: request.assignedBranches.find((branch) => branch._id.equals(invoice.branch)), ...(saved.length && { version: invoice.postings, entries: saved.map((entry) => entry.number) }),
  });
}
