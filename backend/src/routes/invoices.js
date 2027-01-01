// Sale invoices: the form with its passengers and bookings, and what can be done with a saved one.
import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { openItems } from '../ledger/allocations.js';
import { inputOf, pricing } from '../ledger/bookings.js';
import { companyOf, nextNumber, openBooks } from '../ledger/books.js';
import { bookingsOf, checkCredit, checkDuplicates, contentOf, correctInvoice, dateOf, digitsOf, finishChange, invoiceText, likelySeat, mustNotBeRefunded, nameOf, pendingWarnings, postInvoice, refundsOf, setTotals, unpostInvoice, usedBefore, voidedOf } from '../ledger/invoices.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { isAllRefunded, usedOn } from '../ledger/refunds.js';
import { findTicket, findVoided, undoVoid, voidTicket } from '../ledger/voids.js';
import { dateText } from '../lib/dates.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { escapeRegex, listPage } from '../lib/list.js';
import { moneyText, RATE_OF_ONE } from '../lib/money.js';
import { amount, check, day, id, optionalDay, optionalId, optionalText, text } from '../lib/validate.js';
import { mayUseVisitType, ownParties, requireRight } from '../middleware/access.js';
import { AuditLog } from '../models/AuditLog.js';
import { BOOKING_STATUSES, COSTING_OPTIONS, DOCUMENT_TYPES, INVOICE_MODES, INVOICE_TYPES, PAX_TYPES, TICKET_SECTORS } from '../models/bookingChoices.js';
import { Account } from '../models/Account.js';
import { Booking, travellersOf } from '../models/Booking.js';
import { Books } from '../models/Books.js';
import { CityTax } from '../models/charges.js';
import { CompanyGroup } from '../models/CompanyGroup.js';
import { Invoice } from '../models/Invoice.js';
import { Currency } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { PnrBlock } from '../models/PnrBlock.js';
import { Receipt } from '../models/Receipt.js';
import { detailsOf, FOR_SEVERAL, isRecord, vendorName } from '../models/serviceDetails.js';
import { BookingCategory, Country, DynamicField, FlightClass, Gds, IataNumber, Room, RoomView, SERVICES, TicketType, TourDocument, TransportSector, Vehicle, VisaType, VisitType } from '../models/sharedLists.js';
import { User } from '../models/User.js';
import { Vendor } from '../models/Vendor.js';
import { bookingSchema, checkDetails, code, priceSchema, rate } from './bookingForms.js';
import { takeMoney } from './receipts.js';

export const invoiceRoutes = Router();

const VIEW = 'sale-invoices:view';
const [POST, UNPOST] = ['invoice-posting:update', 'invoice-unposting:update'];
const BATCH_VIEW = ['invoice-posting:view', 'invoice-unposting:view', 'invoice-delete:view'];
const same = (one, other) => String(one ?? '') === String(other ?? '');
function mustHave(request, right, what) {
  if (!request.rights.includes(right)) throw new AppError(403, `You do not have the right to ${what}. Ask your administrator if you need it.`);
}
const needsReason = (reason) => { if (!reason) throw fieldError('reason', 'Write the reason. It is kept in the history.'); };

// ---------- The form ----------
const receiptSchema = z.object({
  type: id('Voucher type'), account: optionalId, amount: amount('Receipt amount'), chequeNumber: optionalText('Cheque number', 50), chequeStatus: z.string().default(''), reference: optionalText('Reference no.', 100),
  parts: z.array(z.looseObject({})).max(10).default([]),
}).nullable().default(null);
const schema = z.object({
  version: z.number().optional(), reason: optionalText('Reason'), post: z.boolean().default(false),
  type: z.enum(INVOICE_TYPES, 'Invoice type is required.'), mode: z.enum(INVOICE_MODES, 'Payment mode is required.'), date: day('Invoice date'), adjustmentDate: optionalDay,
  customer: id('Customer'), visitType: id('Visit type'), printName: text('Print name', 100), officer: optionalId, staff: optionalId, clientXo: optionalText('Client XO', 50), remarks: optionalText('Remarks', 500), iataNumber: optionalId,
  customerRate: rate.nullable().default(null), branchRate: rate, groupRate: rate,
  passengers: z.array(z.object({
    _id: id('Pax'), name: text('Pax', 100), type: z.enum(PAX_TYPES, 'Pax type is required.'), passport: code('PP no.', 30), passportExpiry: optionalDay, cnic: optionalText('CNIC', 30), email: optionalText('Email', 100), phone: optionalText('Phone', 50), ntn: optionalText('NTN', 50), nationality: optionalId, poi: optionalText('POI', 100),
  })).max(200, 'An invoice can have at most 200 passengers.').refine((list) => new Set(list.map((one) => one._id)).size === list.length, 'A passenger is in the list twice. Reload the page and try again.'),
  documents: z.array(z.object({ document: id('Document'), reference: optionalText('Reference', 100), status: optionalText('Status', 50), count: z.number().int().min(0).max(999).default(0) })).max(50).default([]),
  bookings: z.array(bookingSchema).max(100, 'An invoice can have at most 100 bookings.'),
  receipt: receiptSchema,
}).refine((input) => input.type !== 'Quotation' || !input.post, { path: ['type'], message: 'A quotation never posts. Save it, and make a booking from it later.' })
  .refine((input) => !input.receipt || input.type === 'Booking', { path: ['receipt'], message: 'A quotation takes no money.' })
  .refine((input) => !input.receipt || input.mode !== 'Credit', { path: ['mode'], message: 'Credit means that no money was paid. Choose how it was paid, or empty the receipt amount.' });

const amountsOf = (list) => Object.fromEntries(list.map(({ field, ...typed }) => [field, typed]));
const branchFor = (request, invoice) => request.branches.find((branch) => branch._id.equals(invoice.branch)) ?? (() => { throw new AppError(403, `${invoice.number} is in a branch that is not assigned to you, or is switched off. Ask your administrator if you need to change it.`); })();

// Checks the parts of the form that are chosen from lists. `known` is what the invoice had, so an old choice can stay.
async function checkHead(session, request, books, input, known) {
  const exists = async (model, value, filter = {}) => Boolean(await model.exists({ _id: value, ...filter }).session(session));
  const { company } = books;
  const customer = await Party.findOne({ $and: [{ _id: input.customer, company, kind: 'customer' }, ownParties(request, 'customer')] }).session(session).lean();
  if (!customer) throw fieldError('customer', 'Choose a customer from the list.');
  if (!await exists(VisitType, input.visitType, { company })) throw fieldError('visitType', 'Choose a visit type from the list.');
  if (!same(known?.visitType, input.visitType) && !mayUseVisitType(request, input.visitType)) throw fieldError('visitType', 'This visit type is not assigned to you. Choose another one.');
  if (input.officer && !await exists(Party, input.officer, { company, kind: 'officer' })) throw fieldError('officer', 'Choose a sales officer from the list.');
  if (input.staff && !await exists(Party, input.staff, { company, kind: 'staff' })) throw fieldError('staff', 'Choose a staff member from the list.');
  if (input.iataNumber && !await exists(IataNumber, input.iataNumber)) throw fieldError('iataNumber', 'Choose an IATA number from the list.');
  const { currency } = await Account.findById(customer.account).session(session).lean();
  const isForeign = currency !== request.branch.company.currency;
  if (isForeign && !input.customerRate) throw fieldError('customerRate', `${customer.name} is kept in ${currency}. Enter the exchange rate.`);
  for (const [index, pax] of input.passengers.entries()) {
    if (pax.nationality && !await exists(Country, pax.nationality)) throw fieldError(`passengers.${index}`, `Choose the nationality of ${pax.name} from the list.`);
    if (books.rules.get('passport') && !(pax.passport && pax.passportExpiry)) throw fieldError(`passengers.${index}`, `Enter the passport number and expiry date of ${pax.name}. The rule checkboxes make them required.`);
  }
  for (const { document } of input.documents) if (!await exists(TourDocument, document)) throw fieldError('documents', 'Choose each document from the list.');
  return { customer, isForeign };
}

async function checkDynamic(session, customer, booking, fail) {
  const wanted = await DynamicField.find({ _id: { $in: (customer.dynamicFields ?? []).map((one) => one.field) }, services: booking.service }).session(session).lean();
  const values = [];
  for (const field of wanted) {
    const value = field.locked ? field.value : booking.dynamicFields.find((one) => one.field === String(field._id))?.value ?? '';
    const { mandatory } = customer.dynamicFields.find((one) => one.field.equals(field._id));
    if (mandatory && !value) fail(`enter ${field.name}. This customer needs it.`);
    if (value && field.type === 'Numeric' && !Number.isFinite(Number(value))) fail(`${field.name} must be a number.`);
    if (value && field.type === 'Combo' && !field.value.split(',').map((one) => one.trim()).includes(value)) fail(`choose ${field.name} from its list.`);
    values.push({ field: field._id, value });
  }
  return values;
}

// Checks what a booking chooses from lists, and returns its vendor.
async function checkBooking(session, books, invoice, row, fail) {
  const { service } = row;
  const isListed = (one) => invoice.passengers.some((pax) => pax._id.equals(one));
  if (service === 'Ticket' ? !isListed(row.pax) : [row.pax, ...row.paxes ?? []].some((one) => one && !isListed(one))) fail(`choose the passenger${FOR_SEVERAL.includes(service) ? 's' : ''} from the list of this invoice.`);
  if (service === 'Hotel' && row.costing !== 'Room' && !row.paxes.length) fail(`choose the passengers. The costing option ${row.costing} multiplies by them.`);
  if (service === 'Visa' && !row.paxes.length) fail('choose the passengers. The visa rates are for each of them.');
  if ((row.category || service === 'Ticket') && !await BookingCategory.exists({ _id: row.category, service }).session(session)) fail('choose the category from the list.');
  const vendor = await Vendor.findOne({ _id: row.vendor, company: books.company, service }).session(session);
  if (!vendor) fail(`choose the ${vendorName(service).toLowerCase()} from the list.`);
  await checkDetails(session, row, fail);
  if (service !== 'Ticket') return vendor;
  if (!await TicketType.exists({ _id: row.ticketType }).session(session)) fail('choose the ticket type from the list.');
  if (!await Gds.exists({ _id: row.gds }).session(session)) fail('choose the GDS from the list.');
  for (const one of [row, ...row.conjunctions].flatMap((ticket) => ticket.routes)) if (one.flightClass && !await FlightClass.exists({ _id: one.flightClass }).session(session)) fail('choose the flight class of each route from the list.');
  return vendor;
}
const countsOf = (booking, passengers) => {
  const types = travellersOf(booking, passengers).map((one) => one.type);
  return Object.fromEntries(PAX_TYPES.map((type) => [type.toLowerCase(), types.filter((one) => one === type).length]));
};

// Puts the checked form on the invoice, and works out every booking again. Nothing is saved yet.
async function fillInvoice(session, request, books, invoice, input) {
  const { bookings: rows, receipt: _receipt, version: _version, reason: _reason, post: _post, type: _type, ...head } = input;
  const known = invoice.isNew ? null : { customer: invoice.customer, officer: invoice.officer, visitType: invoice.visitType };
  const branch = branchFor(request, invoice);
  const { customer, isForeign } = await checkHead(session, request, books, input, known);
  const group = await CompanyGroup.findOne().session(session);
  const { currency } = branch.company;
  invoice.set({
    ...head, adjustmentDate: input.adjustmentDate || input.date, customerRate: isForeign ? input.customerRate : null,
    branchRate: branch.currency === currency ? RATE_OF_ONE : input.branchRate, groupRate: group.currency === currency ? RATE_OF_ONE : input.groupRate,
  });

  const old = invoice.isNew ? [] : await bookingsOf(session, invoice);
  let position = invoice.isNew ? 0 : (await Booking.findOne({ invoice: invoice._id }).sort('-position').session(session))?.position ?? 0;
  const prices = pricing(session, books, currency);
  const [bookings, warnings] = [[], []];
  for (const [index, row] of rows.entries()) {
    const found = row._id && old.find((one) => one._id.equals(row._id));
    if (row._id && !found) throw new AppError(409, 'A booking on this invoice no longer exists. Reload the page and make your change again.');
    const booking = found || new Booking({ company: books.company, branch: invoice.branch, invoice: invoice._id, position: position += 1 });
    const name = nameOf({ service: row.service, number: row.number, position: rows.slice(0, index + 1).filter((one) => one.service === row.service).length });
    const fail = (message) => { const full = `${name}: ${message}`; throw new AppError(422, full, { [`bookings.${index}`]: full }); };
    const { _id, auto, amounts, refresh, dynamicFields: _dynamic, officerPercent, officerAmount, cityTaxes, ...values } = row;

    if (found && found.service !== row.service) fail('the service of a saved booking cannot change. Remove it and add another one.');
    const vendor = await checkBooking(session, books, invoice, row, fail);
    values.counts = countsOf(row, invoice.passengers);
    let seat = null;
    if (row.block) {
      const likely = await likelySeat(session, books, invoice, { _id: booking._id, block: row.block });
      ({ seat } = likely);
      values.supplier = String(likely.block.supplier);
      if (!likely.isFree) warnings.push(`The block ${likely.block.title} has no free seat for this customer now.`);
      if ((row.ownDate || invoice.adjustmentDate) > likely.block.endDate) warnings.push(`The block ${likely.block.title} ended on ${dateText(likely.block.endDate)}, before the date of ${name}.`);
    }
    const isSame = found && same(found.supplier, values.supplier);
    if (!values.supplier || (!isSame && !await Party.exists({ $and: [{ _id: values.supplier, company: books.company, kind: 'supplier' }, row.block ? {} : ownParties(request, 'supplier')] }).session(session))) fail('choose the supplier from the list.');

    if (auto && !values.number) {
      if (!vendor.nextTicket) fail(`${vendor.name} has no next ticket number. Enter it on the page of the airline, or type the number here.`);
      values.number = formatTicket(vendor.nextTicket);
      vendor.nextTicket = String(BigInt(vendor.nextTicket) + 1n).padStart(vendor.nextTicket.length, '0');
      if (session) await vendor.save({ session });
    }
    if (row.service === 'Ticket' && !values.number && invoice.type === 'Booking') fail('ticket number is required.');
    // Everything that chooses the settings is as it was, so the booking keeps the ones it has.
    const keeps = found && !refresh && same(known.customer, invoice.customer) && same(known.officer, invoice.officer) && isSame
      && ['vendor', 'ticketType', 'block'].every((key) => same(found[key], row[key]));
    let priced;
    try {
      priced = await prices.price({ ...values, amounts: amountsOf(amounts), cityTaxes, officer: invoice.officer, officerPercent, officerAmount, customerRate: row.customerRate ?? invoice.customerRate }, { customer: invoice.customer, kept: keeps ? found.toObject() : null, seat });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      fail(error.message);
    }
    booking.set({ ...values, ...priced, ownDate: row.ownDate === invoice.adjustmentDate ? '' : row.ownDate, dynamicFields: await checkDynamic(session, customer, row, fail), numbers: row.service === 'Ticket' ? [values.number, ...row.conjunctions.map((one) => one.number)].map(digitsOf).filter(Boolean) : [] });
    warnings.push(...priced.warnings.map((one) => `${nameOf(booking)}: ${one}`));
    if (booking.totals.customer.companyNet < booking.totals.supplier.companyNet) warnings.push(`${nameOf(booking)} is sold ${moneyText(booking.totals.supplier.companyNet - booking.totals.customer.companyNet)} below its cost.`);
    bookings.push(booking);
  }
  // In another currency the invoice is settled as one amount, so all of it counts from one day.
  if (bookings.some((one) => one.customerRate || one.supplierRate) && bookings.some((one) => one.ownDate)) throw fieldError('bookings', 'This invoice has a customer or supplier in another currency, so all its bookings count from the adjustment date of the invoice. Empty the dates of the bookings.');
  await checkDuplicates(session, books, invoice, bookings);
  await setTotals(session, invoice, bookings);
  return { bookings, removed: old.filter((one) => !bookings.includes(one)), warnings };
}
// 2357890876543 to 235-7890-876-543, as on the ticket.
export const formatTicket = (digits) => digits.replace(/^(\d{3})(\d{4})(\d{3})(\d{3})$/, '$1-$2-$3-$4');

async function takeSaleMoney(session, request, books, invoice, receipt) {
  if (!receipt || (!receipt.amount && !receipt.parts.length)) return [];
  if (!invoice.branch.equals(request.branch._id)) throw fieldError('receipt', 'Money is received in the branch you work in now, and this invoice is in another one. Switch to that branch first.');
  if (await Receipt.exists({ invoice: invoice._id, state: { $ne: 'deleted' } }).session(session)) throw fieldError('receipt', 'This invoice already has a receipt. Add another one on the Customer receipts page.');
  try {
    return await takeMoney(session, request, books, invoice, receipt);
  } catch (error) {
    if (!(error instanceof AppError) || !error.fields) throw error;
    throw new AppError(error.status, Object.values(error.fields)[0], Object.fromEntries(Object.entries(error.fields).map(([key, message]) => [`receipt.${key}`, message])));
  }
}

const answerOf = (invoice, receipts, warnings) => ({ _id: invoice._id, number: invoice.number, receipts: receipts.map(({ _id, number, state }) => ({ _id, number, state })), warnings: [...new Set(warnings)] });
const draftReceipts = (receipts) => receipts.filter((one) => one.state === 'draft').map((one) => `${one.number} is saved as a draft, because you may not post receipts.`);

// Makes a new invoice inside a transaction that is already open. The uploads use it too.
export async function createInvoice(session, request, books, input, { quotation = null, action } = {}) {
  const visit = await VisitType.findOne({ _id: input.visitType, company: books.company }).session(session);
  if (!visit) throw fieldError('visitType', 'Choose a visit type from the list.');
  const invoice = new Invoice({ company: books.company, branch: request.branch._id, type: input.type, quotation, preparedBy: request.user.displayName });
  const { bookings, warnings } = await fillInvoice(session, request, books, invoice, input);
  invoice.number = nextNumber(books, books.numbering.invoiceScheme, input.type === 'Quotation' ? 'QT' : visit.salePrefix, input.date);
  const receipts = await takeSaleMoney(session, request, books, invoice, input.receipt);
  let saved = [];
  if (input.post) {
    saved = await postInvoice(session, request, books, invoice, bookings, input.reason);
    warnings.push(...pendingWarnings(bookings), ...await checkCredit(session, books, invoice.customer));
  } else for (const booking of bookings) await booking.save({ session });
  await finishChange(session, request, invoice, bookings, { action, reason: input.reason, before: null, saved });
  return { invoice, receipts, warnings: [...warnings, ...draftReceipts(receipts)] };
}

invoiceRoutes.post('/', requireRight('sale-invoices:create'), async (request, response) => {
  const input = check(schema, request.body);
  if (input.post) mustHave(request, POST, 'post invoices');
  response.status(201).json(await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const { invoice, receipts, warnings } = await createInvoice(session, request, books, input);
    return answerOf(invoice, receipts, [...warnings, ...await closeBooks(session, books)]);
  }));
});

invoiceRoutes.put('/:id', requireRight('sale-invoices:update'), async (request, response) => {
  const input = check(schema, request.body);
  response.json(await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const invoice = await loadInvoice(session, request, request.params.id, input.version);
    const isAllowed = invoice.permission && invoice.permission.user.equals(request.user._id);
    if (invoice.locked && !isAllowed) throw new AppError(409, `${invoice.number} is locked. Unlock it first, or ask for an edit permission.`);
    if (invoice.type !== input.type) throw fieldError('type', 'The invoice type cannot change after saving. Make a booking from a quotation with its own button.');
    const wasPosted = invoice.state === 'posted';
    if (wasPosted) needsReason(input.reason);
    if (wasPosted || input.post) mustHave(request, POST, 'post invoices');
    const voided = await voidedOf(session, invoice);
    if (wasPosted && !input.bookings.length && !voided.length) throw fieldError('bookings', 'A posted invoice needs at least one booking. Delete the invoice instead.');

    const old = await bookingsOf(session, invoice);
    const text = await invoiceText(session, invoice, old);
    const before = new Map(wasPosted ? old.map((one) => [String(one._id), contentOf(invoice, one)]) : []);
    const oldBlocks = new Map(old.filter((one) => one.block).map((one) => [String(one._id), one.block]));
    const oldCustomer = invoice.customer;
    const headOf = () => ['customer', 'date', 'adjustmentDate', 'customerRate', 'branchRate', 'groupRate'].map((key) => String(invoice[key] ?? '')).join();
    const oldHead = headOf();
    const used = wasPosted ? await usedBefore(session, books, oldCustomer) : null;
    const { bookings, removed, warnings } = await fillInvoice(session, request, books, invoice, input);
    for (const booking of removed) booking.removed = true;
    if (voided.length && headOf() !== oldHead) throw new AppError(422, `${nameOf(voided[0])} on this invoice was voided, so its customer, dates and rates cannot change. Take the void back first.`);
    if (wasPosted) {
      await mustNotBeRefunded(session, removed, true);
      await mustNotBeRefunded(session, bookings.filter((one) => before.has(String(one._id)) && before.get(String(one._id)) !== contentOf(invoice, one)));
    }
    const wantedDates = new Map(bookings.map((one) => [one, dateOf(invoice, one)]));
    // On a posted invoice the money comes after the correction, so that it settles the new amount of the right customer.
    let receipts = wasPosted ? [] : await takeSaleMoney(session, request, books, invoice, input.receipt);

    let saved = [];
    if (wasPosted) {
      saved = await correctInvoice(session, request, books, invoice, bookings, { before, reason: input.reason, oldBlocks, removed });
      for (const booking of [...bookings, ...removed]) await booking.save({ session });
      receipts = await takeSaleMoney(session, request, books, invoice, input.receipt);
      if (saved.length) warnings.push(...await checkCredit(session, books, invoice.customer, same(oldCustomer, invoice.customer) ? used : null));
      const moved = bookings.filter((one) => dateOf(invoice, one) !== wantedDates.get(one));
      if (moved.length) warnings.push(`The correction counts from ${dateText(dateOf(invoice, moved[0]))}, so that earlier reports stay as they were.`);
    } else {
      for (const booking of removed) await booking.save({ session });
      if (input.post) {
        saved = await postInvoice(session, request, books, invoice, bookings, input.reason);
        warnings.push(...pendingWarnings(bookings), ...await checkCredit(session, books, invoice.customer));
      } else for (const booking of bookings) await booking.save({ session });
    }
    if (invoice.locked) invoice.permission = null; // it was for one correction
    await finishChange(session, request, invoice, bookings, { action: wasPosted ? 'Corrected' : input.post ? 'Posted' : 'Modified', reason: input.reason, before: text, saved });
    return answerOf(invoice, receipts, [...warnings, ...draftReceipts(receipts), ...await closeBooks(session, books)]);
  }));
});

// Works out one booking while staff type it. It saves nothing.
invoiceRoutes.post('/price', requireRight(VIEW), async (request, response) => {
  const { _id, invoice: invoiceId, customer, amounts, refresh, block, ...input } = check(priceSchema, request.body);
  const books = await Books.findOne({ company: companyOf(request) });
  if (!await Party.exists({ $and: [{ _id: customer, company: books.company, kind: 'customer' }, ownParties(request, 'customer')] })) throw fieldError('customer', 'Choose a customer from the list.');
  if (!await Vendor.exists({ _id: input.vendor, company: books.company, service: input.service })) throw fieldError('vendor', `Choose the ${vendorName(input.service).toLowerCase()} from the list.`);
  const invoice = invoiceId && await Invoice.findById(invoiceId);
  if (invoice) mustSee(request, invoice);
  const old = invoice && _id ? await Booking.findOne({ _id, invoice: invoice._id }).lean() : null;
  let seat = null;
  if (block) {
    const likely = await likelySeat(null, books, { branch: invoice?.branch ?? request.branch._id, customer }, { _id, block });
    ({ seat } = likely);
    input.supplier = likely.block.supplier;
  }
  if (!input.supplier || !await Party.exists({ _id: input.supplier, company: books.company, kind: 'supplier' })) throw fieldError('supplier', 'Choose the supplier from the list.');
  const keeps = old && !refresh && same(invoice.customer, customer) && same(invoice.officer, input.officer) && ['supplier', 'vendor', 'ticketType'].every((key) => same(old[key], input[key])) && same(old.block, block);
  const { lines: _lines, ...priced } = await pricing(null, books, request.branch.company.currency).price({ ...input, amounts: amountsOf(amounts) }, { customer, kept: keeps ? old : null, seat });
  response.json({ ...priced, kept: Boolean(keeps) });
});

// ---------- What the pages read ----------
function mustSee(request, invoice) {
  const own = request.user.role === 'admin' || !request.user.customers.length || request.user.customers.some((one) => one.equals(invoice?.customer?._id ?? invoice?.customer));
  if (!invoice || !own || !request.assignedBranches.some((branch) => branch._id.equals(invoice.branch?._id ?? invoice.branch))) throw notFound('invoice');
  if (!invoice.company.equals(companyOf(request))) throw new AppError(409, `${invoice.number} belongs to another company. Switch to one of its branches first.`);
}
export async function loadInvoice(session, request, invoiceId, version) {
  const invoice = await loadForEdit(session, Invoice, invoiceId, version, 'invoice');
  mustSee(request, invoice);
  branchFor(request, invoice);
  if (invoice.state === 'deleted') throw new AppError(409, `${invoice.number} was deleted, so it can only be viewed.`);
  return invoice;
}

invoiceRoutes.get('/', requireRight(VIEW, ...BATCH_VIEW), async (request, response) => {
  const { state, locked, from, to, customer, number, type } = request.query;
  const search = String(request.query.search ?? '').trim();
  const pattern = new RegExp(escapeRegex(search), 'i');
  const company = companyOf(request);
  const own = ownParties(request, 'customer');
  const [parties, booked] = search ? [await Party.find({ company, kind: 'customer', name: pattern }).distinct('_id'), await Booking.find({ company, removed: false, $or: [{ number: pattern }, { pnr: pattern }] }).distinct('invoice')] : [[], []];
  const list = await listPage(Invoice, { ...request.query, search: '' }, {
    filter: {
      company, branch: { $in: request.reportingBranches.map((branch) => branch._id) },
      state: ['draft', 'posted', 'deleted'].includes(state) ? state : { $ne: 'deleted' },
      ...(INVOICE_TYPES.includes(type) && { type }), ...(locked === 'no' && { locked: false }),
      ...((from || to) && { date: { ...(from && { $gte: String(from) }), ...(to && { $lte: String(to) }) } }),
      ...(number && { number: new RegExp(escapeRegex(String(number).trim()), 'i') }),
      $and: [customer ? { customer: check(z.object({ customer: id('Customer') }), { customer }).customer } : {}, own._id ? { customer: own._id } : {}],
      ...(search && { $or: [...['number', 'printName', 'clientXo', 'remarks', 'passengers.name'].map((field) => ({ [field]: pattern })), { customer: { $in: parties } }, { _id: { $in: booked } }] }),
    },
    searchIn: [], sort: { date: -1, _id: -1 }, select: 'number type date customer branch total state locked printName __v',
  });
  await Invoice.populate(list.rows, [{ path: 'customer', select: 'name' }, { path: 'branch', select: 'name' }]);
  await addRefundStatus(list.rows);
  response.json(list);
});
// Whether the bookings of each posted invoice were refunded or voided.
async function addRefundStatus(invoices) {
  const ids = invoices.filter((one) => one.state === 'posted').map((one) => one._id);
  const [bookings, refunds] = [await Booking.find({ invoice: { $in: ids }, removed: false }).select('invoice charges officer voided').lean(), await refundsOf(null, { invoice: { $in: ids }, state: 'posted' })];
  const used = refunds.length ? await usedOn(null, bookings) : null;
  for (const invoice of invoices) {
    if (invoice.state !== 'posted' || invoice.type === 'Quotation') continue;
    const own = bookings.filter((one) => one.invoice.equals(invoice._id));
    const live = own.filter((one) => !one.voided);
    if (own.length && !live.length) invoice.refundStatus = 'Void';
    else if (!refunds.some((one) => one.invoice.equals(invoice._id))) invoice.refundStatus = 'Not refunded';
    else invoice.refundStatus = live.every((one) => isAllRefunded(one, used.get(String(one._id)))) ? 'Refunded' : 'Part refunded';
  }
}

// What the form chooses from.
invoiceRoutes.get('/options', requireRight(VIEW, ...BATCH_VIEW, 'refund-invoices:view', 'opening-refunds:view', 'refund-posting:view', 'refund-unposting:view', 'refund-delete:view', 'general-search:view', 'pnr-blocks:view', 'seat-allocations:view', 'upload-invoices:view', 'upload-mir:view'), async (request, response) => {
  const company = companyOf(request);
  const books = await Books.findOne({ company }).lean();
  const list = (model, filter = {}, select = 'name', sort = 'name') => model.find(filter).sort(sort).select(select).lean();
  const prices = pricing(null, books, request.branch.company.currency);
  // What each service has of its own: its vendors, categories, and the charges on its form.
  const own = await Promise.all(SERVICES.map(async (service) => {
    const [vendors, categories, { fields, shown }] = [await list(Vendor, { company, service }, `code name${service === 'Ticket' ? ' characterCode digitCode autoTicket nextTicket' : ''}`), await list(BookingCategory, { service }), await prices.settingsOf(service)];
    const forForm = (list) => list.filter((field) => field.active).map(({ _id, name, description, role, customer, supplier }) => ({ _id, name, description, role, customer, supplier }));
    return [service, { vendors, categories, fields: forForm(fields.filter((field) => !field.refundOnly && shown.some((one) => same(one, field._id)))), refundFields: forForm(fields.filter((field) => field.refundOnly)) }];
  }));
  const [customers, suppliers, officers, staff, visitTypes, ticketTypes, flightClasses, gds, iataNumbers, documents, countries, cityTaxes, dynamicFields, blocks, currencies, rooms, roomViews, vehicles, transportSectors, visaTypes] = await Promise.all([
    Party.find({ company, kind: 'customer', ...ownParties(request, 'customer') }).sort('name').select('code name officer dynamicFields account').populate('account', 'currency branches active').lean(),
    Party.find({ company, kind: 'supplier', ...ownParties(request, 'supplier') }).sort('name').select('code name account').populate('account', 'currency branches active').lean(),
    list(Party, { company, kind: 'officer' }, 'code name commission'), list(Party, { company, kind: 'staff' }, 'code name'),
    list(VisitType, { company }, 'name block'), list(TicketType, {}, 'name', '_id'), list(FlightClass), list(Gds), list(IataNumber), list(TourDocument), list(Country),
    list(CityTax, { company }, 'code name amount'), list(DynamicField, { company }, 'name type value services locked'),
    PnrBlock.find({ company, state: 'posted', branch: request.branch._id }).sort('title').select('title pnr startDate endDate purchaseDate supplier vendor seats').lean(), list(Currency, {}, 'code precision', 'code'),
    list(Room), list(RoomView), list(Vehicle), list(TransportSector), list(VisaType),
  ]);
  const party = ({ account, ...one }) => ({ ...one, currency: account.currency, active: account.active });
  response.json({
    customers: customers.map(party), suppliers: suppliers.map(party), officers, staff, visitTypes: visitTypes.filter((type) => mayUseVisitType(request, type._id)), ticketTypes, flightClasses, gds, iataNumbers, documents, countries, cityTaxes, dynamicFields, currencies,
    ...Object.fromEntries(own).Ticket, services: Object.fromEntries(own), rooms, roomViews, vehicles, transportSectors, visaTypes,
    blocks: blocks.map(({ seats, ...block }) => ({ ...block, free: seats.filter((seat) => seat.state === 'free').length })),
    defaults: books.defaults ?? {}, rules: books.rules ?? {},
    documentTypes: DOCUMENT_TYPES, sectors: TICKET_SECTORS, statuses: BOOKING_STATUSES, costings: COSTING_OPTIONS, paxTypes: PAX_TYPES, types: INVOICE_TYPES, modes: INVOICE_MODES,
  });
});

// ---------- Permission to correct a locked invoice once ----------
invoiceRoutes.get('/permissions', requireRight('invoice-permissions:view'), async (request, response) => {
  const own = ownParties(request, 'customer');
  const list = await listPage(Invoice, request.query, {
    filter: { company: companyOf(request), branch: { $in: request.reportingBranches.map((branch) => branch._id) }, permission: { $ne: null }, ...(own._id && { customer: own._id }) },
    searchIn: ['number', 'printName'], sort: { 'permission.at': -1 }, select: 'number printName date type total branch permission __v',
  });
  await Invoice.populate(list.rows, [{ path: 'branch', select: 'name' }, { path: 'permission.user', select: 'displayName username' }]);
  response.json(list);
});
invoiceRoutes.get('/permissions/options', requireRight('invoice-permissions:view'), async (request, response) => {
  const invoices = await Invoice.find({ company: companyOf(request), branch: { $in: request.branches.map((branch) => branch._id) }, locked: true, permission: null, ...(ownParties(request, 'customer')._id && { customer: ownParties(request, 'customer')._id }) }).sort('-date').limit(500).select('number printName date __v').lean();
  response.json({ invoices, users: await User.find({ active: true }).sort('displayName').select('displayName username').lean() });
});
async function changePermission(request, response, work, action) {
  const { version, reason, user } = check(z.object({ version: z.number(), reason: optionalText('Remarks'), user: optionalId }), request.body);
  needsReason(reason);
  await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const invoice = await loadInvoice(session, request, request.params.id, version);
    const bookings = await bookingsOf(session, invoice);
    const before = await invoiceText(session, invoice, bookings);
    await work(session, invoice, { user, reason });
    await finishChange(session, request, invoice, bookings, { action, reason, before });
    await closeBooks(session, books);
  });
  response.status(204).end();
}
invoiceRoutes.post('/:id/permission', requireRight('invoice-permissions:create'), (request, response) => changePermission(request, response, async (session, invoice, { user, reason }) => {
  if (!invoice.locked) throw new AppError(409, `${invoice.number} is not locked, so it can be corrected without a permission.`);
  if (!user || !await User.exists({ _id: user, active: true }).session(session)) throw fieldError('user', 'Choose a user from the list.');
  invoice.permission = { user, reason, by: request.user.displayName, at: new Date() };
}, 'Edit permission given'));
invoiceRoutes.delete('/:id/permission', requireRight('invoice-permissions:delete'), (request, response) => changePermission(request, response, async (session, invoice) => { invoice.permission = null; }, 'Edit permission taken back'));

// The details of a booking that are chosen from a list, such as its room.
const DETAIL_RECORDS = [...new Set(SERVICES.flatMap((service) => Object.entries(detailsOf(service)).filter(([, [, kind]]) => isRecord(kind)).map(([key]) => key)))].join(' ');

invoiceRoutes.get('/:id', requireRight(VIEW, ...BATCH_VIEW), async (request, response) => {
  mustSee(request, await Invoice.findById(request.params.id).lean());
  const invoice = await Invoice.findById(request.params.id).populate('customer', 'code name account address1 address2 phone1 fax ntn salesTaxNumber contacts dynamicFields').populate('visitType officer staff iataNumber', 'name').populate('branch', 'name code').populate('documents.document', 'name').populate('quotation', 'number').populate('passengers.nationality', 'name').lean();
  const books = await Books.findOne({ company: invoice.company });
  const prices = pricing(null, books, request.branch.company.currency);
  const [all, receipts, history, items, made, refunds] = await Promise.all([
    Booking.find({ invoice: invoice._id, removed: false }).sort('position').populate('supplier vendor ticketType category gds block', 'name title pnr characterCode code account').populate('routes.flightClass conjunctions.routes.flightClass', 'name').populate(DETAIL_RECORDS, 'name').populate('dynamicFields.field', 'name').lean(),
    Receipt.find({ invoice: invoice._id }).select('number state amount currency foreignAmount mode date chequeNumber').lean(),
    AuditLog.find({ document: invoice._id }).sort('at _id').lean(),
    openItems({ accounts: [invoice.customer.account], settled: true }),
    Invoice.find({ quotation: invoice._id, state: { $ne: 'deleted' } }).select('number').lean(),
    refundsOf(null, { invoice: invoice._id }),
  ]);
  const [bookings, voided] = [all.filter((one) => !one.voided), all.filter((one) => one.voided)];
  const used = await usedOn(null, bookings);
  const item = items.find((one) => one.document.equals(invoice._id));
  const { currency } = await Account.findById(invoice.customer.account).lean();
  const plain = (booking) => ({ ...booking, supplier: booking.supplier._id, vendor: booking.vendor._id, ticketType: booking.ticketType?._id, block: booking.block?._id ?? null });
  const rows = [];
  for (const booking of bookings) {
    const isRefunded = refunds.some((one) => one.state === 'posted' && one.rows.some((row) => !row.removed && row.booking.equals(booking._id)));
    const refundStatus = !isRefunded ? '' : isAllRefunded(booking, used.get(String(booking._id))) ? 'Refunded' : 'Part refunded';
    rows.push({ ...booking, refundStatus, input: inputOf(plain(booking)), outdated: invoice.state === 'draft' && await prices.isOutdated({ ...plain(booking), officer: { ...booking.officer } }, invoice.customer._id) });
  }
  response.json({ ...invoice, currency, bookings: rows, voided, refunds: refunds.map(({ _id, number, state, date, total }) => ({ _id, number, state, date, total })), receipts, history, made, due: invoice.state === 'posted' ? item?.open ?? 0 : null, original: item?.original ?? null, footer: books.footers?.showInvoice ? books.footers.invoice : '' });
});

// ---------- What can be done without opening the form. The batch pages use these too ----------
// An invoice with a refund or a void stays posted, because those count on it.
async function mustBeFree(session, invoice, bookings, withDrafts = false) {
  await mustNotBeRefunded(session, bookings, withDrafts);
  const [voided] = await voidedOf(session, invoice);
  if (voided) throw new AppError(409, `${nameOf(voided)} on ${invoice.number} was voided. Take the void back first.`);
}
const ACTIONS = {
  post: {
    action: 'Posted', rights: () => [[POST, 'post invoices']], from: 'draft', batch: true,
    async work(session, request, books, invoice, bookings, reason) {
      await checkDuplicates(session, books, invoice, bookings);
      const prices = pricing(session, books, request.branch.company.currency);
      const warnings = [];
      for (const booking of bookings) if (await prices.isOutdated(booking.toObject(), invoice.customer)) warnings.push(`${nameOf(booking)} was posted with the charge settings it was saved with. They have changed since.`);
      const saved = await postInvoice(session, request, books, invoice, bookings, reason);
      return { saved, warnings: [...warnings, ...pendingWarnings(bookings), ...await checkCredit(session, books, invoice.customer)] };
    },
  },
  unpost: {
    action: 'Unposted', rights: () => [[UNPOST, 'unpost invoices']], from: 'posted', reason: true, batch: true,
    async work(session, request, books, invoice, bookings, reason) {
      await mustBeFree(session, invoice, bookings);
      return { saved: await unpostInvoice(session, request, books, invoice, bookings, reason) };
    },
  },
  delete: {
    action: 'Deleted', reason: true, batch: true,
    rights: (invoice, isBatch) => [
      isBatch ? ['invoice-delete:delete', 'delete invoices in batches'] : ['sale-invoices:delete', 'delete invoices'],
      ...(invoice.state === 'posted' ? [[UNPOST, 'unpost invoices, which deleting a posted one needs']] : []),
    ],
    // A deleted invoice keeps its number, its entries and its history. Money that was taken for it stays on account.
    async work(session, request, books, invoice, bookings, reason) {
      await mustBeFree(session, invoice, bookings, true);
      const saved = invoice.state === 'posted' ? await unpostInvoice(session, request, books, invoice, bookings, reason) : [];
      invoice.state = 'deleted';
      const receipts = await Receipt.find({ invoice: invoice._id, state: { $in: ['draft', 'posted'] } }).session(session);
      return { saved, warnings: receipts.map((one) => `${one.number} was taken for this invoice and stays${one.state === 'posted' ? ' on the account of the customer' : ' as a draft'}.`) };
    },
  },
  lock: { action: 'Locked', rights: () => [['sale-invoices:lock', 'lock invoices']], from: 'posted', work(session, request, books, invoice) { invoice.locked = true; } },
  unlock: { action: 'Unlocked', rights: () => [['sale-invoices:unlock', 'unlock invoices']], reason: true, work(session, request, books, invoice) { invoice.set({ locked: false, permission: null }); } },
};

async function runAction(request, name, { id: invoiceId, version }, reason, isBatch) {
  const { action, rights, from, reason: reasonNeeded, work } = ACTIONS[name];
  if (reasonNeeded) needsReason(reason);
  return inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const invoice = await loadInvoice(session, request, invoiceId, version);
    for (const [right, what] of rights(invoice, isBatch)) mustHave(request, right, what);
    if (invoice.locked && name !== 'unlock') throw new AppError(409, `${invoice.number} is locked. Unlock it first.`);
    if (from && invoice.state !== from) throw new AppError(409, from === 'draft' ? `${invoice.number} is already posted.` : `${invoice.number} is not posted.`);
    const bookings = await bookingsOf(session, invoice);
    const before = await invoiceText(session, invoice, bookings);
    const { saved = [], warnings = [] } = await work(session, request, books, invoice, bookings, reason) ?? {};
    await finishChange(session, request, invoice, bookings, { action, reason, before, saved });
    const dates = new Map(bookings.map((one) => [String(one._id), dateOf(invoice, one)]));
    const late = saved.find((entry) => entry.reverses && entry.date !== dates.get(entry.part));
    return { number: invoice.number, warnings: [...(late ? [`${invoice.number} is cancelled from ${dateText(late.date)}, so that earlier reports stay as they were.`] : []), ...warnings, ...await closeBooks(session, books)] };
  });
}

const item = { id: id('Invoice'), version: z.number() };
// Each invoice is handled alone, so one that fails does not stop the others.
invoiceRoutes.post('/batch/:action', async (request, response) => {
  const { action, items, reason } = check(z.object({
    action: z.enum(Object.keys(ACTIONS).filter((name) => ACTIONS[name].batch)),
    items: z.array(z.object({ ...item, number: optionalText('Invoice no.') })).min(1, 'Tick at least one invoice.').max(100, 'Choose at most 100 invoices at a time.'),
    reason: optionalText('Reason'),
  }), { ...request.body, action: request.params.action });
  if (ACTIONS[action].reason) needsReason(reason);
  const results = [];
  for (const one of items) {
    try {
      const { warnings } = await runAction(request, action, one, reason, true);
      results.push({ number: one.number, done: true, message: warnings.join(' ') });
    } catch (error) {
      if (!(error instanceof AppError)) console.error(`Batch ${action} of invoice ${one.id}`, error);
      results.push({ number: one.number, done: false, message: error instanceof AppError ? error.message : 'Something went wrong on our side. Try this one again.' });
    }
  }
  response.json(results);
});

// Makes a booking from a quotation: a new draft with the prices of the quotation, and the settings of today.
invoiceRoutes.post('/:id/convert', requireRight('sale-invoices:create'), async (request, response) => {
  const { version } = check(z.object({ version: z.number() }), request.body);
  response.status(201).json(await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const quotation = await loadInvoice(session, request, request.params.id, version);
    if (quotation.type !== 'Quotation') throw new AppError(409, `${quotation.number} is a booking already.`);
    const made = await Invoice.findOne({ quotation: quotation._id, state: { $ne: 'deleted' } }).session(session);
    if (made) throw new AppError(409, `${made.number} was already made from this quotation.`);
    const missing = (await bookingsOf(session, quotation)).filter((one) => one.service === 'Ticket' && !one.number);
    if (missing.length) throw new AppError(422, `Enter the ticket number of ${missing.map(nameOf).join(', ')} on the quotation first.`);
    const input = check(schema, formOf(quotation.toObject(), (await bookingsOf(session, quotation)).map((one) => one.toObject())));
    const { invoice, warnings } = await createInvoice(session, request, books, { ...input, type: 'Booking', post: false }, { quotation: quotation._id });
    return answerOf(invoice, [], [...warnings, ...await closeBooks(session, books)]);
  }));
});
// A saved invoice as its form would send it, for a copy.
function formOf(invoice, bookings) {
  const plain = JSON.parse(JSON.stringify({ ...invoice, bookings: bookings.map((booking) => ({ ...booking, ...inputOf(booking), _id: '' })) }));
  return {
    ...plain, version: undefined, receipt: null,
    bookings: plain.bookings.map((booking) => ({ ...booking, amounts: Object.entries(booking.amounts).map(([field, typed]) => ({ field, ...typed })), dynamicFields: booking.dynamicFields })),
  };
}

// ---------- Voiding a ticket ----------
const voidSchema = z.object({
  version: z.number(), booking: id('Ticket'), date: day('Date of the void'), customer: amount('Charge for the customer').default(0), supplier: amount('Charge of the supplier').default(0), own: z.boolean().default(false), reason: optionalText('Reason'),
});
async function changeVoid(request, response, action, work) {
  const { version, booking: bookingId, ...input } = check(action === 'Voided' ? voidSchema : voidSchema.pick({ version: true, booking: true, reason: true }), request.body);
  needsReason(input.reason);
  response.json(await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const invoice = await loadInvoice(session, request, request.params.id, version);
    if (invoice.state !== 'posted') throw new AppError(409, `${invoice.number} is not posted, so take the ticket off the invoice instead.`);
    if (invoice.locked) throw new AppError(409, `${invoice.number} is locked. Unlock it first.`);
    const before = await invoiceText(session, invoice, await bookingsOf(session, invoice));
    const used = await usedBefore(session, books, invoice.customer);
    const saved = await work(session, books, invoice, bookingId, input);
    // Taking a void back brings the debt back.
    const warnings = await checkCredit(session, books, invoice.customer, used);
    await finishChange(session, request, invoice, await bookingsOf(session, invoice), { action, reason: input.reason, before, saved });
    return { number: invoice.number, warnings: [...warnings, ...await closeBooks(session, books)] };
  }));
}
invoiceRoutes.post('/:id/void', requireRight('ticket-voids:create'), (request, response) => changeVoid(request, response, 'Voided', async (session, books, invoice, bookingId, input) => {
  const booking = await findTicket(session, invoice, bookingId);
  if (!booking) throw new AppError(409, 'This ticket is voided already, or was taken off the invoice. Reload the page.');
  return voidTicket(session, request, books, invoice, booking, input);
}));
invoiceRoutes.post('/:id/undo-void', requireRight('ticket-voids:delete'), (request, response) => changeVoid(request, response, 'Void undone', async (session, books, invoice, bookingId, { reason }) => {
  const booking = await findVoided(session, invoice, bookingId);
  if (!booking) throw new AppError(409, 'This ticket is not voided any more. Reload the page.');
  return undoVoid(session, request, books, invoice, booking, reason);
}));

invoiceRoutes.post('/:id/:action', async (request, response) => {
  const { action, reason, ...one } = check(z.object({ ...item, action: z.enum(Object.keys(ACTIONS)), reason: optionalText('Reason') }), { ...request.body, ...request.params });
  response.json(await runAction(request, action, one, reason, false));
});
export { schema as invoiceSchema };
