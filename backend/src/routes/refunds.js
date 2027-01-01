// Refund invoices, for a sale invoice or for a ticket that was sold before go-live, and what can be done with a saved one.
import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { openItems } from '../ledger/allocations.js';
import { inputOf, pricing } from '../ledger/bookings.js';
import { companyOf, nextNumber, openBooks } from '../ledger/books.js';
import { contentOf, dateOf, digitsOf } from '../ledger/invoices.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { correctRefund, figuresOf, fillOpening, fillRefund, finishRefund, formOf, isAllRefunded, leftOf, nameOfRow, postRefund, refundText, unpostRefund, usedOn, workOutRow } from '../ledger/refunds.js';
import { dateText } from '../lib/dates.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { escapeRegex, listPage } from '../lib/list.js';
import { RATE_OF_ONE } from '../lib/money.js';
import { amount, check, day, id, optionalDay, optionalId, optionalText, text } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { AuditLog } from '../models/AuditLog.js';
import { Booking } from '../models/Booking.js';
import { PAX_TYPES, REFUND_TYPES } from '../models/bookingChoices.js';
import { Books } from '../models/Books.js';
import { CompanyGroup } from '../models/CompanyGroup.js';
import { Invoice } from '../models/Invoice.js';
import { Party } from '../models/Party.js';
import { PnrBlock } from '../models/PnrBlock.js';
import { Refund, rowsOf } from '../models/Refund.js';
import { BookingCategory, FlightClass, Gds, TicketType, VisitType } from '../models/sharedLists.js';
import { Vendor } from '../models/Vendor.js';
import { priceSchema, rate, ticketFields } from './bookingForms.js';
import { refundPapers } from './invoicePrints.js';

const [POST, UNPOST] = ['refund-posting:update', 'refund-unposting:update'];
const BATCH_VIEW = ['refund-posting:view', 'refund-unposting:view', 'refund-delete:view'];
const same = (one, other) => String(one ?? '') === String(other ?? '');
function mustHave(request, right, what) {
  if (!request.rights.includes(right)) throw new AppError(403, `You do not have the right to ${what}. Ask your administrator if you need it.`);
}
const needsReason = (reason) => { if (!reason) throw fieldError('reason', 'Write the reason. It is kept in the history.'); };

// ---------- The forms ----------
const empty = (label) => amount(label).nullable().default(null);
const rowSchema = z.object({
  _id: optionalId, booking: id('Booking'), number: optionalText('Ticket number', 20).transform((value) => value.toUpperCase()), people: z.array(id('Pax')).max(200).nullable().default(null), remarks: optionalText('Remarks', 500), seatFree: z.boolean().default(true),
  supplier: optionalId, vendor: optionalId, customerRate: rate.nullable().default(null), supplierRate: rate.nullable().default(null),
  amounts: z.array(z.object({ key: id('Charge'), customer: empty('The amount'), supplier: empty('The amount'), customerTyped: z.boolean().default(false), supplierTyped: z.boolean().default(false) })).max(200).default([]),
  cc: z.object({ customer: amount('CC').default(0), supplier: amount('CC').default(0) }).prefault({}),
  officerAmount: empty('The commission'), officerTyped: z.boolean().default(false),
});
const shared = {
  version: z.number().optional(), reason: optionalText('Reason'), post: z.boolean().default(false),
  type: z.enum(REFUND_TYPES, 'Refund type is required.').default('Issue'), date: day('Refund date'), adjustmentDate: optionalDay, remarks: optionalText('Remarks', 500),
};
const saleSchema = z.object({ ...shared, invoice: id('Sale invoice'), rows: z.array(rowSchema).max(100, 'A refund can have at most 100 bookings.') });
const openingSchema = z.object({
  ...shared, customer: id('Customer'), oldInvoice: optionalText('Invoice no.', 50), branchRate: rate.default(RATE_OF_ONE), groupRate: rate.default(RATE_OF_ONE),
  ticket: ticketFields.extend({ pax: text('Pax', 100), paxType: z.enum(PAX_TYPES, 'Pax type is required.').default('Adult') }),
});

// Checks what the ticket of an opening refund chooses from lists.
async function checkTicket(session, request, books, input) {
  const { ticket } = input;
  const fail = (field, message) => { throw fieldError(`ticket.${field}`, message); };
  const listed = async (model, value, filter = {}) => Boolean(await model.exists({ _id: value, ...filter }).session(session));
  if (!await listed(Party, input.customer, { $and: [{ company: books.company, kind: 'customer' }, ownParties(request, 'customer')] })) throw fieldError('customer', 'Choose a customer from the list.');
  if (!ticket.supplier || !await listed(Party, ticket.supplier, { $and: [{ company: books.company, kind: 'supplier' }, ownParties(request, 'supplier')] })) fail('supplier', 'Choose the supplier from the list.');
  if (!await listed(Vendor, ticket.vendor, { company: books.company, service: 'Ticket' })) fail('vendor', 'Choose the airline from the list.');
  if (!await listed(TicketType, ticket.ticketType)) fail('ticketType', 'Choose the ticket type from the list.');
  if (ticket.category && !await listed(BookingCategory, ticket.category, { service: 'Ticket' })) fail('category', 'Choose the category from the list.');
  if (ticket.gds && !await listed(Gds, ticket.gds)) fail('gds', 'Choose the GDS from the list.');
  if (ticket.block && !await listed(PnrBlock, ticket.block, { company: books.company })) fail('block', 'Choose the PNR group from the list.');
  for (const route of [ticket, ...ticket.conjunctions].flatMap((one) => one.routes)) if (route.flightClass && !await listed(FlightClass, route.flightClass)) fail('routes', 'Choose the flight class of each route from the list.');
  return { ...ticket, service: 'Ticket', numbers: [ticket.number, ...ticket.conjunctions.map((one) => one.number)].map(digitsOf).filter(Boolean) };
}

function branchFor(request, record) {
  const branch = request.branches.find((one) => one._id.equals(record.branch));
  if (!branch) throw new AppError(403, `${record.number} is in a branch that is not assigned to you, or is switched off. Ask your administrator if you need to change it.`);
  return branch;
}
function mustSee(request, record, what) {
  const customer = record?.customer?._id ?? record?.customer;
  const own = request.user.role === 'admin' || !request.user.customers.length || request.user.customers.some((one) => one.equals(customer));
  if (!record || !own || !request.assignedBranches.some((branch) => branch._id.equals(record.branch?._id ?? record.branch))) throw notFound(what);
  if (!record.company.equals(companyOf(request))) throw new AppError(409, `${record.number} belongs to another company. Switch to one of its branches first.`);
}
async function loadRefund(session, request, refundId, version, opening) {
  const refund = await loadForEdit(session, Refund, refundId, version, 'refund');
  if (refund.opening !== opening) throw notFound('refund');
  mustSee(request, refund, 'refund');
  branchFor(request, refund);
  if (refund.state === 'deleted') throw new AppError(409, `${refund.number} was deleted, so it can only be viewed.`);
  return refund;
}

// Puts the form of either kind on the refund, and returns warnings.
async function fill(session, request, books, refund, input) {
  if (!refund.opening) return (await fillRefund(session, request, books, refund, input)).warnings;
  const ticket = await checkTicket(session, request, books, input);
  const { currency } = request.branch.company;
  const group = await CompanyGroup.findOne().session(session);
  const { type, date, adjustmentDate, remarks, customer, oldInvoice } = input;
  return fillOpening(session, request, books, refund, {
    ticket, head: { type, date, adjustmentDate, remarks, customer, oldInvoice, branchRate: branchFor(request, refund).currency === currency ? RATE_OF_ONE : input.branchRate, groupRate: group.currency === currency ? RATE_OF_ONE : input.groupRate },
  });
}
const currencyOf = (request) => request.branch.company.currency;
const answerOf = ({ _id, number }, warnings) => ({ _id, number, warnings: [...new Set(warnings)] });

async function findSale(session, request, invoiceId) {
  const invoice = await Invoice.findById(invoiceId).session(session);
  mustSee(request, invoice, 'invoice');
  branchFor(request, invoice);
  if (invoice.state !== 'posted') throw fieldError('invoice', `${invoice.number} is not posted, so nothing can be refunded on it.`);
  return invoice;
}

function routesFor(opening) {
  const router = Router();
  const RIGHT = opening ? 'opening-refunds' : 'refund-invoices';
  const VIEW = [`${RIGHT}:view`, ...BATCH_VIEW];
  const schema = opening ? openingSchema : saleSchema;

  router.post('/', requireRight(`${RIGHT}:create`), async (request, response) => {
    const input = check(schema, request.body);
    if (input.post) mustHave(request, POST, 'post refunds');
    response.status(201).json(await inTransaction(async (session) => {
      const books = await openBooks(session, request);
      const invoice = opening ? null : await findSale(session, request, input.invoice);
      const refund = new Refund({ company: books.company, branch: invoice?.branch ?? request.branch._id, opening, invoice: invoice?._id, preparedBy: request.user.displayName });
      refund.number = '-';
      const warnings = await fill(session, request, books, refund, input);
      const prefix = opening ? books.numbering.openingRefundPrefix : (await VisitType.findById(invoice.visitType).session(session))?.refundPrefix ?? books.numbering.refundPrefix;
      refund.number = nextNumber(books, books.numbering.invoiceScheme, prefix, input.date);
      const saved = input.post ? await postRefund(session, request, books, refund, input.reason) : [];
      await finishRefund(session, request, books, refund, { action: input.post ? 'Posted' : 'Created', reason: input.reason, before: null, was: '', saved });
      return answerOf(refund, [...warnings, ...await closeBooks(session, books)]);
    }));
  });

  router.put('/:id', requireRight(`${RIGHT}:update`), async (request, response) => {
    const input = check(schema, request.body);
    response.json(await inTransaction(async (session) => {
      const books = await openBooks(session, request);
      const refund = await loadRefund(session, request, request.params.id, input.version, opening);
      if (refund.locked) throw new AppError(409, `${refund.number} is locked. Unlock it first.`);
      if (!opening && !refund.invoice.equals(input.invoice)) throw fieldError('invoice', 'The sale invoice of a saved refund cannot change. Delete this refund and add another one.');
      const wasPosted = refund.state === 'posted';
      if (wasPosted) needsReason(input.reason);
      if (wasPosted || input.post) mustHave(request, POST, 'post refunds');
      const text = await refundText(session, books, refund, currencyOf(request));
      const was = figuresOf(refund);
      const old = rowsOf(refund).map((row) => row.toObject());
      const before = new Map(wasPosted ? rowsOf(refund).map((row) => [String(row._id), contentOf(refund, row)]) : []);
      const oldCustomer = refund.customer;
      const warnings = await fill(session, request, books, refund, input);
      if (wasPosted && !same(oldCustomer, refund.customer)) throw fieldError('customer', 'The customer of a posted refund cannot change. Unpost it first.');
      let saved = [];
      if (wasPosted) {
        const answer = await correctRefund(session, request, books, refund, { before, old, reason: input.reason });
        ({ saved } = answer);
        warnings.push(...answer.warnings);
        const wanted = input.adjustmentDate || input.date;
        const moved = rowsOf(refund).find((row) => dateOf(refund, row) > wanted);
        if (saved.length && moved) warnings.push(`The correction counts from ${dateText(dateOf(refund, moved))}, so that earlier reports stay as they were.`);
      } else if (input.post) saved = await postRefund(session, request, books, refund, input.reason);
      await finishRefund(session, request, books, refund, { action: wasPosted ? 'Corrected' : input.post ? 'Posted' : 'Modified', reason: input.reason, before: text, was, saved });
      return answerOf(refund, [...warnings, ...await closeBooks(session, books)]);
    }));
  });

  router.get('/', requireRight(...VIEW), async (request, response) => {
    const { state, locked, from, to, customer } = request.query;
    const search = String(request.query.search ?? '').trim();
    const pattern = new RegExp(escapeRegex(search), 'i');
    const company = companyOf(request);
    const own = ownParties(request, 'customer');
    const [parties, invoices] = search ? [await Party.find({ company, kind: 'customer', name: pattern }).distinct('_id'), await Invoice.find({ company, number: pattern }).distinct('_id')] : [[], []];
    const list = await listPage(Refund, { ...request.query, search: '' }, {
      filter: {
        company, branch: { $in: request.reportingBranches.map((branch) => branch._id) }, ...(request.query.all !== 'true' && { opening }),
        state: ['draft', 'posted', 'deleted'].includes(state) ? state : { $ne: 'deleted' }, ...(locked === 'no' && { locked: false }),
        ...((from || to) && { date: { ...(from && { $gte: String(from) }), ...(to && { $lte: String(to) }) } }),
        $and: [customer ? { customer: check(z.object({ customer: id('Customer') }), { customer }).customer } : {}, own._id ? { customer: own._id } : {}],
        ...(search && { $or: [...['number', 'oldInvoice', 'remarks', 'rows.number', 'rows.people.name', 'rows.ticket.pnr'].map((field) => ({ [field]: pattern })), { customer: { $in: parties } }, { invoice: { $in: invoices } }] }),
      },
      searchIn: [], sort: { date: -1, _id: -1 }, select: 'number type date adjustmentDate customer invoice oldInvoice branch total payable state locked opening rows.number rows.supplier rows.removed rows.people.name __v',
    });
    await Refund.populate(list.rows, [{ path: 'customer', select: 'name' }, { path: 'branch', select: 'name' }, { path: 'invoice', select: 'number' }, { path: 'rows.supplier', select: 'name' }]);
    response.json({
      ...list,
      rows: list.rows.map(({ rows, ...one }) => {
        const [first] = rows.filter((row) => !row.removed);
        return { ...one, ticketNumber: first?.number ?? '', supplier: first?.supplier?.name ?? '', pax: first?.people[0]?.name ?? '' };
      }),
    });
  });

  if (!opening) {
    // Finds the sale invoice by its number, a ticket number or a PNR.
    router.get('/find', requireRight(`${RIGHT}:view`), async (request, response) => {
      const { invoice, ticket, pnr } = check(z.object({ invoice: optionalText('Sale invoice number', 50), ticket: optionalText('Ticket no.', 30), pnr: optionalText('PNR', 20) }), request.query);
      const [field, label] = invoice ? ['invoice', `invoice ${invoice}`] : ticket ? ['ticket', `ticket ${ticket}`] : ['pnr', `PNR ${pnr}`];
      if (!invoice && !ticket && !pnr) throw fieldError('invoice', 'Sale invoice number is required.');
      const company = companyOf(request);
      const wanted = invoice ? { number: invoice.toUpperCase() } : { _id: { $in: await Booking.find({ company, removed: false, voided: null, ...(ticket ? { numbers: digitsOf(ticket) } : { pnr: pnr.toUpperCase() }) }).distinct('invoice') } };
      const found = await Invoice.find({ company, branch: { $in: request.branches.map((branch) => branch._id) }, type: 'Booking', state: 'posted', $and: [wanted, ownParties(request, 'customer')._id ? { customer: ownParties(request, 'customer')._id } : {}] }).sort('-date').limit(20).select('number date printName').lean();
      if (!found.length) throw fieldError(field, `There is no posted invoice for ${label} in your branches. Check it and try again.`);
      response.json({ invoices: found });
    });

    // The sale invoice as the form shows it: its bookings, and what is left of every charge.
    router.get('/sale/:id', requireRight(`${RIGHT}:view`), async (request, response) => {
      const { except } = check(z.object({ except: optionalId }), request.query);
      response.json(await saleFor(request, request.params.id, except));
    });

    // Works out one booking while staff type it. It saves nothing.
    router.post('/price', requireRight(`${RIGHT}:view`), async (request, response) => {
      const { except, row: typed } = check(z.object({ except: optionalId, row: rowSchema }), request.body);
      const booking = await Booking.findOne({ _id: typed.booking, company: companyOf(request), removed: false, voided: null });
      const invoice = booking && await Invoice.findById(booking.invoice);
      mustSee(request, invoice, 'invoice');
      const books = await Books.findOne({ company: companyOf(request) });
      const refund = except ? await Refund.findOne({ _id: except, invoice: invoice._id }) : null;
      const kept = refund && rowsOf(refund).find((one) => one.booking.equals(booking._id));
      const travellers = invoice.passengers.filter((pax) => [booking.pax, ...booking.paxes].some((one) => one && pax._id.equals(one)));
      const people = typed.people ? travellers.filter((pax) => typed.people.includes(String(pax._id))) : travellers;
      const used = await usedOn(null, [booking], except);
      const { row, warnings } = await workOutRow(null, books, pricing(null, books, currencyOf(request)), { invoice, booking, used: used.get(String(booking._id)), kept }, {
        ...typed, people, supplier: typed.supplier || String(booking.supplier), vendor: typed.vendor || String(booking.vendor), customerRate: typed.customerRate ?? booking.customerRate, supplierRate: typed.supplierRate ?? booking.supplierRate,
      }, (message) => { throw new AppError(422, message.charAt(0).toUpperCase() + message.slice(1)); });
      response.json({ charges: chargeTable(booking, used.get(String(booking._id)), row), officer: officerOf(booking, used, row), totals: row.totals, warnings });
    });
  }

  if (opening) {
    // Works out the ticket while staff type it. It saves nothing.
    router.post('/price', requireRight(`${RIGHT}:view`), async (request, response) => {
      const { _id, customer, amounts, refresh, block: _block, ...input } = check(priceSchema, request.body);
      const books = await Books.findOne({ company: companyOf(request) });
      await checkTicket(null, request, books, { customer, ticket: { ...input, number: '', conjunctions: [], routes: [] } });
      const old = _id ? await Refund.findOne({ _id, opening: true, company: books.company }) : null;
      if (old) mustSee(request, old, 'refund');
      const [row] = old ? rowsOf(old) : [];
      const keeps = row && !refresh && same(old.customer, customer) && ['supplier', 'vendor', 'ticketType'].every((key) => same(row[key], input[key]));
      const { lines: _lines, worked: _worked, ...priced } = await pricing(null, books, currencyOf(request)).price(
        { ...input, officer: null, amounts: Object.fromEntries(amounts.map(({ field, ...typed }) => [field, typed])) }, { customer, kept: keeps ? row.toObject() : null, refund: true },
      );
      response.json({ ...priced, kept: Boolean(keeps) });
    });
  }

  router.get('/:id/paper', requireRight(`${RIGHT}:view`), async (request, response) => {
    const refund = await Refund.findOne({ _id: request.params.id, opening }).lean();
    mustSee(request, refund, 'refund');
    const [paper] = await refundPapers([refund]);
    response.json(paper);
  });

  router.get('/:id', requireRight(...VIEW), async (request, response) => {
    mustSee(request, await Refund.findOne({ _id: request.params.id, opening }).lean(), 'refund');
    const refund = await Refund.findById(request.params.id).populate('customer', 'code name account address1 address2 phone1 fax ntn salesTaxNumber').populate('branch', 'name code')
      .populate('rows.supplier rows.vendor rows.ticketType rows.ticket.gds rows.ticket.category rows.ticket.block', 'name code characterCode title').populate('rows.ticket.routes.flightClass rows.ticket.conjunctions.routes.flightClass', 'name').lean();
    const [history, items, account] = await Promise.all([
      AuditLog.find({ document: refund._id }).sort('at _id').lean(), openItems({ accounts: [refund.customer.account], settled: true }), Account.findById(refund.customer.account).lean(),
    ]);
    const item = items.find((one) => one.document.equals(refund._id));
    const rows = refund.rows.filter((row) => !row.removed);
    const answer = { ...refund, rows, history, currency: account.currency, free: refund.state === 'posted' ? item?.open ?? 0 : null };
    if (opening) {
      const [row] = rows;
      const plain = { ...row, supplier: row.supplier._id, vendor: row.vendor._id, ticketType: row.ticketType?._id };
      return response.json({ ...answer, input: inputOf(plain) });
    }
    const hydrated = await Refund.findById(refund._id);
    response.json({ ...answer, form: formOf(hydrated).rows, sale: await saleFor(request, String(refund.invoice), String(refund._id)) });
  });

  // ---------- What can be done without opening the form ----------
  const ACTIONS = {
    post: {
      action: 'Posted', rights: () => [[POST, 'post refunds']], from: 'draft', batch: true,
      // The sale and its other refunds can have changed since the draft was saved, so it is worked out again.
      async work(session, request, books, refund, reason) {
        const warnings = refund.opening ? [] : (await fillRefund(session, request, books, refund, check(saleSchema, { ...formOf(refund), invoice: String(refund.invoice) }))).warnings;
        return { saved: await postRefund(session, request, books, refund, reason), warnings };
      },
    },
    unpost: { action: 'Unposted', rights: () => [[UNPOST, 'unpost refunds']], from: 'posted', reason: true, batch: true, work: unpostRefund },
    delete: {
      action: 'Deleted', reason: true, batch: true,
      rights: (refund, isBatch) => [
        isBatch ? ['refund-delete:delete', 'delete refunds in batches'] : [`${RIGHT}:delete`, 'delete refunds'],
        ...(refund.state === 'posted' ? [[UNPOST, 'unpost refunds, which deleting a posted one needs']] : []),
      ],
      async work(session, request, books, refund, reason) {
        const answer = refund.state === 'posted' ? await unpostRefund(session, request, books, refund, reason) : {};
        refund.state = 'deleted';
        return answer;
      },
    },
    lock: { action: 'Locked', rights: () => [[`${RIGHT}:lock`, 'lock refunds']], from: 'posted', work(session, request, books, refund) { refund.locked = true; } },
    unlock: { action: 'Unlocked', rights: () => [[`${RIGHT}:unlock`, 'unlock refunds']], reason: true, work(session, request, books, refund) { refund.locked = false; } },
  };

  async function runAction(request, name, { id: refundId, version, opening: isOpening = opening }, reason, isBatch) {
    const { action, rights, from, reason: reasonNeeded, work } = ACTIONS[name];
    if (reasonNeeded) needsReason(reason);
    return inTransaction(async (session) => {
      const books = await openBooks(session, request);
      const refund = await loadRefund(session, request, refundId, version, isOpening);
      for (const [right, what] of rights(refund, isBatch)) mustHave(request, right, what);
      if (refund.locked && name !== 'unlock') throw new AppError(409, `${refund.number} is locked. Unlock it first.`);
      if (from && refund.state !== from) throw new AppError(409, from === 'draft' ? `${refund.number} is already posted.` : `${refund.number} is not posted.`);
      const before = await refundText(session, books, refund, currencyOf(request));
      const was = figuresOf(refund);
      const { saved = [], warnings = [] } = await work(session, request, books, refund, reason) ?? {};
      await finishRefund(session, request, books, refund, { action, reason, before, was, saved });
      const late = saved.find((entry) => entry.reverses && !rowsOf(refund).some((row) => String(row._id) === entry.part && dateOf(refund, row) === entry.date));
      return { number: refund.number, warnings: [...(late ? [`${refund.number} is cancelled from ${dateText(late.date)}, so that earlier reports stay as they were.`] : []), ...warnings, ...await closeBooks(session, books)] };
    });
  }

  const item = { id: id('Refund'), version: z.number() };
  // Each refund is handled alone, so one that fails does not stop the others. The batch pages list both kinds.
  router.post('/batch/:action', async (request, response) => {
    const { action, items, reason } = check(z.object({
      action: z.enum(Object.keys(ACTIONS).filter((name) => ACTIONS[name].batch)),
      items: z.array(z.object({ ...item, opening: z.boolean().default(false), number: optionalText('Refund no.') })).min(1, 'Tick at least one refund.').max(100, 'Choose at most 100 refunds at a time.'),
      reason: optionalText('Reason'),
    }), { ...request.body, action: request.params.action });
    if (ACTIONS[action].reason) needsReason(reason);
    const results = [];
    for (const one of items) {
      try {
        const { warnings } = await runAction(request, action, one, reason, true);
        results.push({ number: one.number, done: true, message: warnings.join(' ') });
      } catch (error) {
        if (!(error instanceof AppError)) console.error(`Batch ${action} of refund ${one.id}`, error);
        results.push({ number: one.number, done: false, message: error instanceof AppError ? error.message : 'Something went wrong on our side. Try this one again.' });
      }
    }
    response.json(results);
  });
  router.post('/:id/:action', async (request, response) => {
    const { action, reason, ...one } = check(z.object({ ...item, action: z.enum(Object.keys(ACTIONS)), reason: optionalText('Reason') }), { ...request.body, ...request.params });
    response.json(await runAction(request, action, one, reason, false));
  });
  return router;
}

// ---------- What the form shows of the sale ----------
// Each charge of a booking with what was sold, what is left, and what this row gives back.
function chargeTable(booking, used, row = null) {
  const list = new Map();
  for (const { charge, key, left } of leftOf(booking, used)) {
    const one = list.get(key) ?? { key, name: charge.name, role: charge.role };
    const own = row?.charges.find((item) => same(item.field ?? item.tax, key) && item.side === charge.side);
    one[charge.side] = { sold: charge.amount, left, effect: charge.effect, ...(row && { amount: own?.amount ?? 0, isTyped: own?.typedAs === 'amount' }) };
    list.set(key, one);
  }
  return [...list.values()];
}
const officerOf = (booking, used, row) => (booking.officer?.party ? { sold: booking.officer.amount, left: booking.officer.amount - used.get(String(booking._id)).officer, amount: row?.officer.amount ?? null } : null);

async function saleFor(request, invoiceId, except) {
  const invoice = await Invoice.findById(invoiceId);
  mustSee(request, invoice, 'invoice');
  await invoice.populate([{ path: 'customer', select: 'code name account' }, { path: 'visitType officer staff iataNumber', select: 'name' }, { path: 'branch', select: 'name' }]);
  const bookings = await Booking.find({ invoice: invoice._id, removed: false, voided: null }).sort('position');
  const used = await usedOn(null, bookings, except);
  await Booking.populate(bookings, [{ path: 'supplier vendor ticketType category gds block room roomView visaType vehicle transportSector country', select: 'name title code characterCode' }, { path: 'routes.flightClass conjunctions.routes.flightClass', select: 'name' }]);
  const currencies = new Map((await Account.find({ company: invoice.company }).select('currency').lean()).map((account) => [String(account._id), account.currency]));
  const suppliers = new Map((await Party.find({ _id: { $in: bookings.map((one) => one.supplier._id) } }).select('account').lean()).map((party) => [String(party._id), currencies.get(String(party.account))]));
  const { customer, visitType, officer, staff, iataNumber, passengers, number, date, adjustmentDate, printName, clientXo, remarks, mode, branch, total } = invoice.toObject();
  return {
    _id: invoice._id, number, date, adjustmentDate, customer: { ...customer, currency: currencies.get(String(customer.account)) }, visitType, officer, staff, iataNumber, passengers, printName, clientXo, remarks, mode, branch, total,
    bookings: bookings.map((booking) => {
      const own = used.get(String(booking._id));
      const { charges: _charges, ...rest } = booking.toObject();
      return { ...rest, name: nameOfRow(booking), currency: suppliers.get(String(booking.supplier._id)), charges: chargeTable(booking, own), officer: officerOf(booking, used), isAllRefunded: isAllRefunded(booking, own), isPartRefunded: leftOf(booking, own).some((one) => one.left < one.charge.amount) };
    }),
  };
}

export const refundRoutes = routesFor(false);
export const openingRefundRoutes = routesFor(true);
