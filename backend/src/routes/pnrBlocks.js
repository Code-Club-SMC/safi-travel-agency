// Group seats: the blocks that the agency bought, what happened to their seats, and the seats that are kept for a customer.
import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { pricing } from '../ledger/bookings.js';
import { companyOf, nextNumber, openBooks } from '../ledger/books.js';
import { correctSeats, seatsOfOthers } from '../ledger/invoices.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { changeDayOfBlock, postBlock, postedParts, recordBlock, blockText, shareCost } from '../ledger/pnrBlocks.js';
import { recordChange } from '../lib/audit.js';
import { dateText } from '../lib/dates.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { listPage } from '../lib/list.js';
import { MAX_RATE, moneyText } from '../lib/money.js';
import { amount, check, day, id, optionalId, optionalText, text } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { AuditLog } from '../models/AuditLog.js';
import { Booking } from '../models/Booking.js';
import { Currency } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { PnrBlock, SeatAllocation } from '../models/PnrBlock.js';
import { TicketType } from '../models/sharedLists.js';
import { Vendor } from '../models/Vendor.js';
import { needsReason } from './records.js';

const same = (one, other) => String(one ?? '') === String(other ?? '');
const seats = (count) => `${count} ${count === 1 ? 'seat' : 'seats'}`;
const wholeNumber = (label) => z.number(`${label} is required.`).int('Enter a whole number.').min(1, 'Enter at least 1.').max(1000, 'Enter at most 1,000.');
const inBranches = (request) => ({ company: companyOf(request), branch: { $in: request.reportingBranches.map((branch) => branch._id) } });

// ---------- PNR blocks ----------
export const pnrBlockRoutes = Router();
const RIGHT = 'pnr-blocks';
const schema = z.object({
  version: z.number().optional(), reason: optionalText('Reason'),
  title: text('Title', 100), startDate: day('Start date'), endDate: day('End date'), vendor: id('Airline'), count: wholeNumber('PNR group count'), cost: amount('Group cost'),
  rate: z.number().int().min(1, 'The rate must be above zero.').max(MAX_RATE, 'This rate is too large.').nullable().default(null), purchaseDate: day('Purchase date'),
  pnr: text('GDS PNR', 20).toUpperCase(), supplier: id('Supplier'), mother: optionalId, sector: text('Sector', 100).toUpperCase(), remarks: optionalText('Remarks', 500), beforeGoLive: z.boolean().default(false),
}).refine((input) => input.endDate >= input.startDate, { path: ['endDate'], message: 'The end date cannot be before the start date.' })
  .refine((input) => input.purchaseDate <= input.endDate, { path: ['purchaseDate'], message: 'The purchase date cannot be after the end date.' });

async function loadBlock(session, request, blockId, version) {
  const block = await loadForEdit(session, PnrBlock, blockId, version, 'PNR block');
  if (!block.company.equals(companyOf(request))) throw notFound('PNR block');
  if (!request.branches.some((branch) => branch._id.equals(block.branch))) throw new AppError(403, `${block.number} is in a branch that is not assigned to you, or is switched off. Ask your administrator if you need to change it.`);
  if (block.state === 'deleted') throw new AppError(409, `${block.number} was deleted, so it can only be viewed.`);
  return block;
}

async function checkBlock(session, request, books, input, block) {
  const { company } = books;
  if (!await Vendor.exists({ _id: input.vendor, company, service: 'Ticket' }).session(session)) throw fieldError('vendor', 'Choose the airline from the list.');
  const isOld = same(block.supplier, input.supplier);
  if (!isOld && !await Party.exists({ $and: [{ _id: input.supplier, company, kind: 'supplier' }, ownParties(request, 'supplier')] }).session(session)) throw fieldError('supplier', 'Choose the supplier from the list.');
  if (input.mother && (same(input.mother, block._id) || !await PnrBlock.exists({ _id: input.mother, company, state: 'posted' }).session(session))) throw fieldError('mother', 'Choose another PNR block from the list.');
  if (input.beforeGoLive !== (books.goLive ? input.purchaseDate < books.goLive : false)) {
    throw fieldError('purchaseDate', input.beforeGoLive ? 'A block from before go-live was bought before the books start. Correct the date, or take the tick away.' : `The books start on ${dateText(books.goLive)}. Tick "Bought before go-live" for an older block: its cost is then in the opening balance of the seat blocks.`);
  }
}

// Adds free seats at the end, or takes away the last free ones.
function setCount(block, count) {
  let next = Math.max(0, ...block.seats.map((seat) => seat.number));
  while (block.seats.length < count) block.seats.push({ number: next += 1, cost: 0 });
  const extra = block.seats.length - count;
  const spare = extra ? block.seats.filter((seat) => seat.state === 'free' && !seat.allocation).slice(-extra) : [];
  if (spare.length < extra) throw fieldError('count', `Only ${seats(spare.length)} of this block can still be taken away. The others are sold, given back, written off or kept for a customer.`);
  block.seats = block.seats.filter((seat) => !spare.includes(seat));
  block.count = count;
}

pnrBlockRoutes.get('/', requireRight(`${RIGHT}:view`), async (request, response) => {
  const own = ownParties(request, 'supplier');
  const list = await listPage(PnrBlock, request.query, { filter: { ...inBranches(request), state: 'posted', ...(own._id && { supplier: own._id }) }, searchIn: ['title', 'number', 'pnr', 'sector', 'remarks'], sort: { purchaseDate: -1, _id: -1 } });
  await PnrBlock.populate(list.rows, { path: 'branch', select: 'name' });
  response.json({ total: list.total, rows: list.rows.map(({ seats: own, movements: _movements, ...block }) => ({ ...block, free: own.filter((seat) => seat.state === 'free').length })) });
});

pnrBlockRoutes.get('/options', requireRight(`${RIGHT}:view`, 'seat-allocations:view'), async (request, response) => {
  const company = companyOf(request);
  const [suppliers, vendors, blocks, ticketTypes, currencies, customers] = await Promise.all([
    Party.find({ company, kind: 'supplier', ...ownParties(request, 'supplier') }).sort('name').select('code name account').populate('account', 'currency').lean(),
    Vendor.find({ company, service: 'Ticket' }).sort('name').select('code name').lean(),
    PnrBlock.find({ company, state: 'posted', branch: request.branch._id }).sort('title').select('title pnr number seats endDate').lean(),
    TicketType.find().sort('_id').select('name').lean(), Currency.find().select('code precision').lean(),
    Party.find({ company, kind: 'customer', ...ownParties(request, 'customer') }).sort('name').select('code name account').populate('account', 'currency').lean(),
  ]);
  const party = ({ account, ...one }) => ({ ...one, currency: account.currency });
  response.json({ suppliers: suppliers.map(party), customers: customers.map(party), vendors, ticketTypes, currencies, blocks: blocks.map(({ seats: own, ...block }) => ({ ...block, free: own.filter((seat) => seat.state === 'free' && !seat.allocation).length })) });
});

pnrBlockRoutes.get('/:id', requireRight(`${RIGHT}:view`), async (request, response) => {
  const own = ownParties(request, 'supplier');
  const block = await PnrBlock.findOne({ $and: [{ _id: request.params.id, company: companyOf(request), branch: { $in: request.assignedBranches.map((branch) => branch._id) } }, own._id ? { supplier: own._id } : {}] })
    .populate('branch supplier vendor', 'name').populate('mother', 'title number').populate('movements.account', 'code title').lean();
  if (!block) throw notFound('PNR block');
  const [bookings, kept, history, account] = await Promise.all([
    Booking.find({ block: block._id, removed: false, voided: null }).select('number invoice seat').populate('invoice', 'number state').lean(),
    SeatAllocation.find({ block: block._id, state: 'Allocated' }).populate('customer', 'name').lean(),
    AuditLog.find({ document: block._id }).sort('at _id').lean(),
    Party.findById(block.supplier._id).populate('account', 'currency').lean(),
  ]);
  response.json({
    ...block, currency: account.account.currency, history,
    seats: block.seats.map((seat) => {
      const booking = bookings.find((one) => same(one._id, seat.booking));
      return { ...seat, booking: booking && { number: booking.number, invoice: booking.invoice }, keptFor: kept.find((one) => same(one._id, seat.allocation))?.customer.name ?? '' };
    }),
  });
});

pnrBlockRoutes.post('/', requireRight(`${RIGHT}:create`), async (request, response) => {
  const { reason, version: _version, count, ...input } = check(schema, request.body);
  response.status(201).json(await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const block = new PnrBlock({ company: books.company, branch: request.branch._id, ...input, count, companyCost: 0 });
    await checkBlock(session, request, books, input, {});
    setCount(block, count);
    await shareCost(session, books, block);
    block.number = nextNumber(books, books.numbering.invoiceScheme, 'PNR', input.purchaseDate);
    const saved = await postBlock(session, request, books, block, { reason });
    await block.save({ session });
    await recordBlock(session, request, books, block, { before: null, reason, saved });
    return { _id: block._id, number: block.number, warnings: await closeBooks(session, books) };
  }));
});

// Changes a block and brings the ledger in line: the block itself, what went back, and the tickets that use its seats.
async function changeBlock(session, request, books, block, { reason, action }, work) {
  const [before, text] = [await postedParts(session, books, block), await blockText(session, books, block)];
  await work();
  await shareCost(session, books, block);
  const plans = await seatsOfOthers(session, request, books, block);
  const day = [await changeDayOfBlock(session, books, block, before, await postedParts(session, books, block)), ...plans.map(({ plan }) => plan.day)].sort().at(-1);
  const saved = await postBlock(session, request, books, block, { reason, before, from: day });
  await block.save({ session });
  await correctSeats(session, request, books, plans, day, reason);
  await recordBlock(session, request, books, block, { before: text, action, reason, saved });
  return [...(day ? [`This counts from ${dateText(day)}, so that earlier reports stay as they were.`] : []), ...await closeBooks(session, books)];
}

pnrBlockRoutes.put('/:id', requireRight(`${RIGHT}:update`), async (request, response) => {
  const { reason, version, count, ...input } = check(schema, request.body);
  needsReason(reason);
  response.json(await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const block = await loadBlock(session, request, request.params.id, version);
    await checkBlock(session, request, books, input, block);
    if (block.beforeGoLive !== input.beforeGoLive) throw fieldError('beforeGoLive', 'This cannot change after saving. Delete the block and add it again.');
    const used = [...await Booking.find({ _id: { $in: block.seats.map((seat) => seat.booking).filter(Boolean) } }).populate('invoice', 'adjustmentDate').session(session)].map((one) => one.ownDate || one.invoice.adjustmentDate);
    const first = [...used, ...block.movements.filter((one) => !one.undone).map((one) => one.date)].sort()[0];
    if (first && input.purchaseDate > first) throw fieldError('purchaseDate', `A seat of this block was already used on ${dateText(first)}. The purchase date cannot be later than that.`);
    const warnings = await changeBlock(session, request, books, block, { reason, action: 'Modified' }, () => { block.set(input); setCount(block, count); });
    return { warnings };
  }));
});

// Seats that go back to the supplier, or that nobody bought.
pnrBlockRoutes.post('/:id/move', requireRight(`${RIGHT}:update`), async (request, response) => {
  const { version, kind, count, date, ticketType, reason } = check(z.object({ version: z.number(), kind: z.enum(['returned', 'expired']), count: wholeNumber('No. of seats'), date: day('Date'), ticketType: optionalId, reason: optionalText('Reason') }), request.body);
  needsReason(reason);
  response.json(await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const block = await loadBlock(session, request, request.params.id, version);
    const free = block.seats.filter((seat) => seat.state === 'free' && !seat.allocation && seat.freeFrom <= date);
    if (count > free.length) throw fieldError('count', `Only ${seats(free.length)} of this block ${free.length === 1 ? 'is' : 'are'} free. Seats that are kept for a customer must be unallocated first, and a refunded seat is free from the day of its refund.`);
    if (date < block.purchaseDate) throw fieldError('date', `The block was bought on ${dateText(block.purchaseDate)}. Choose that date or a later one.`);
    let account = null;
    if (kind === 'expired') {
      if (date < block.endDate) throw fieldError('date', `Seats can still be sold until ${dateText(block.endDate)}. Choose that date or a later one.`);
      const { fields, template } = await pricing(session, books, request.branch.company.currency).settingsOf('Ticket');
      const fare = fields.find((field) => field.role === 'main');
      account = template.find((row) => same(row.field, fare._id) && !row.refund && row.supplier.active && (!row.ticketType || same(row.ticketType, ticketType)))?.supplier.debit;
      if (!ticketType || !account) throw fieldError('ticketType', 'Choose the ticket type. It decides which cost account the seats go to.');
    }
    const warnings = await changeBlock(session, request, books, block, { reason, action: kind === 'returned' ? 'Seats given back' : 'Seats written off' }, () => {
      block.movements.push({ kind, date, account, amount: 0, count, reason });
      const { _id } = block.movements.at(-1);
      for (const seat of free.slice(-count)) Object.assign(seat, { state: kind, movement: _id });
    });
    return { warnings };
  }));
});
pnrBlockRoutes.post('/:id/undo/:movement', requireRight(`${RIGHT}:update`), async (request, response) => {
  const { version, reason } = check(z.object({ version: z.number(), reason: optionalText('Reason') }), request.body);
  needsReason(reason);
  response.json(await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const block = await loadBlock(session, request, request.params.id, version);
    const movement = block.movements.id(request.params.movement);
    if (!movement || movement.undone) throw new AppError(409, 'This was already taken back. Reload the page.');
    const warnings = await changeBlock(session, request, books, block, { reason, action: 'Seats taken back' }, () => {
      movement.undone = true;
      for (const seat of block.seats.filter((one) => same(one.movement, movement._id))) Object.assign(seat, { state: 'free', movement: null });
    });
    return { warnings };
  }));
});

pnrBlockRoutes.delete('/:id', requireRight(`${RIGHT}:delete`), async (request, response) => {
  const { version, reason } = check(z.object({ version: z.number(), reason: optionalText('Reason') }), request.body);
  needsReason(reason);
  await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const block = await loadBlock(session, request, request.params.id, version);
    const booking = await Booking.findOne({ block: block._id, removed: false }).populate('invoice', 'number state').session(session);
    if (booking && booking.invoice.state !== 'deleted') throw new AppError(409, `${block.title} is used on ${booking.invoice.number}, so it cannot be deleted. Remove the ticket there first.`);
    if (block.seats.some((seat) => seat.state !== 'free')) throw new AppError(409, `Some seats of ${block.title} were given back or written off. Take that back first.`);
    if (await SeatAllocation.exists({ block: block._id, state: 'Allocated' }).session(session)) throw new AppError(409, `Seats of ${block.title} are kept for a customer. Unallocate them first.`);
    const child = await PnrBlock.findOne({ mother: block._id, state: 'posted' }).session(session);
    if (child) throw new AppError(409, `${block.title} is the mother PNR of ${child.title}. Change that block first.`);
    await changeBlock(session, request, books, block, { reason, action: 'Deleted' }, () => { block.state = 'deleted'; });
  });
  response.status(204).end();
});

// ---------- Seat allocation ----------
export const seatAllocationRoutes = Router();
const KEEP = 'seat-allocations';
const allocationSchema = z.object({
  version: z.number().optional(), reason: optionalText('Reason'),
  customer: id('Customer'), block: id('PNR block'), date: day('Allocation date'), count: wholeNumber('No. of seats'), price: amount('Sale price per seat'), remarks: optionalText('Remarks', 500),
});
const allocationText = async (session, one) => {
  const [customer, block] = [await Party.findById(one.customer).session(session), await PnrBlock.findById(one.block).session(session)];
  return { Customer: customer.name, 'PNR block': block.title, 'Allocation date': dateText(one.date), 'No. of seats': one.count, 'Sale price per seat': moneyText(one.price), Remarks: one.remarks, Status: one.state };
};
// Lets the free seats of an allocation go, and takes the first free ones for it, up to its count.
async function keepSeats(session, allocation, isKept) {
  const block = await PnrBlock.findById(allocation.block).session(session);
  if (!block || block.state === 'deleted') throw fieldError('block', 'Choose a PNR block from the list.');
  const own = block.seats.filter((seat) => same(seat.allocation, allocation._id));
  for (const seat of own.filter((one) => one.state === 'free')) seat.allocation = null;
  const sold = own.filter((seat) => seat.state === 'sold').length;
  if (isKept) {
    if (allocation.count < sold) throw fieldError('count', `${seats(sold)} of these ${sold === 1 ? 'is' : 'are'} sold already. Enter ${sold} or more.`);
    const free = block.seats.filter((seat) => seat.state === 'free' && !seat.allocation);
    if (free.length < allocation.count - sold) throw fieldError('count', `The block ${block.title} has only ${seats(free.length + sold)} for this customer.`);
    for (const seat of free.slice(0, allocation.count - sold)) seat.allocation = allocation._id;
  }
  await block.save({ session });
  return { block, sold };
}
async function saveAllocation(session, request, books, allocation, input, { reason, before, action }) {
  const block = await PnrBlock.findOne({ _id: input.block, company: books.company, state: 'posted' }).session(session);
  if (!block) throw fieldError('block', 'Choose a PNR block from the list.');
  if (!block.branch.equals(allocation.branch)) throw fieldError('block', 'This block belongs to another branch, and its seats are sold there.');
  if (!await Party.exists({ $and: [{ _id: input.customer, company: books.company, kind: 'customer' }, ownParties(request, 'customer')] }).session(session)) throw fieldError('customer', 'Choose a customer from the list.');
  if (input.date < block.purchaseDate) throw fieldError('date', `The block was bought on ${dateText(block.purchaseDate)}. Choose that date or a later one.`);
  allocation.set(input);
  await keepSeats(session, allocation, allocation.state === 'Allocated');
  await allocation.save({ session });
  await recordChange(session, request, { module: 'Seat allocation', reference: block.title, document: allocation._id, action, before, after: await allocationText(session, allocation), reason });
}
async function loadAllocation(session, request, allocationId, version) {
  const allocation = await loadForEdit(session, SeatAllocation, allocationId, version, 'seat allocation');
  const own = ownParties(request, 'customer');
  if (!await SeatAllocation.exists({ $and: [{ _id: allocation._id, company: companyOf(request) }, own._id ? { customer: own._id } : {}] }).session(session)) throw notFound('seat allocation');
  if (!request.branches.some((branch) => branch._id.equals(allocation.branch))) throw new AppError(403, 'This allocation is in a branch that is not assigned to you, or is switched off. Ask your administrator if you need to change it.');
  return allocation;
}

seatAllocationRoutes.get('/', requireRight(`${KEEP}:view`), async (request, response) => {
  const own = ownParties(request, 'customer');
  const list = await listPage(SeatAllocation, request.query, { filter: { ...inBranches(request), ...(own._id && { customer: own._id }) }, searchIn: ['remarks', 'state'], sort: { date: -1, _id: -1 } });
  await SeatAllocation.populate(list.rows, [{ path: 'customer', select: 'name' }, { path: 'block', select: 'title' }]);
  response.json(list);
});
seatAllocationRoutes.get('/:id', requireRight(`${KEEP}:view`), async (request, response) => {
  const own = ownParties(request, 'customer');
  const allocation = await SeatAllocation.findOne({ $and: [{ _id: request.params.id, ...inBranches(request) }, own._id ? { customer: own._id } : {}] }).lean();
  if (!allocation) throw notFound('seat allocation');
  const block = await PnrBlock.findById(allocation.block).lean();
  response.json({ ...allocation, sold: block.seats.filter((seat) => same(seat.allocation, allocation._id) && seat.state === 'sold').length, history: await AuditLog.find({ document: allocation._id }).sort('at _id').lean() });
});
seatAllocationRoutes.post('/', requireRight(`${KEEP}:create`), async (request, response) => {
  const { reason, version: _version, ...input } = check(allocationSchema, request.body);
  response.status(201).json(await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const allocation = new SeatAllocation({ company: books.company, branch: request.branch._id });
    await saveAllocation(session, request, books, allocation, input, { reason, before: null });
    await closeBooks(session, books);
    return { _id: allocation._id };
  }));
});
seatAllocationRoutes.put('/:id', requireRight(`${KEEP}:update`), async (request, response) => {
  const { reason, version, ...input } = check(allocationSchema, request.body);
  await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const allocation = await loadAllocation(session, request, request.params.id, version);
    const before = await allocationText(session, allocation);
    if (allocation.price !== input.price) needsReason(reason);
    if (!same(allocation.customer, input.customer) || !same(allocation.block, input.block)) {
      const { sold } = await keepSeats(session, allocation, false);
      if (sold) throw fieldError(same(allocation.customer, input.customer) ? 'block' : 'customer', `${seats(sold)} of this allocation ${sold === 1 ? 'is' : 'are'} sold already, so it cannot move. Add a new allocation instead.`);
    }
    await saveAllocation(session, request, books, allocation, input, { reason, before });
    await closeBooks(session, books);
  });
  response.status(204).end();
});
seatAllocationRoutes.post('/:id/:action', requireRight(`${KEEP}:update`), async (request, response) => {
  const { action, version, reason } = check(z.object({ action: z.enum(['allocate', 'unallocate']), version: z.number(), reason: optionalText('Reason') }), { ...request.body, ...request.params });
  await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const allocation = await loadAllocation(session, request, request.params.id, version);
    const before = await allocationText(session, allocation);
    allocation.state = action === 'allocate' ? 'Allocated' : 'Unallocated';
    const { block } = await keepSeats(session, allocation, action === 'allocate');
    await allocation.save({ session });
    await recordChange(session, request, { module: 'Seat allocation', reference: block.title, document: allocation._id, action: allocation.state, before, after: await allocationText(session, allocation), reason });
    await closeBooks(session, books);
  });
  response.status(204).end();
});
seatAllocationRoutes.delete('/:id', requireRight(`${KEEP}:delete`), async (request, response) => {
  const { version, reason } = check(z.object({ version: z.number(), reason: optionalText('Reason') }), request.body);
  needsReason(reason);
  await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const allocation = await loadAllocation(session, request, request.params.id, version);
    const before = await allocationText(session, allocation);
    const { block, sold } = await keepSeats(session, allocation, false);
    if (sold) throw new AppError(409, `${seats(sold)} of this allocation ${sold === 1 ? 'is' : 'are'} sold already, so it cannot be deleted. Unallocate the others instead.`);
    await recordChange(session, request, { module: 'Seat allocation', reference: block.title, document: allocation._id, before, after: null, reason });
    await allocation.deleteOne({ session });
    await closeBooks(session, books);
  });
  response.status(204).end();
});
