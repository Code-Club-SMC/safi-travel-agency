// The positions, ageing and statements of customers and suppliers, and the account reconciliation.
import { z } from 'zod';
import { ageing, invoiceAgeing, periodicOutstanding } from '../ledger/ageing.js';
import { exposure, fullPosition, inGroups, POSITION, position, positionByMonth, positionDetail, positionTotals } from '../ledger/positions.js';
import { compareWithFile, reconciliationFile } from '../ledger/reconciliation.js';
import { BOOKING_FILTERS, invoicePayments, partyStatement, VOUCHER_TICKS } from '../ledger/statements.js';
import { dateText } from '../lib/dates.js';
import { fieldError } from '../lib/errors.js';
import { day, id, optionalDay, optionalId, optionalText, text } from '../lib/validate.js';
import { ownParties } from '../middleware/access.js';
import { Party } from '../models/Party.js';
import { SERVICES } from '../models/sharedLists.js';
import { currency, report, tick, withDates } from './financeReports.js';
import { dateType, findCustomers, findParty } from './partyReports.js';
import { inOrder, paging, period } from './reports.js';

const findSuppliers = (books, request, supplier) => Party.find({ $and: [{ company: books.company, kind: 'supplier', ...(supplier && { _id: supplier }) }, ownParties(request, 'supplier')] }).sort('name').lean();
const codesOf = (request) => new Map(request.assignedBranches.map((branch) => [String(branch._id), branch.code]));
const LIMIT_NOTE = 'The limit left counts the whole balance of the customer up to the To date, in every branch and with the opening balance.';
const notes = ({ includeOpening, dateType: dates, currency: chosen }, ...more) => [
  includeOpening === false && 'Movement only, without the opening balance.', dates === 'Invoice date' && 'Listed by invoice date. The balances follow the adjustment dates, like the ledger.', chosen && chosen !== 'Company' && 'Credit limits show only when the currency type is Company.', ...more,
].filter(Boolean).join(' ');

// ---------- Positions ----------
const positionFields = { dateType, currency, includeOpening: tick(false), showZero: tick(false), debitBalance: tick(false), creditBalance: tick(false) };
const customerPosition = withDates({ ...positionFields, customer: optionalId, highestOutstanding: tick(false) });
report('customer-position', customerPosition, async (books, input, request) => {
  const rows = await position(books, await findCustomers(books, request, input), input, codesOf(request));
  return { rows, footer: positionTotals(rows), note: notes(input, input.currency === 'Company' && LIMIT_NOTE) };
});
report('customer-position-by-category', customerPosition, async (books, input, request) => {
  const rows = await position(books, await findCustomers(books, request, input), input, codesOf(request));
  return { rows: inGroups(rows, (row) => row.type, POSITION, 'No customer type'), footer: positionTotals(rows), note: notes(input, input.currency === 'Company' && LIMIT_NOTE) };
});
report('supplier-position', withDates({ ...positionFields, supplier: optionalId }), async (books, input, request) => {
  const rows = await position(books, await findSuppliers(books, request, input.supplier), input, codesOf(request));
  return { rows, footer: positionTotals(rows), note: notes({ ...input, currency: '' }) };
});
report('customer-position-detail', withDates({ customer: optionalId }), async (books, input, request) => positionDetail(books, await findCustomers(books, request, input), input, codesOf(request)));
report('supplier-position-detail', withDates({ supplier: optionalId }), async (books, input, request) => positionDetail(books, await findSuppliers(books, request, input.supplier), input, codesOf(request)));
report('customer-full-position', withDates({ customer: optionalId, customerType: optionalId }), async (books, input, request) => ({ ...await fullPosition(books, await findCustomers(books, request, input), input), note: LIMIT_NOTE }));
report('customer-position-by-month', z.object({ ...paging, year: z.string('Year is required.').regex(/^20\d\d$/, 'Year is required.'), customer: optionalId, currency }), async (books, input, request) => ({
  ...await positionByMonth(books, await findCustomers(books, request, input), input), note: `The balance of each customer at the end of each month of ${input.year}. Months that have not started are empty.`,
}));
report('customer-exposure', withDates({
  dateType, officer: optionalId, customer: optionalId, includeOpening: tick(false), onlyActivity: tick(false), onlyReceipts: tick(false), onlyClosing: tick(false), highestOutstanding: tick(false),
}), async (books, input, request) => {
  const customers = (await findCustomers(books, request, input)).filter((customer) => !input.officer || String(customer.officer) === input.officer);
  const officers = await Party.find({ company: books.company, kind: 'officer' }).select('name').lean();
  return { ...await exposure(books, customers, officers, input), note: notes(input), ending: [`Printed by: ${request.user.displayName}`] };
});

// ---------- Ageing ----------
const asAt = (to) => `As at ${dateText(to)}, by document date. Older documents that are still open are included.`;
report('customer-ageing', withDates({ customer: optionalId }), async (books, input, request) => ({ ...await ageing(await findCustomers(books, request, input), input, [7, 15, 30, 60, 90, 120]), note: asAt(input.to) }));
report('client-ageing', withDates({ customer: optionalId, currency }), async (books, input, request) => ({
  ...await ageing(await findCustomers(books, request, input), input, [15, 30, 60, 90, 120, 365]), note: [asAt(input.to), input.currency !== 'Company' && 'Each document is shown at its own exchange rate.'].filter(Boolean).join(' '),
}));
report('invoice-ageing', withDates({ customer: optionalId, showZero: tick(false) }), async (books, input, request) => ({ sections: await invoiceAgeing(await findCustomers(books, request, input), input), note: asAt(input.to) }));
report('supplier-ageing', withDates({ supplier: id('Supplier'), showZero: tick(false) }), async (books, input, request) => ({ sections: await invoiceAgeing([await findParty(books, request, 'supplier', input.supplier)], input), note: asAt(input.to) }));

const PERIODS = Array.from({ length: 9 }, (_, index) => index + 1);
const periodFields = Object.fromEntries(PERIODS.flatMap((number) => [[`from${number}`, number === 1 ? day('From date') : optionalDay], [`to${number}`, number === 1 ? day('To date') : optionalDay]]));
report('periodic-outstanding', z.object({ ...paging, ...periodFields, currency }), async (books, input, request) => {
  const periods = PERIODS.map((number) => ({ number, from: input[`from${number}`], to: input[`to${number}`] })).filter(({ from, to }) => from || to);
  for (const { number, from, to } of periods) {
    if (!from) throw fieldError(`from${number}`, 'Enter the From date of this period, or empty its To date.');
    if (!to) throw fieldError(`to${number}`, 'Enter the To date of this period, or empty its From date.');
    if (from > to) throw fieldError(`to${number}`, 'The To date must be the same as or after the From date.');
  }
  periods.sort((a, b) => (a.from < b.from ? -1 : 1));
  const overlap = periods.find((one, index) => index && one.from <= periods[index - 1].to);
  if (overlap) throw fieldError(`from${overlap.number}`, 'This period overlaps another one, so an invoice would count twice. Choose a later From date.');
  return { ...await periodicOutstanding(await findCustomers(books, request, {}), { ...input, periods }), note: `As at ${dateText(periods.at(-1).to)}, by document date. ${input.currency === 'Company' ? '' : 'Each document is shown at its own exchange rate.'}`.trim() };
});

// ---------- Statements ----------
const ticks = Object.fromEntries([...SERVICES.flatMap((service) => [`sale${service}`, `refund${service}`]), ...Object.keys(VOUCHER_TICKS)].map((name) => [name, tick(false)]));
const statementFields = {
  dateType, ...Object.fromEntries(BOOKING_FILTERS.map((name) => [name, optionalText('This filter', 100)])), sort: z.enum(['Ascending', 'Descending']).default('Ascending'), currency,
  showFlightClass: tick(false), showPnr: tick(false), showRemarks: tick(false), includeOpening: tick(false), ...ticks,
};
const customerStatement = async (books, input, request) => partyStatement(books, await findParty(books, request, 'customer', input.customer), input);
report('customer-statement', withDates({ customer: id('Customer'), ...statementFields }), customerStatement);
report('customer-statement-short', withDates({ customer: id('Customer'), includeOpening: tick(false), currency, ...ticks }), customerStatement);
report('supplier-statement', withDates({ supplier: id('Supplier'), ...statementFields }), async (books, input, request) => partyStatement(books, await findParty(books, request, 'supplier', input.supplier), input));
report('invoice-payments', z.object({ ...paging, invoiceNumber: text('Invoice number', 50), supplier: id('Supplier'), branch: id('Branch') }), async (books, input, request) => {
  const supplier = await findParty(books, request, 'supplier', input.supplier);
  return invoicePayments(books, await Party.populate(supplier, { path: 'city', select: 'name' }), input);
});

// ---------- Account reconciliation ----------
report('reconciliation-file', withDates({ customer: id('Customer'), dateType, currency }), async (books, input, request) => {
  const customer = await findParty(books, request, 'customer', input.customer);
  const { opening, rows, different, closing, ...rest } = await reconciliationFile(books, customer, input);
  return { ...rest, subtitle: `${customer.name} (${customer.code})`, rows: [opening, ...rows, ...different, closing] };
});
const cell = z.string().trim().max(300, 'A cell of the file is too long.').default('');
report('account-reconciliation', z.object({
  ...period, supplier: id('Supplier'), currency, rows: z.array(z.object({ date: cell, number: cell, description: cell, debit: cell, credit: cell }), 'File is required.').min(2, 'File is required.').max(5000, 'The file can have at most 5,000 rows.'),
}).refine(...inOrder), async (books, input, request) => compareWithFile(books, await findParty(books, request, 'supplier', input.supplier), input), 'post');
