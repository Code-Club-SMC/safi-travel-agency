// The reports about sales officers (SPO). Balances go by the officer of the customer, and sales and commission by the officer of the invoice.
import { invoiceAgeing } from '../ledger/ageing.js';
import { groupBy, total } from '../ledger/partyReports.js';
import { NO_OFFICER, positionByOfficer, positionDetailByOfficer } from '../ledger/positions.js';
import { summed } from '../ledger/sales.js';
import { dateText } from '../lib/dates.js';
import { id, optionalId } from '../lib/validate.js';
import { Party } from '../models/Party.js';
import { currency, report, tick, withDates } from './financeReports.js';
import { dateType, findCustomers, findParty } from './partyReports.js';
import { branchCodes, carriedDates, footerOf, inSoldGroups, needsInvoiceType, sold, unsoldNote, withCarried } from './salesReports.js';

const officersOf = (books) => Party.find({ company: books.company, kind: 'officer' }).select('name').lean();
const customersOf = async (books, input, request) => (await findCustomers(books, request, input)).filter((customer) => !input.officer || String(customer.officer) === input.officer);
const byOfficer = (rows) => inSoldGroups(rows, (row) => row.officer, NO_OFFICER);

// The invoice ageing of the customers of one officer, in one table.
report('spo-invoice-ageing', withDates({ officer: id('SPO'), customer: optionalId }), async (books, input, request) => {
  const officer = await findParty(books, request, 'officer', input.officer);
  const customers = await customersOf(books, input, request);
  const nameOf = new Map(customers.map((customer) => [String(customer._id), customer.name]));
  const all = await invoiceAgeing(customers, { ...input, showZero: false });
  const rowsOf = (table) => all.filter((section) => section.table === table).flatMap((section) => section.rows).map((row) => ({ ...row, customer: nameOf.get(String(row.party._id)) }));
  const [invoices, vouchers] = [rowsOf('invoices'), rowsOf('vouchers')];
  const totals = (rows, keys) => ({ _id: 'total', bold: true, isTotal: true, description: 'Total', ...Object.fromEntries(keys.map((key) => [key, total(rows, (row) => row[key])])) });
  const final = total(invoices, (row) => row.balance) - total(vouchers, (row) => row.debit + row.credit);
  const finalRow = { _id: 'final', bold: true, isTotal: true, description: 'Final receivable', balance: final, debit: Math.max(final, 0), credit: Math.max(-final, 0) };
  const sections = [
    { key: 'invoices', title: 'Invoices', table: 'invoices', rows: invoices, footer: [totals(invoices, ['original', 'refund', 'money', 'adjustment', 'balance']), ...(vouchers.length ? [] : [finalRow])] },
    { key: 'vouchers', title: 'Un-adjusted vouchers', table: 'vouchers', rows: vouchers, footer: [totals(vouchers, ['debit', 'credit']), finalRow] },
  ].filter((section) => section.rows.length);
  return { subtitle: officer.name, sections, note: `As at ${dateText(input.to)}, by document date. Older documents that are still open are included. These are the customers whose own sales officer is ${officer.name}.` };
});

report('spo-position-detail', withDates({ officer: optionalId }), async (books, input, request) => positionDetailByOfficer(books, await customersOf(books, input, request), await officersOf(books), input, branchCodes(request)));
report('customer-position-by-spo', withDates({ dateType, officer: optionalId, currency, includeOpening: tick(false), showZero: tick(false) }), async (books, input, request) => ({
  ...await positionByOfficer(books, await customersOf(books, input, request), await officersOf(books), input),
  note: [!input.includeOpening && 'Movement only, without the opening balance.', input.dateType === 'Invoice date' && 'Listed by invoice date. The closing balance follows the adjustment dates, like the ledger.'].filter(Boolean).join(' '),
}));

// Net is what the customer pays less what we owe for it, after refunds, so together they are the income of the daily sales.
report('spo-performance', withDates({ officer: optionalId, currency }), async (books, input, request) => {
  const found = (await sold(books, input, request)).map((row) => {
    const { receivable, payable, otherPayable, income } = row.money;
    const part = row.service === 'Ticket' ? 'ticket' : 'item';
    // A refund is below zero here, and has columns of its own in which it is above zero.
    const [kind, turn] = row.invoiceType === 'Refund' ? ['Refund', -1] : ['', 1];
    return { ...row, money: { [`${part}${kind}Sale`]: turn * receivable, [`${part}${kind}Cost`]: turn * (payable + otherPayable), [`${part}Net`]: income, income } };
  });
  const rows = [...groupBy(found, (row) => row.officer)].flatMap(([officer, list]) => summed(list, (row) => row.customerId, (row) => ({ _id: `${officer} ${row.customerId}`, officer, code: row.customerCode, name: row.customer })).sort((a, b) => a.name.localeCompare(b.name)));
  return { rows: byOfficer(rows), footer: footerOf(rows, 'Grand total') };
});
report('spo-commission', withDates({ officer: optionalId }), async (books, input, request) => {
  const rows = (await sold(books, input, request)).filter((row) => row.money.spoCommission);
  return { rows: byOfficer(rows), footer: footerOf(rows, 'Grand total'), note: 'The discount is for information only. The net amount is the commission, as it was posted to the account of the sales officer.' };
});

const COLUMN = { Ticket: 'ticket', Hotel: 'hotel', Transport: 'transport', Visa: 'visa' };
report('daily-sales-by-spo-ii', withDates({ ...carriedDates, invoiceType: needsInvoiceType, officer: optionalId, customer: optionalId, supplier: optionalId, airline: optionalId, currency }), async (books, input, request) => {
  const read = async (one) => (await sold(books, one, request)).map((row) => {
    const { receivable, payable, otherPayable, income, spoCommission } = row.money;
    const part = COLUMN[row.service] ?? 'other';
    return { ...row, money: { [`${part} sale`]: receivable, [`${part} cost`]: payable, receivable, payable, otherPayable, income, spoCommission } };
  });
  const rows = await read(input);
  return { rows, footer: await withCarried(rows, input, read), note: ['The income is before the commission of the sales officer.', await unsoldNote(books, input, request)].filter(Boolean).join(' ') };
});
report('daily-sales-by-spo-iii', withDates({ officer: optionalId, customer: optionalId, category: optionalId, currency }), async (books, input, request) => {
  const rows = (await sold(books, input, request)).map((row) => {
    const { receivable, fare, costFare, commission, psf, dof, kbReceived, ccKept } = row.money;
    return { ...row, money: { fare, costFare, commission, psf, additional: dof, kb: kbReceived, cc: ccKept, other: receivable - fare - psf - dof + ccKept, receivable } };
  });
  return { rows: byOfficer(rows), footer: footerOf(rows, 'Grand total'), note: 'The gross sale is the fare, the T-fee, the additional income and the column Other, less the CC that we kept on refunds. KB received comes from the supplier, so it is not part of it.' };
});
