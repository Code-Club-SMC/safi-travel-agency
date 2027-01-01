// Cancelling a ticket after it was sold. Its entry is reversed on the day of the void, and what we charge for it
// is an entry of its own on the same invoice. Section 4 of ACCOUNTING.md has the rules.
import { dateText, today } from '../lib/dates.js';
import { AppError, fieldError } from '../lib/errors.js';
import { convert } from '../lib/money.js';
import { Booking } from '../models/Booking.js';
import { fitAllocations, lastRelease, whySettledIsClosed } from './allocations.js';
import { linesOfBooking, pricing, sideOf, typesOf } from './bookings.js';
import { sumUp } from './charges.js';
import { bookingsOf, cancel, checkDuplicates, copyFigures, correctInvoice, dateOf, describe, isForeign, mustNotBeRefunded, nameOf, postBookings, setTotals, takeSeats, voidedOf } from './invoices.js';
import { freeSeat } from './pnrBlocks.js';
import { firstFreeDate, liveEntries, postDocument, whyClosed } from './posting.js';

const refuse = (message) => { throw new AppError(422, message); };
const voidPart = (booking) => `${booking._id} void`;

// The charge as two rows, one for each side, like the charges of a booking.
async function chargeFor(session, request, books, invoice, booking, { customer: sold, supplier: cost, own }) {
  const prices = pricing(session, books, request.branch.company.currency);
  const sides = { customer: sideOf(await prices.party(invoice.customer), booking.customerRate, 'customer'), supplier: sideOf(await prices.party(booking.supplier), booking.supplierRate, 'supplier') };
  const income = books.accounts[own ? 'selfCancellation' : 'voidCharge'];
  const charges = [['customer', sold, sides.customer.account, income], ['supplier', cost, income, sides.supplier.account]].filter(([, amount]) => amount).map(([side, amount, debit, credit]) => ({
    side, name: 'Void charge', role: 'void', effect: 'adds', typedAs: 'amount', amount, debit, credit, isParty: true,
    companyAmount: sides[side].rate ? convert(amount, sides[side].rate, sides[side].precision) : amount,
  }));
  return { charges, totals: sumUp(charges, { ...sides, officer: null, refund: false, typeOf: await typesOf(session, [income]) }).totals };
}

export async function voidTicket(session, request, books, invoice, booking, { date, reason, ...charge }) {
  const name = nameOf(booking);
  if (booking.service !== 'Ticket') refuse(`Only a ticket can be voided. Use a refund for ${name}.`);
  if (booking.block && charge.supplier) throw fieldError('supplier', 'A seat from a PNR block has no supplier charge. Enter a debit note instead.');
  await mustNotBeRefunded(session, [booking], true);
  if (date < dateOf(invoice, booking)) throw fieldError('date', `${name} counts from ${dateText(dateOf(invoice, booking))}. Choose that date or a later one.`);
  const entries = (await liveEntries(session, invoice._id)).filter((entry) => entry.part === String(booking._id));
  const accounts = entries.flatMap((entry) => entry.lines.map((line) => line.account));
  // The day of a void never moves by itself, because staff report it to the airline.
  const closed = await whyClosed(session, books, 'invoice', date, accounts) || await whySettledIsClosed(session, books, invoice._id, date, accounts);
  if (closed) throw fieldError('date', closed);
  const released = await lastRelease(session, [invoice._id], accounts);
  if (date < released) throw fieldError('date', `What settles ${invoice.number} was changed on ${dateText(released)}. Choose that date or a later one.`);

  const { saved } = await cancel(session, request, books, entries, reason, date);
  await freeSeat(session, booking, booking.block, date);
  booking.voided = { date, own: charge.own, reason, user: request.user.displayName, at: new Date(), ...await chargeFor(session, request, books, invoice, booking, charge) };
  invoice.postings += 1;
  if (booking.voided.charges.length) saved.push(await postCharge(session, request, books, invoice, booking, reason));
  booking.seat = null;
  await booking.save({ session });
  await setTotals(session, invoice, await bookingsOf(session, invoice));
  await fitAllocations(session, request, books, invoice._id, reason, date);
  return saved;
}

export const voidFigures = ({ voided }) => ({ charges: voided.charges, totals: voided.totals, officer: {} });
async function postCharge(session, request, books, invoice, booking, reason) {
  const branch = request.branches.find((one) => one._id.equals(invoice.branch));
  const { voided } = booking.toObject();
  const lines = linesOfBooking({ ...booking.toObject(), ...voidFigures({ voided }) }, await partyAccounts(session, books, request, invoice, booking)).map((line) => ({ ...line, description: describe(invoice, booking, `Void charge, ${nameOf(booking)}`) }));
  // The kind, name and date are those of the invoice, because they describe the whole document in the lists of open items.
  const [entry] = await postDocument(session, request, books, {
    kind: 'invoice', typeName: 'Sale invoice', document: invoice._id, documentNumber: invoice.number, documentDate: invoice.date, date: voided.date, version: invoice.postings, reason,
    entries: [{ branch, part: voidPart(booking), service: booking.service, branchRate: invoice.branchRate, groupRate: invoice.groupRate, lines }],
  });
  await copyFigures(session, invoice, booking, entry, { price: voidFigures({ voided }), fields: { people: [] } });
  return entry;
}
async function partyAccounts(session, books, request, invoice, booking) {
  const { party } = pricing(session, books, request.branch.company.currency);
  return { customer: (await party(invoice.customer)).account._id, supplier: (await party(booking.supplier)).account._id };
}

// Takes a void back: its charge is reversed, and the ticket counts again, from the day of the void on when that was a later one.
export async function undoVoid(session, request, books, invoice, booking, reason) {
  const others = await bookingsOf(session, invoice);
  const old = (await liveEntries(session, invoice._id)).filter((entry) => entry.part === voidPart(booking));
  // The invoice and what settles it change on the same day.
  const accounts = Object.values(await partyAccounts(session, books, request, invoice, booking));
  const start = await whySettledIsClosed(session, books, invoice._id, booking.voided.date, accounts) ? today() : booking.voided.date;
  const { saved, moved } = await cancel(session, request, books, old, reason, start);
  const from = [start, await firstFreeDate(session, invoice._id, [{ branch: { _id: invoice.branch }, part: String(booking._id) }]), ...moved.values()].sort().at(-1);
  booking.voided = null;
  await booking.save({ session });
  await checkDuplicates(session, books, invoice, [...others, booking]);
  const all = [...others, booking].sort((a, b) => a.position - b.position);
  if (from > dateOf(invoice, booking) && isForeign(all) && others.length) {
    // In another currency the whole invoice counts from one day.
    const own = (await liveEntries(session, invoice._id)).filter((entry) => others.some((one) => entry.part === String(one._id)));
    invoice.adjustmentDate = from;
    all.forEach((one) => { one.ownDate = ''; });
    saved.push(...await correctInvoice(session, request, books, invoice, all, { reason, plan: { changed: all, old: own, day: from } }));
    return saved;
  }
  if (from > dateOf(invoice, booking)) {
    if (isForeign(all)) invoice.adjustmentDate = from;
    else booking.ownDate = from;
  }
  await takeSeats(session, request, books, invoice, [booking]);
  invoice.postings += 1;
  saved.push(...await postBookings(session, request, books, invoice, [booking], reason));
  await booking.save({ session });
  await setTotals(session, invoice, all);
  await fitAllocations(session, request, books, invoice._id, reason, from);
  return saved;
}

export async function findVoided(session, invoice, id) {
  return (await voidedOf(session, invoice)).find((one) => one._id.equals(id)) ?? null;
}
export const findTicket = (session, invoice, id) => Booking.findOne({ _id: id, invoice: invoice._id, removed: false, voided: null }).session(session);
