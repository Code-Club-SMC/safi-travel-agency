// The reports about refunds and voids.
import { peopleIn, sourceOf, summed } from '../ledger/sales.js';
import { showIn } from '../lib/money.js';
import { optionalId, optionalText } from '../lib/validate.js';
import { ownParties } from '../middleware/access.js';
import { Booking } from '../models/Booking.js';
import { REFUND_TYPES } from '../models/bookingChoices.js';
import { currency, oneOf, report, withDates } from './financeReports.js';
import { byService, documentType, footerOf, hasMoney, invoicesOf, invoiceText, needsInvoiceType, sold, withUnsold } from './salesReports.js';

// One row for each invoice or refund, with the people on it.
const same = (one, other) => String(one) === String(other);
const PAX = { Adult: 'adults', Child: 'children', Infant: 'infants' };
report('daily-sales-refunds', withDates({ invoiceType: needsInvoiceType, invoiceNumber: optionalText('Invoice number', 50), customer: optionalId, visitType: optionalId }), async (books, input, request) => {
  const found = (await sold(books, input, request, { extra(posting) { const { invoice, booking } = sourceOf(posting); return { people: peopleIn({ ...posting, invoice, booking }).map(({ _id, type }) => ({ _id: String(_id), type })) }; } }))
    .map((row) => ({ ...row, money: byService(row) }));
  const rows = invoicesOf(found, (row, list) => {
    // A person on two bookings of an invoice counts once, and not at all when the booking was cancelled.
    const times = new Map();
    for (const { people, count } of list) for (const one of people) times.set(`${one._id} ${one.type}`, (times.get(`${one._id} ${one.type}`) ?? 0) + count);
    const counts = Object.fromEntries(Object.entries(PAX).map(([type, key]) => [key, [...times].filter(([person]) => person.endsWith(` ${type}`)).reduce((sum, [, count]) => sum + Math.sign(count), 0)]));
    return { ...invoiceText(row), ...counts };
  }).filter(({ money }) => hasMoney(money));
  const footer = (await withUnsold(footerOf(rows, 'Grand total'), books, input, request)).map((row, index) => (index ? row : { ...row, ...Object.fromEntries(Object.values(PAX).map((key) => [key, rows.reduce((sum, one) => sum + one[key], 0)])) }));
  return { rows, footer };
});

// Every refund, with the tickets counted by their type.
report('refund-status', withDates({ customer: optionalId, supplier: optionalId, documentType, stockType: optionalId, airline: optionalId, refundType: oneOf('', ...REFUND_TYPES) }), async (books, input, request) => {
  const rows = (await sold(books, { ...input, invoiceType: 'Refund' }, request)).filter((row) => !input.refundType || row.refundType === input.refundType).map((row) => ({ ...row, money: { net: row.money.receivable } }));
  const kindOf = (row) => (row.service !== 'Ticket' ? 'Other services' : row.isDomestic ? 'Domestic tickets' : 'International tickets');
  const parts = summed(rows, kindOf, (row) => ({ name: kindOf(row), bold: true }));
  return { rows, footer: rows.length ? [...parts.sort((a, b) => a.name.localeCompare(b.name)), ...footerOf(rows)] : [], note: 'Issue and Pending are labels. Only posted refunds are listed.' };
});

// The voids that are in force, by the day of the void. What the ticket was worth is as it was sold.
report('void-tickets', withDates({ airline: optionalId, currency }), async (books, input, request) => {
  const [customers, suppliers] = ['customer', 'supplier'].map((kind) => ownParties(request, kind)._id);
  const tickets = await Booking.find({
    company: books.company, branch: { $in: input.branches }, 'voided.date': { $gte: input.from, $lte: input.to }, ...(input.airline && { vendor: input.airline }), ...(suppliers && { supplier: suppliers }),
  }).sort('voided.date position').populate({ path: 'invoice', populate: { path: 'customer', select: 'name' } }).populate('supplier vendor', 'name').lean();
  const rows = tickets.filter(({ invoice }) => !customers || customers.$in.some((one) => same(one, invoice.customer._id))).map(({ _id, invoice, supplier, vendor, number, voided, totals, pax }) => {
    const rate = { Branch: invoice.branchRate, GOC: invoice.groupRate }[input.currency];
    const show = (amount) => (rate ? showIn(amount, rate) : amount);
    const [charge, cost] = [voided.totals.customer.companyNet, voided.totals.supplier.companyNet];
    return {
      _id: String(_id), kind: 'invoice', document: invoice._id, date: voided.date, number: invoice.number, ticket: number, pax: invoice.passengers.find((one) => one._id.equals(pax))?.name ?? '', airline: vendor.name, customer: invoice.customer.name, supplier: supplier.name, count: 1,
      reason: `${voided.reason}${voided.own ? ' (we cancelled it ourselves)' : ''}`, user: voided.user, money: { receivable: show(totals.customer.companyNet), payable: show(totals.supplier.companyNet), charge: show(charge), cost: show(cost), income: show(charge) - show(cost) },
    };
  });
  return { rows, footer: footerOf(rows), note: 'By the day of the void. A void that was taken back is not listed.' };
});
