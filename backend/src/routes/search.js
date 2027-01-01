// General search: finds an invoice, receipt or voucher by anything that is written on it. It shows only what the user may open.
import { Router } from 'express';
import { z } from 'zod';
import { companyOf } from '../ledger/books.js';
import { PURPOSES } from '../ledger/purposes.js';
import { escapeRegex } from '../lib/list.js';
import { check, optionalDay, optionalId, optionalText } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { Booking } from '../models/Booking.js';
import { Invoice } from '../models/Invoice.js';
import { VoucherType } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { Receipt } from '../models/Receipt.js';
import { Refund, rowsOf } from '../models/Refund.js';
import { Voucher } from '../models/Voucher.js';
import { hiddenParties } from './receipts.js';

export const searchRoutes = Router();
const MAX = 200; // for each kind of document
const amount = z.coerce.number().int().min(0).optional();
const words = (label) => optionalText(label, 100);
const schema = z.object({
  from: optionalDay, to: optionalDay, pax: words('Pax name'), passport: words('Passport number'), printName: words('Print name'), customer: optionalId, supplier: optionalId, pnr: words('PNR'), number: words('Transaction no.'), ticket: words('Ticket number'),
  vendor: optionalId, sector: words('Sector'), account: optionalId, remarks: words('Remarks'), type: optionalId, posting: z.enum(['', 'posted', 'draft']).default(''), reference: words('Reference number'), cheque: words('Cheque number'),
  amountFrom: amount, amountTo: amount, invoices: z.stringbool().default(true), refunds: z.stringbool().default(true),
});
const like = (value) => new RegExp(escapeRegex(value), 'i');
const has = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== '' && value !== null));
const every = (...parts) => ({ $and: parts.filter((part) => Object.keys(part).length) });

async function findInvoices(request, input, common) {
  if (input.cheque || input.type || !input.invoices) return [];
  const account = input.account && await Party.findOne({ account: input.account }).lean();
  const [from, to] = input.sector.toUpperCase().split(/[-/ ]+/);
  const ofBooking = every(has({
    supplier: input.supplier, vendor: input.vendor, pnr: input.pnr && like(input.pnr), numbers: input.ticket && like(input.ticket.replace(/[^0-9a-z]/gi, '')),
  }), from ? { routes: { $elemMatch: { from, ...(to && { to }) } } } : {}, input.account ? { $or: [{ 'charges.debit': input.account }, { 'charges.credit': input.account }, { 'officer.account': input.account }, ...(account ? [{ supplier: account._id }, { invoice: { $in: await Invoice.find({ customer: account._id }).distinct('_id') } }] : [])] } : {});
  const own = ownParties(request, 'customer');
  const invoices = await Invoice.find(every(
    common, own._id ? { customer: own._id } : {},
    has({ customer: input.customer, printName: input.printName && like(input.printName), 'passengers.name': input.pax && like(input.pax), 'passengers.passport': input.passport && like(input.passport), clientXo: input.reference && like(input.reference), remarks: input.remarks && like(input.remarks) }),
    ofBooking.$and.length ? { _id: { $in: await Booking.find(every({ company: companyOf(request), removed: false }, ofBooking)).distinct('invoice') } } : {},
    input.amountFrom === undefined && input.amountTo === undefined ? {} : { total: has({ $gte: input.amountFrom, $lte: input.amountTo }) },
  )).sort('-date -_id').limit(MAX).populate('customer branch', 'name').lean();
  const bookings = await Booking.find({ invoice: { $in: invoices.map((one) => one._id) }, removed: false }).select('invoice supplier').populate('supplier', 'name').lean();
  return invoices.map((one) => ({
    _id: one._id, kind: 'invoice', number: one.number, branch: one.branch.name, type: one.type === 'Quotation' ? 'Quotation' : 'Sale invoice', date: one.date, state: one.state, customer: one.customer.name, amount: one.total,
    supplier: [...new Set(bookings.filter((booking) => booking.invoice.equals(one._id)).map((booking) => booking.supplier.name))].join(', '),
  }));
}

// The details of a ticket are on its sale, and on the refund itself for one from before go-live.
async function findRefunds(request, input, common) {
  const kinds = [['refund-invoices', false], ['opening-refunds', true]].filter(([right]) => request.rights.includes(`${right}:view`)).map(([, opening]) => opening);
  if (input.cheque || input.type || !input.refunds || !kinds.length) return [];
  const account = input.account && await Party.findOne({ account: input.account }).lean();
  const [from, to] = input.sector.toUpperCase().split(/[-/ ]+/);
  const route = from && { $elemMatch: { from, ...(to && { to }) } };
  const ofTicket = has({ pnr: input.pnr && like(input.pnr), routes: route });
  const onTicket = Object.fromEntries(Object.entries(ofTicket).map(([key, value]) => [`rows.ticket.${key}`, value]));
  const own = ownParties(request, 'customer');
  const refunds = await Refund.find(every(
    common, { opening: { $in: kinds } }, own._id ? { customer: own._id } : {},
    has({ customer: input.customer, 'rows.supplier': input.supplier, 'rows.vendor': input.vendor, 'rows.people.name': input.pax && like(input.pax), 'rows.people.passport': input.passport && like(input.passport), oldInvoice: input.reference && like(input.reference), remarks: input.remarks && like(input.remarks) }),
    input.ticket ? { 'rows.number': like(input.ticket) } : {},
    input.printName ? { invoice: { $in: await Invoice.find({ company: companyOf(request), printName: like(input.printName) }).distinct('_id') } } : {},
    Object.keys(ofTicket).length ? { $or: [onTicket, { 'rows.booking': { $in: await Booking.find({ company: companyOf(request), ...ofTicket }).distinct('_id') } }] } : {},
    input.account ? { $or: [{ 'rows.charges.debit': input.account }, { 'rows.charges.credit': input.account }, { 'rows.officer.account': input.account }, ...(account ? [{ customer: account._id }, { 'rows.supplier': account._id }] : [])] } : {},
    input.amountFrom === undefined && input.amountTo === undefined ? {} : { total: has({ $gte: input.amountFrom, $lte: input.amountTo }) },
  )).sort('-date -_id').limit(MAX).populate('customer branch rows.supplier', 'name').lean();
  return refunds.map((one) => ({
    _id: one._id, kind: 'refund', number: one.number, branch: one.branch.name, type: one.opening ? 'Opening refund' : 'Refund invoice', date: one.date, state: one.state, customer: one.customer.name, amount: one.total, supplier: [...new Set(rowsOf(one).map((row) => row.supplier.name))].join(', '),
  }));
}

async function findReceipts(request, input, common) {
  if (input.pax || input.passport || input.pnr || input.ticket || input.vendor || input.sector) return [];
  const purposes = Object.keys(PURPOSES).filter((key) => request.rights.includes(`${PURPOSES[key].page}:view`));
  const receipts = await Receipt.find(every(
    common, { purpose: { $in: purposes }, party: { $nin: await hiddenParties(request) } },
    input.customer ? { party: input.customer } : {}, input.supplier ? { party: input.supplier } : {}, input.account ? { $or: [{ account: input.account }, { target: input.account }] } : {},
    has({ type: input.type, printName: input.printName && like(input.printName), reference: input.reference && like(input.reference), chequeNumber: input.cheque && like(input.cheque), remarks: input.remarks && like(input.remarks) }),
    input.amountFrom === undefined && input.amountTo === undefined ? {} : { amount: has({ $gte: input.amountFrom, $lte: input.amountTo }) },
  )).sort('-date -_id').limit(MAX).populate('party', 'name kind').populate('branch', 'name').populate('type', 'title').lean();
  return receipts.map((one) => ({
    _id: one._id, kind: 'receipt', page: PURPOSES[one.purpose].page, number: one.number, branch: one.branch.name, type: one.type.title, date: one.date, state: one.state, amount: one.amount,
    customer: one.party?.kind === 'customer' ? one.party.name : '', supplier: one.party?.kind === 'supplier' ? one.party.name : '',
  }));
}

async function findVouchers(request, input, common) {
  if (input.pax || input.passport || input.pnr || input.vendor || input.sector || input.printName || !request.rights.includes('journal-vouchers:view')) return [];
  const accountOf = async (party) => (party ? { 'lines.account': (await Party.findById(party).lean())?.account ?? null } : {});
  const vouchers = await Voucher.find(every(
    common, await accountOf(input.customer), await accountOf(input.supplier), input.account ? { 'lines.account': input.account } : {},
    has({ type: input.type, ticketNumber: input.ticket && like(input.ticket), reference: input.reference && like(input.reference), chequeNumber: input.cheque && like(input.cheque), remarks: input.remarks && like(input.remarks) }),
    input.amountFrom === undefined && input.amountTo === undefined ? {} : { total: has({ $gte: input.amountFrom, $lte: input.amountTo }) },
  )).sort('-date -_id').limit(MAX).populate('branch', 'name').populate('type', 'title').lean();
  const accounts = [...new Set(vouchers.flatMap((one) => one.lines.map((line) => String(line.account))))];
  const parties = await Party.find({ account: { $in: accounts } }).select('name kind account').lean();
  const namesOf = (one, kind) => [...new Set(parties.filter((party) => party.kind === kind && one.lines.some((line) => line.account.equals(party.account))).map((party) => party.name))].join(', ');
  return vouchers.map((one) => ({ _id: one._id, kind: 'voucher', number: one.number, branch: one.branch.name, type: one.type.title, date: one.date, state: one.state, customer: namesOf(one, 'customer'), supplier: namesOf(one, 'supplier'), amount: one.total }));
}

searchRoutes.get('/options', requireRight('general-search:view'), async (request, response) => {
  response.json({ types: await VoucherType.find({ company: companyOf(request) }).sort('title').select('title').lean() });
});
searchRoutes.get('/', requireRight('general-search:view'), async (request, response) => {
  const input = check(schema, request.query);
  const common = {
    company: companyOf(request), branch: { $in: request.reportingBranches.map((branch) => branch._id) }, state: input.posting || { $ne: 'deleted' },
    ...((input.from || input.to) && { date: has({ $gte: input.from, $lte: input.to }) }), ...(input.number && { number: like(input.number) }),
  };
  // Everything that was typed must be on the document, so an empty search would list all of them.
  const { invoices: _invoices, refunds: _refunds, posting: _posting, ...typed } = input;
  if (!Object.values(typed).some((value) => value !== '' && value !== null && value !== undefined)) return response.json({ rows: [], message: 'Fill in at least one field to search.' });
  const found = await Promise.all([
    request.rights.includes('sale-invoices:view') ? findInvoices(request, input, common) : [], findRefunds(request, input, common), findReceipts(request, input, common), findVouchers(request, input, common),
  ]);
  const cut = found.some((list) => list.length === MAX);
  return response.json({ rows: found.flat().sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)), message: cut ? `Only the latest ${MAX} of each kind are shown. Narrow the search to see older ones.` : '' });
});
