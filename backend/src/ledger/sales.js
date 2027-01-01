// The posted bookings behind the sales reports. Section 10 of ACCOUNTING.md has the formulas.
// Every row is one posting of one booking, so a report agrees with the ledger also after a correction: a cancelled version
// is a row of its own with minus amounts, on the date on which it was cancelled. A refund takes away in every list, except
// in one that has only refunds.
import { showIn } from '../lib/money.js';
import { Booking, BookingPosting, travellersOf } from '../models/Booking.js';
import { ChargeField } from '../models/charges.js';
import { Currency } from '../models/lists.js';
import { PnrBlock } from '../models/PnrBlock.js';
import { SERVICE_NAMES } from '../models/serviceDetails.js';
import { ledgerLines, net } from './balances.js';
import { groupBy, total } from './partyReports.js';
import { NO_OFFICER } from './positions.js';

const RATE = { Branch: 'branchRate', GOC: 'groupRate' };
const same = (one, other) => String(one?._id ?? one ?? '') === String(other?._id ?? other ?? '');

// LHE-DXB-LHE, from the routes of a ticket and of its conjunction tickets.
export function sectorText(booking) {
  const routes = [booking, ...(booking.conjunctions ?? [])].flatMap((one) => one.routes ?? []).filter((route) => route.from || route.to);
  return routes.reduce((text, { from, to }, index) => (index && routes[index - 1].to === from ? `${text}-${to}` : `${text}${index ? ', ' : ''}${from}-${to}`), '');
}

// ---------- The part of each charge in a report ----------
// shortcut: these charges are known by the name they start with. One that is renamed goes to "Other". Give charge fields a report column of their own when an agency renames them.
const NAMED = { SP: 'sp', PSF: 'psf', DOF: 'dof', DIS: 'discount', KB: 'kb', 'PSF/P': 'psfp' };
const LESS = ['discount', 'kb', 'commission', 'cc']; // these take away from the total of their side
const ROLES = { main: 'fare', commission: 'commission', keptBack: 'cc' };
// A tax is a city tax, or a charge without a part of its own that is added on both sides, except SP.
const isTax = (charge, charges) => Boolean(charge.tax) || (!charge.role && charge.effect === 'adds' && charge.name.toUpperCase() !== 'SP' && charges.some((other) => other.side !== charge.side && same(other.field, charge.field) && other.effect === 'adds'));
function partOf(charge, charges) {
  if (charge.formula === 'WHT AIRLINE' || charge.name.toUpperCase() === 'WHT_AIRLINE') return 'wht';
  return ROLES[charge.role] ?? (isTax(charge, charges) ? 'taxes' : NAMED[charge.name.toUpperCase()] ?? 'other');
}

// A company amount of a posting in the currency of the report, below zero when the posting cancels another one, or is a refund in a list with sales.
export function shownIn(posting, currency) {
  const rate = posting[RATE[currency]];
  return (amount) => posting.sign * (posting.turn ?? 1) * (rate ? Math.sign(amount) * showIn(Math.abs(amount), rate) : amount);
}
// Each charge of one side by its name. What takes away is below zero, so they add up to the total of the customer or supplier.
// `hidden` is a name that goes in "Other".
export function chargesOf(posting, side, currency, hidden) {
  const show = shownIn(posting, currency);
  const charges = {};
  for (const charge of posting.charges.filter((one) => one.side === side && one.isParty && one.companyAmount)) {
    const name = charge.name.toUpperCase() === hidden ? 'Other' : charge.name;
    charges[name] = (charges[name] ?? 0) + (charge.effect === 'adds' ? 1 : -1) * show(charge.companyAmount);
  }
  return charges;
}

// The amounts of one side by part, with `taxNames` for the taxes one by one. What a part takes away is above zero too.
function partsOfSide(posting, side, show) {
  const parts = { fare: 0, taxes: 0, cityTaxes: 0, sp: 0, psf: 0, dof: 0, discount: 0, kb: 0, psfp: 0, wht: 0, commission: 0, cc: 0 };
  const taxNames = {};
  for (const charge of posting.charges.filter((one) => one.side === side && one.isParty && one.companyAmount)) {
    const part = partOf(charge, posting.charges);
    const amount = show(charge.companyAmount);
    if (part in parts) parts[part] += amount;
    if (part !== 'taxes') continue;
    if (charge.tax) parts.cityTaxes += amount;
    taxNames[charge.name] = (taxNames[charge.name] ?? 0) + amount;
  }
  return { ...parts, taxNames };
}
const sumOfParts = (parts, names) => total(names, (name) => (LESS.includes(name) ? -parts[name] : parts[name]));
const SHARED = ['fare', 'taxes', 'sp'];

// The figures of a booking. They add up in two ways, one with the fare and taxes of the customer and one with those of the supplier:
//   receivable = fare + taxes + sp + psf + dof - discount - kbPaid - ccKept + otherReceivable
//   payable    = fare + taxes + sp + psfp + wht - commission - kbReceived - ccCharged + otherPart
// What was charged for a void is in the other amounts, and in voidSold and voidCost.
// `cost...` are the supplier's own amounts, and `costOther` and `soldOther` what is left when a report shows those.
function moneyOf(posting, currency) {
  const show = shownIn(posting, currency);
  const sold = partsOfSide(posting, 'customer', show);
  const cost = partsOfSide(posting, 'supplier', show);
  const [receivable, payable, otherPayable] = [show(posting.totals.customer.companyNet), show(posting.totals.supplier.companyNet), show(posting.totals.otherPayable)];
  const ourSide = sumOfParts(sold, ['psf', 'dof', 'discount', 'kb', 'cc']);
  const theirSide = sumOfParts(cost, ['psfp', 'wht', 'commission', 'kb', 'cc']);
  const isVoid = isVoidCharge(posting);
  return {
    receivable, payable, otherPayable, income: receivable - payable - otherPayable, margin: (posting.refund ? -1 : 1) * show(posting.totals.margin) || 0, spoCommission: show(posting.officer?.amount ?? 0),
    fare: sold.fare, taxes: sold.taxes, cityTaxes: sold.cityTaxes, sp: sold.sp, ticketTotal: sold.fare + sold.taxes,
    psf: sold.psf, dof: sold.dof, discount: sold.discount, kbPaid: sold.kb, psfp: cost.psfp, wht: cost.wht, commission: cost.commission, kbReceived: cost.kb, ccKept: sold.cc, ccCharged: cost.cc, voidSold: isVoid ? receivable : 0, voidCost: isVoid ? payable : 0,
    otherReceivable: receivable - sumOfParts(sold, SHARED) - ourSide, otherPart: payable - sumOfParts(sold, SHARED) - theirSide,
    costFare: cost.fare, costTaxes: cost.taxes, costCityTaxes: cost.cityTaxes, costSp: cost.sp, soldOther: receivable - sumOfParts(cost, SHARED) - ourSide, costOther: payable - sumOfParts(cost, SHARED) - theirSide,
    yq: sold.taxNames.YQ ?? 0, costYq: cost.taxNames.YQ ?? 0,
    ...Object.fromEntries(Object.entries(sold.taxNames).map(([name, amount]) => [`tax ${name}`, amount])),
  };
}

// ---------- The rows ----------
const isVoidCharge = (posting) => posting.charges.some((charge) => charge.role === 'void');
const PEOPLE = 'code name kind phone1 officer customerType ntn salesTaxNumber city state account';
const populated = (query) => query.populate([
  { path: 'invoice', select: 'number type mode date printName officer staff clientXo remarks iataNumber visitType passengers preparedBy', populate: { path: 'officer staff iataNumber visitType', select: 'name' } },
  { path: 'booking', select: 'pax paxes visaType applyDate reference checkIn checkOut room rooms extraBeds sector category status remarks xo pnr number documentType gds tourCode issueDate routes conjunctions position dynamicFields', populate: [{ path: 'category gds visaType room', select: 'name code' }, { path: 'routes.flightClass', select: 'name' }] },
  { path: 'refund', select: 'number type date opening oldInvoice remarks rows preparedBy', populate: [{ path: 'rows.ticket.gds rows.ticket.category', select: 'name code' }, { path: 'rows.ticket.routes.flightClass', select: 'name' }] },
  { path: 'customer', select: PEOPLE, populate: [{ path: 'account', select: 'currency' }, { path: 'customerType city', select: 'name' }] },
  { path: 'supplier', select: 'code name' }, { path: 'vendor', select: 'code name characterCode' }, { path: 'ticketType', select: 'name standard' }, { path: 'officer.party', select: 'code name' },
]);

// The document and the booking of a posting. A refund reads its sale, and the ticket of an opening refund is in the refund itself.
export function sourceOf({ invoice, booking, refund, refundRow }) {
  if (!refund) return { document: invoice, invoice, booking };
  const row = refund.rows.find((one) => same(one, refundRow));
  const own = { number: row.number, ...(row.remarks && { remarks: row.remarks }) };
  if (booking) return { document: refund, invoice, booking: { ...booking, ...own }, row };
  return { document: refund, invoice: { number: refund.oldInvoice, date: '', mode: '', printName: '', clientXo: '', remarks: refund.remarks, passengers: row.people, preparedBy: refund.preparedBy }, booking: { _id: row._id, ...row.ticket, ...own }, row };
}

// Who travelled when it posted, so that a closed month keeps its passengers. A name or passport that was corrected since then shows as it is now.
// Postings from before the passengers were kept with them have none, and use those of the booking.
export function peopleIn({ people, booking, invoice }) {
  if (!people) return travellersOf(booking, invoice.passengers);
  return people.map((one) => ({ ...one, ...invoice.passengers.find((now) => same(now, one)), type: one.type }));
}

export function rowOf(posting, codes = new Map(), currency = 'Company') {
  const { customer, supplier, vendor, refund } = posting;
  const { document, invoice, booking } = sourceOf(posting);
  const people = peopleIn({ ...posting, invoice, booking });
  // In a list with sales a refund does not change the number of tickets that were sold.
  const count = isVoidCharge(posting) || (refund && posting.turn === -1) ? 0 : posting.sign;
  const [pax = {}] = people;
  const all = (key) => [...new Set(people.map((one) => one[key]).filter(Boolean))].join(', ');
  const officer = posting.officer?.party ?? invoice.officer;
  const [first] = booking.routes;
  return {
    _id: String(posting._id), kind: refund ? 'refund' : 'invoice', type: !refund ? 'Sale invoice' : refund.opening ? 'Opening refund' : 'Refund invoice', invoiceType: refund ? 'Refund' : 'Sale', refundType: refund?.type ?? '', against: refund ? { number: invoice.number, date: invoice.date } : null, document: document._id, number: document.number, booking: String(booking._id), service: posting.service, date: posting.date, documentDate: posting.documentDate, issueDate: (!refund && booking.issueDate) || posting.documentDate, count, isVoidCharge: isVoidCharge(posting),
    customer: customer.name, customerCode: customer.code, customerId: String(customer._id), customerType: customer.customerType?.name ?? '', supplier: supplier.name, supplierCode: supplier.code, supplierId: String(supplier._id), airline: vendor.name, airlineId: String(vendor._id), airlineCode: vendor.characterCode || vendor.code,
    officer: officer?.name ?? NO_OFFICER, officerId: String(officer?._id ?? ''), staff: invoice.staff?.name ?? '', preparedBy: document.preparedBy, branchCode: codes.get(String(posting.branch)) ?? '',
    isFromBlock: Boolean(posting.block), mode: invoice.mode, visitType: invoice.visitType?.name ?? '', iataNumber: invoice.iataNumber?.name ?? '', printName: invoice.printName, clientXo: invoice.clientXo, remarks: booking.remarks || invoice.remarks,
    pax: all('name'), names: people.map((one) => one.name), paxType: all('type'), passport: all('passport'), paxCount: count * people.length, visaTypeId: String(booking.visaType?._id ?? ''), passportExpiry: pax.passportExpiry ?? '', cnic: pax.cnic ?? '', ntn: customer.ntn || pax.ntn || '',
    ticket: [booking.number, ...booking.conjunctions.map((one) => one.number)].filter(Boolean).join(', ') || (posting.service === 'Ticket' ? '' : SERVICE_NAMES[posting.service]), ownNumber: booking.number, conjunctions: booking.conjunctions.map((one) => one.number).join(', '), pnr: booking.pnr, xo: booking.xo, sector: sectorText(booking),
    category: booking.category?.name ?? '', documentType: booking.documentType, stockType: posting.ticketType?.name ?? '', isDomestic: posting.ticketType?.standard === 'Domestic', gds: booking.gds?.code ?? '', tourCode: booking.tourCode, status: booking.status, flightClass: first?.flightClass?.name ?? '', flightClassId: String(first?.flightClass?._id ?? ''), departs: first?.date ?? '', departure: first?.departure ?? '',
    money: moneyOf(posting, currency),
  };
}

// `dates` is 'date' (the adjustment date), 'documentDate' or 'issueDate'. By the last two a corrected booking is there once, as it is now.
// `allowed` holds the customers and suppliers that a limited user may see. `extra(posting, row)` can add to a row.
// shortcut: reads every posting of the period into memory, group them in the database when there are more than about 50,000
export async function soldBookings(books, input, { dates = 'date', extra } = {}) {
  const { branches, from, to, currency, codes, allowed = {} } = input;
  const period = { $gte: from, $lte: to };
  const wanted = { service: input.service, customer: input.customer, supplier: input.supplier, vendor: input.airline, ticketType: input.stockType, booking: input.bookings && { $in: input.bookings } };
  const inPeriod = dates === 'issueDate'
    ? { $or: [{ documentDate: period }, { booking: { $in: await Booking.find({ company: books.company, branch: { $in: branches }, issueDate: period }).distinct('_id') } }] }
    : { [dates]: period };
  const found = await populated(BookingPosting.find({
    company: books.company, branch: { $in: branches }, ...(input.invoiceType && { refund: input.invoiceType === 'Refund' ? { $ne: null } : null }), ...Object.fromEntries(Object.entries(wanted).filter(([, value]) => value)),
    $and: [inPeriod, ...Object.entries(allowed).filter(([, list]) => list).map(([key, list]) => ({ [key]: list }))],
  })).lean();
  const hides = (posting) => posting.reverses && (dates !== 'date' || posting.sameDay);
  const cancelled = new Set(found.filter(hides).flatMap((posting) => [String(posting._id), String(posting.reverses)]));
  const number = input.invoiceNumber?.toLowerCase();
  const matches = ({ customer, document, invoice, booking }) => (!number || [document, invoice].some((one) => one.number.toLowerCase() === number))
    && ['visitType', 'staff', 'iataNumber'].every((key) => !input[key] || same(invoice[key], input[key]))
    && (!input.category || same(booking.category, input.category)) && (!input.documentType || booking.documentType === input.documentType) && (!input.customerType || same(customer.customerType, input.customerType));
  return found.filter((posting) => !cancelled.has(String(posting._id)) && matches({ ...posting, ...sourceOf(posting) }))
    .map((posting) => ({ ...posting, turn: posting.refund && input.invoiceType !== 'Refund' ? -1 : 1 }))
    .sort((a, b) => a[dates]?.localeCompare(b[dates]) || sourceOf(a).document.number.localeCompare(sourceOf(b).document.number) || a.entryNumber - b.entryNumber)
    .map((posting) => { const row = rowOf(posting, codes, currency); return extra ? { ...row, ...extra(posting, row) } : row; })
    .filter((row) => (dates !== 'issueDate' || (row.issueDate >= from && row.issueDate <= to)) && (!input.officer || row.officerId === input.officer));
}

// The bookings of ledger entries, by the id of the entry. The other entries, such as receipts, have none.
// The amounts of a refund are above zero here, because a statement knows the side of its entry.
export async function bookingsByEntry(entries, { currency, side, hidden } = {}) {
  const found = await populated(BookingPosting.find({ entry: { $in: entries } })).lean();
  return new Map(found.map((posting) => [String(posting.entry), { ...rowOf(posting, undefined, currency), vendor: String(posting.vendor._id), ticketType: String(posting.ticketType?._id ?? ''), ...(side && { charges: chargesOf(posting, side, currency, hidden) }) }]));
}

// ---------- Totals ----------
export function totalMoney(rows) {
  const sums = {};
  for (const { money } of rows) for (const [key, amount] of Object.entries(money)) sums[key] = (sums[key] ?? 0) + amount;
  return sums;
}
// A ticket counts once, and one that was cancelled takes away what it added.
export const countOf = (rows) => total(rows, (row) => row.count ?? 0);
export const totalRow = (name, rows, more) => ({ _id: `total ${name}`, bold: true, name, count: countOf(rows), money: totalMoney(rows), ...more });
export const inTotals = (rows) => ({ count: countOf(rows), money: totalMoney(rows) });

// One row for each value of `keyOf`, such as each airline.
export const summed = (rows, keyOf, textOf) => [...groupBy(rows, keyOf)].map(([key, list]) => ({ _id: key, ...textOf(list[0], list), ...inTotals(list) }));

// The taxes that have an amount in some row, in the order of the charge fields. City taxes come last.
export async function taxNames(books, rows) {
  const used = new Set(rows.flatMap((row) => Object.keys(row.money).filter((key) => key.startsWith('tax ')).map((key) => key.slice(4))));
  const fields = (await ChargeField.find({ company: books.company, service: 'Ticket' }).sort('_id').select('name').lean()).map((field) => field.name).filter((name) => used.has(name));
  return [...fields, ...[...used].filter((name) => !fields.includes(name)).sort()];
}

// The cost of block seats that nobody bought. There is no ticket for it, so it is never in the rows.
export async function unsoldSeats(books, { branches, from, to, currency }) {
  const blocks = await PnrBlock.find({ company: books.company, 'movements.kind': 'expired' }).select('movements').lean();
  const parts = new Set(blocks.flatMap((block) => block.movements.filter((one) => one.kind === 'expired').map((one) => String(one._id))));
  const lines = parts.size ? await ledgerLines({ company: books.company, branches, accounts: [books.accounts.seatBlocks], kinds: ['invoice'], from, to, currency }) : [];
  return -total(lines.filter((line) => parts.has(line.part)), net);
}

export async function digitsOfCurrencies() {
  return new Map((await Currency.find().select('code precision').lean()).map(({ code, precision }) => [code, precision]));
}
