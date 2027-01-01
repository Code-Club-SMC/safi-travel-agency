// The seats of a group: bought as one block, and sold, given back or written off one by one. Section 7 of ACCOUNTING.md has the entries.
import { recordChange } from '../lib/audit.js';
import { dateText } from '../lib/dates.js';
import { AppError, fieldError } from '../lib/errors.js';
import { convert, foreignText, moneyText, share, split } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Currency } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { PnrBlock, SeatAllocation } from '../models/PnrBlock.js';
import { Vendor } from '../models/Vendor.js';
import { changeDay, fitAllocations } from './allocations.js';
import { firstFreeDate, liveEntries, postDocument, reverseEntries } from './posting.js';

const refuse = (message) => { throw new AppError(422, message); };
const same = (one, other) => String(one ?? '') === String(other ?? '');
const costOf = (seats) => seats.reduce((total, seat) => total + seat.cost, 0);

// ---------- Selling a seat ----------
// The seat that a customer would get now: the first one that is kept for them, or else the first one that is kept for nobody.
// A seat that a refund or a void gave back is free from that day on.
export async function nextSeat(session, block, customer, date = '9999') {
  const own = await SeatAllocation.find({ block: block._id, customer, state: 'Allocated' }).distinct('_id').session(session);
  const free = block.seats.filter((seat) => seat.state === 'free' && seat.freeFrom <= date);
  return free.find((seat) => seat.allocation && own.some((id) => id.equals(seat.allocation))) ?? free.find((seat) => !seat.allocation) ?? null;
}

// Gives a booking its seat. The caller runs this after openBooks, so the last seat cannot be sold twice.
export async function takeSeat(session, invoice, booking, date) {
  const block = await PnrBlock.findById(booking.block).session(session);
  const held = block.seats.find((seat) => same(seat.booking, booking._id));
  if (held) return held;
  if (date < block.purchaseDate) refuse(`The block ${block.title} was bought on ${dateText(block.purchaseDate)}, so its seats cannot be sold before that. Correct the adjustment date of the ticket.`);
  const seat = await nextSeat(session, block, invoice.customer, date);
  if (!seat) {
    const later = await nextSeat(session, block, invoice.customer);
    if (later) refuse(`The free seat of the block ${block.title} was given back on ${dateText(later.freeFrom)}, so it cannot be sold before that. Correct the adjustment date of the ticket.`);
    const kept = block.seats.filter((one) => one.state === 'free').length;
    refuse(`The block ${block.title} has no free seat left${kept ? ` for this customer. The other ${kept} ${kept === 1 ? 'is' : 'are'} kept for other customers` : ''}. Choose another block, or take this ticket from the supplier.`);
  }
  Object.assign(seat, { state: 'sold', booking: booking._id });
  await block.save({ session });
  return seat;
}
// `day` is the day of a refund or void: the seat was sold until then.
export async function freeSeat(session, booking, blockId = booking.block, day = '') {
  if (!blockId) return;
  const block = await PnrBlock.findById(blockId).session(session);
  const seat = block.seats.find((one) => same(one.booking, booking._id));
  if (!seat) return;
  Object.assign(seat, { state: 'free', booking: null, ...(day && { freeFrom: day }) });
  await block.save({ session });
}

// ---------- The entries of a block ----------
async function supplierOf(session, books, block) {
  const party = await Party.findById(block.supplier).session(session).lean();
  const account = await Account.findById(party.account).session(session).lean();
  const { precision } = await Currency.findOne({ code: account.currency }).session(session).lean();
  const own = await Account.findById(books.accounts.seatBlocks).session(session).lean();
  return { party, account, precision, isForeign: account.currency !== own.currency };
}
const line = (account, balance, description, more) => ({ account, debit: Math.max(balance, 0), credit: Math.max(-balance, 0), description, ...more });

// One entry for the purchase, and one for each group of seats that went back or was written off. Each counts from its own day.
function partsOf(books, block, { account, precision, isForeign }) {
  if (block.state === 'deleted') return [];
  const { seatBlocks } = books.accounts;
  const text = `${block.title}, ${block.pnr}`;
  const supplierLine = (balance, foreignAmount, description) => line(account._id, balance, description, isForeign ? { foreignAmount, rate: block.rate } : {});
  const bought = block.beforeGoLive ? [] : [{ part: 'block', date: block.purchaseDate, lines: [line(seatBlocks, block.companyCost, text), supplierLine(-block.companyCost, block.cost, text)] }];
  return [...bought, ...block.movements.filter((one) => !one.undone).map((one) => {
    const description = `${one.count} ${one.count === 1 ? 'seat' : 'seats'} of ${block.title} ${one.kind === 'returned' ? 'given back' : 'not sold'}`;
    // In another currency, what the supplier takes back can be worth a paisa more or less than the seats cost.
    const worth = one.foreignAmount ? convert(one.foreignAmount, block.rate, precision) : one.amount;
    const difference = one.amount - worth;
    return { part: String(one._id), date: one.date, lines: [
      one.kind === 'returned' ? supplierLine(worth, one.foreignAmount, description) : line(one.account, one.amount, description), line(seatBlocks, -one.amount, description),
      ...(difference ? [line(books.accounts.exchangeDifference, difference, description)] : []),
    ] };
  })];
}
const contentOf = (parts, block) => new Map(parts.map(({ part, date, lines }) => [part, JSON.stringify([date, block.purchaseDate, lines.map((one) => [one.account, one.debit, one.credit, one.foreignAmount ?? '', one.rate ?? ''].map(String))])]));

export async function postedParts(session, books, block) {
  return contentOf(partsOf(books, block, await supplierOf(session, books, block)), block);
}

async function postParts(session, request, books, block, parts, reason) {
  if (!parts.length) return [];
  const branch = request.branches.find((one) => one._id.equals(block.branch)) ?? refuse('This block is in a branch that is not assigned to you, or is switched off. Ask your administrator if you need it.');
  block.postings += 1;
  const saved = [];
  for (const { part, date, lines } of parts) {
    saved.push(...await postDocument(session, request, books, {
      kind: 'invoice', typeName: 'PNR block', document: block._id, documentNumber: block.number, documentDate: part === 'block' ? block.purchaseDate : date, date, version: block.postings, reason,
      entries: [{ branch, part, service: 'Ticket', lines }],
    }));
  }
  return saved;
}

export const changeDayOfBlock = async (session, books, block, before, after) => {
  const entries = (await liveEntries(session, block._id)).filter((entry) => before.get(entry.part) !== after.get(entry.part));
  return changeDay(session, books, block._id, entries);
};

// Brings the ledger in line with the block: only the parts that changed are cancelled and posted again, from the day `from`.
export async function postBlock(session, request, books, block, { reason = '', before = new Map(), from } = {}) {
  const parts = partsOf(books, block, await supplierOf(session, books, block));
  const after = contentOf(parts, block);
  const old = (await liveEntries(session, block._id)).filter((entry) => before.get(entry.part) !== after.get(entry.part));
  const day = from ?? await changeDay(session, books, block._id, old);
  const saved = [];
  for (const entry of old) {
    saved.push(...(await reverseEntries(session, request, books, [entry], reason, day)).saved);
  }
  const changed = parts.filter(({ part }) => before.get(part) !== after.get(part));
  // Until an old version is cancelled it still counts, so the new one starts then.
  for (const one of changed) one.date = [one.date, await firstFreeDate(session, block._id, [{ branch: { _id: block.branch }, part: one.part }])].sort().at(-1);
  saved.push(...await postParts(session, request, books, block, changed, reason));
  if (old.length) await fitAllocations(session, request, books, block._id, reason, day);
  return saved;
}

// The cost of every seat. All seats together are what the block cost.
export async function shareCost(session, books, block) {
  const { account, precision, isForeign } = await supplierOf(session, books, block);
  if (isForeign && !block.rate) throw fieldError('rate', `This supplier is kept in ${account.currency}. Enter the exchange rate.`);
  if (!isForeign) block.rate = null;
  block.companyCost = isForeign ? convert(block.cost, block.rate, precision) : block.cost;
  if (!block.companyCost) throw fieldError('cost', 'This is less than the smallest amount. Correct the group cost or the rate.');
  const costs = split(block.companyCost, block.seats.length);
  if (costs.some((cost) => !cost)) throw fieldError('cost', 'The group cost is too small for this number of seats.');
  block.seats.forEach((seat, index) => { seat.cost = costs[index]; });
  // What the supplier takes back is its share of the cost. When every seat went back, the shares add up to all of it.
  let returned = 0;
  for (const movement of block.movements.filter((one) => !one.undone)) {
    movement.amount = costOf(block.seats.filter((seat) => same(seat.movement, movement._id)));
    movement.foreignAmount = null;
    if (!isForeign || movement.kind !== 'returned') continue;
    const before = returned ? share(block.cost, returned, block.companyCost) : 0;
    returned += movement.amount;
    movement.foreignAmount = share(block.cost, returned, block.companyCost) - before;
  }
}

const STATES = { free: 'Free', sold: 'Sold', returned: 'Given back', expired: 'Written off' };
export async function blockText(session, books, block) {
  const { party, account, precision, isForeign } = await supplierOf(session, books, block);
  const mother = block.mother && await PnrBlock.findById(block.mother).session(session);
  const count = (state) => block.seats.filter((seat) => seat.state === state).length;
  return {
    Title: block.title, Status: block.state === 'deleted' ? 'Deleted' : 'Posted', 'Start date': dateText(block.startDate), 'End date': dateText(block.endDate), Airline: (await Vendor.findById(block.vendor).session(session))?.name,
    'PNR group count': block.seats.length, 'Group cost': isForeign ? foreignText({ foreignAmount: block.cost, rate: block.rate }, account.currency, precision) : moneyText(block.cost), 'Cost in the books': moneyText(block.companyCost),
    'Purchase date': dateText(block.purchaseDate), 'GDS PNR': block.pnr, Supplier: party.name, 'Mother PNR': mother?.title, Sector: block.sector, 'From before go-live': block.beforeGoLive ? 'Yes' : 'No', Remarks: block.remarks,
    'Cost of each seat': block.seats.map((seat) => `${seat.number}: ${moneyText(seat.cost)}`).join(', '),
    ...Object.fromEntries(Object.entries(STATES).map(([state, label]) => [`Seats: ${label.toLowerCase()}`, count(state)])),
  };
}
export async function recordBlock(session, request, books, block, { before, action, reason, saved = [] }) {
  await recordChange(session, request, {
    module: 'PNR block', reference: block.number, document: block._id, action, before, after: await blockText(session, books, block), reason,
    branch: request.assignedBranches.find((branch) => branch._id.equals(block.branch)), ...(saved.length && { version: block.postings, entries: saved.map((entry) => entry.number) }),
  });
}
