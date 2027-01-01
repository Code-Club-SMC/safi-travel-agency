// The invoices for the bulk print and the customized invoice. Both are papers for customers, so nothing about suppliers or our income is sent.
import { z } from 'zod';
import { companyOf } from '../ledger/books.js';
import { totalRow } from '../ledger/sales.js';
import { escapeRegex } from '../lib/list.js';
import { check, id, optionalDay, optionalId, optionalText } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { Booking } from '../models/Booking.js';
import { Books } from '../models/Books.js';
import { Invoice } from '../models/Invoice.js';
import { detailsOf, isRecord } from '../models/serviceDetails.js';
import { SERVICES } from '../models/sharedLists.js';
import { Refund, rowsOf } from '../models/Refund.js';
import { report } from './financeReports.js';
import { paging, reportRoutes } from './reports.js';

const MOST = 100;
const details = SERVICES.flatMap((service) => Object.entries(detailsOf(service)));
const DETAILS = [...new Set(details.map(([key]) => key))];
const RECORDS = [...new Set(details.filter(([, [, kind]]) => isRecord(kind)).map(([key]) => key))].join(' ');
const mine = (request) => {
  const own = ownParties(request, 'customer')._id;
  return { company: companyOf(request), branch: { $in: request.reportingBranches.map((branch) => branch._id) }, state: 'posted', ...(own && { $and: [{ customer: own }] }) };
};
const between = (from, to) => ((from || to) ? { date: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {});
const inOrder = [(input) => !input.from || !input.to || input.from <= input.to, { path: ['to'], message: 'The To date must be the same as or after the From date.' }];

// shortcut: reads the posted invoices of the period and pages them here, page them in the database when there are more than about 20,000 without a period
report('bulk-invoices', z.object({ ...paging, from: optionalDay, to: optionalDay, customer: optionalId, branch: optionalId, sort: z.enum(['Ascending', 'Descending']).default('Descending'), search: optionalText('Search') }).refine(...inOrder), async (books, input, request) => {
  const filter = mine(request);
  const sign = input.sort === 'Ascending' ? 1 : -1;
  const invoices = await Invoice.find({ ...filter, ...between(input.from, input.to), ...(input.customer && { customer: input.customer }), $and: [...filter.$and ?? [], input.branch ? { branch: input.branch } : {}] })
    .sort({ date: sign, _id: sign }).select('number date customer branch total').populate('customer', 'name').populate('branch', 'name').lean();
  const wanted = new RegExp(escapeRegex(input.search), 'i');
  const rows = invoices.map(({ _id, number, date, customer, branch, total }) => ({ _id, number, date, customer: customer.name, branch: branch.name, money: { total } })).filter((row) => [row.number, row.customer, row.branch].some((value) => wanted.test(value)));
  return { rows, footer: [totalRow('Total', rows)] };
});

// The posted invoices of a customer, for the list on the customized invoice.
reportRoutes.get('/customized-invoice', requireRight('customized-invoice:view'), async (request, response) => {
  const { customer, from, to } = check(z.object({ customer: id('Customer'), from: optionalDay, to: optionalDay }).refine(...inOrder), request.query);
  response.json(await Invoice.find({ ...mine(request), customer, ...between(from, to) }).sort({ date: -1, _id: -1 }).limit(500).select('number date printName').lean());
});

// A paper needs to know which charges are taxes, and that depends on the supplier's side. Its amounts are left out, and KB gets no name.
const chargeForPaper = ({ side, field, tax, name, role, effect, amount, isParty }) => (side === 'supplier' ? { side, field, effect } : { side, field, tax, name: name.toUpperCase() === 'KB' ? 'Other' : name, role, effect, amount, isParty });
// A voided ticket stays on the paper with only its charge.
const paperOf = ({ voided, ...booking }) => ({ ...booking, isVoid: Boolean(voided), charges: (voided ?? booking).charges.map(chargeForPaper), totals: { customer: (voided ?? booking).totals.customer } });
const PEOPLE = 'code name account address1 address2 phone1 fax ntn salesTaxNumber contacts';
// The posted invoices as papers, in the order of `ids`. With `quotations`, those too: they are never posted.
export async function invoicePapers(request, ids, { quotations = false, branches = request.reportingBranches } = {}) {
  const { state, ...own } = { ...mine(request), branch: { $in: branches.map((branch) => branch._id) } };
  const invoices = await Invoice.find({ ...own, $or: [{ state }, ...(quotations ? [{ state: 'draft', type: 'Quotation' }] : [])], _id: { $in: ids } }).select('-total -payable -permission -customerRate')
    .populate('customer', PEOPLE).populate('officer staff iataNumber', 'name').populate('branch', 'name code').populate('quotation', 'number').lean();
  const [bookings, accounts, books] = await Promise.all([
    Booking.find({ invoice: { $in: invoices.map((one) => one._id) }, removed: false }).sort('position').select(`invoice service pax paxes vendor pnr xo number routes conjunctions charges totals.customer voided ${DETAILS.join(' ')}`).populate('vendor', 'name characterCode').populate(RECORDS, 'name').populate('routes.flightClass', 'name').lean(),
    Account.find({ _id: { $in: invoices.map((one) => one.customer.account) } }).select('currency').lean(), Books.findOne({ company: companyOf(request) }).lean(),
  ]);
  const footer = books.footers?.showInvoice ? books.footers.invoice : '';
  const made = invoices.map((invoice) => ({
    ...invoice, footer, currency: accounts.find((one) => one._id.equals(invoice.customer.account)).currency,
    bookings: bookings.filter((one) => one.invoice.equals(invoice._id)).map(paperOf),
  }));
  return ids.map((one) => made.find((invoice) => String(invoice._id) === String(one))).filter(Boolean);
}
async function documents(request, response) {
  const { ids } = check(z.object({ ids: z.array(id('Invoice')).min(1, 'Tick at least one invoice.').max(MOST, `Print at most ${MOST} invoices at a time.`) }), request.body);
  response.json(await invoicePapers(request, ids));
}
reportRoutes.post('/bulk-invoices/documents', requireRight('bulk-invoices:view'), documents);
reportRoutes.post('/customized-invoice/documents', requireRight('customized-invoice:view'), documents);

// ---------- Refunds ----------
const refundFilter = (request) => { const { company, branch, state, $and = [] } = mine(request); return { company, branch, state, $and }; };
report('bulk-refunds', z.object({ ...paging, from: optionalDay, to: optionalDay, customer: optionalId, branch: optionalId, sort: z.enum(['Ascending', 'Descending']).default('Descending'), search: optionalText('Search') }).refine(...inOrder), async (books, input, request) => {
  const filter = refundFilter(request);
  const sign = input.sort === 'Ascending' ? 1 : -1;
  const refunds = await Refund.find({ ...filter, ...between(input.from, input.to), $and: [...filter.$and, input.customer ? { customer: input.customer } : {}, input.branch ? { branch: input.branch } : {}] })
    .sort({ date: sign, _id: sign }).select('number date customer branch total invoice oldInvoice opening').populate('customer branch', 'name').populate('invoice', 'number').lean();
  const wanted = new RegExp(escapeRegex(input.search), 'i');
  const rows = refunds.map(({ _id, number, date, customer, branch, total, invoice, oldInvoice, opening }) => ({ _id, number, date, opening, against: invoice?.number ?? oldInvoice, customer: customer.name, branch: branch.name, money: { total } }))
    .filter((row) => [row.number, row.against, row.customer, row.branch].some((value) => wanted.test(value)));
  return { rows, footer: [totalRow('Total', rows)] };
});

// A refund as a paper for the customer, in the shape of an invoice. What was kept is a charge that takes away.
export async function refundPapers(refunds) {
  const list = await Refund.populate(refunds, [
    { path: 'customer', select: PEOPLE }, { path: 'branch', select: 'name code' }, { path: 'rows.vendor', select: 'name characterCode' }, { path: 'rows.ticket.routes.flightClass', select: 'name' },
    { path: 'invoice', select: 'number date printName clientXo mode officer staff iataNumber', populate: { path: 'officer staff iataNumber', select: 'name' } },
    { path: 'rows.booking', options: { lean: true }, select: `pnr xo routes conjunctions ${DETAILS.join(' ')}`, populate: [{ path: RECORDS, select: 'name' }, { path: 'routes.flightClass', select: 'name' }] },
  ]);
  const accounts = await Account.find({ _id: { $in: list.map((one) => one.customer.account) } }).select('currency').lean();
  return list.map(({ _id, number, type, date, adjustmentDate, customer, branch, invoice, oldInvoice, opening, remarks, preparedBy, rows, state }) => {
    const live = rowsOf({ rows });
    const { printName = customer.name, clientXo = '', mode = '', officer = null, staff = null, iataNumber = null } = invoice ?? {};
    const passengers = [...new Map(live.flatMap((row) => row.people).map((one) => [String(one._id), one])).values()];
    return {
      _id, number, refundType: type, date, adjustmentDate, customer, branch, opening, remarks, preparedBy, state, printName, clientXo, mode, officer, staff, iataNumber, passengers, isRefund: true, against: { number: invoice?.number ?? oldInvoice, date: invoice?.date ?? '' },
      currency: accounts.find((one) => one._id.equals(customer.account)).currency,
      bookings: live.map((row, index) => ({
        ...(row.booking ?? row.ticket), _id: row._id, position: index + 1, service: row.service, vendor: row.vendor, number: row.number, pax: row.people.length === 1 ? row.people[0]._id : null, paxes: row.people.length === 1 ? [] : row.people.map((one) => one._id), charges: row.charges.map(chargeForPaper), totals: { customer: row.totals.customer },
      })),
    };
  });
}
reportRoutes.post('/bulk-refunds/documents', requireRight('bulk-refunds:view'), async (request, response) => {
  const { ids } = check(z.object({ ids: z.array(id('Refund')).min(1, 'Tick at least one refund.').max(MOST, `Print at most ${MOST} refunds at a time.`) }), request.body);
  const made = await refundPapers(await Refund.find({ ...refundFilter(request), _id: { $in: ids } }).lean());
  response.json(ids.map((one) => made.find((refund) => String(refund._id) === one)).filter(Boolean));
});
