// The dashboard: the last seven months in counts, charts and top fives. Every figure is shown only with the right to the page it opens.
import { Router } from 'express';
import { companyOf } from '../ledger/books.js';
import { cashLines } from '../ledger/financialStatements.js';
import { groupBy, total } from '../ledger/partyReports.js';
import { PURPOSES } from '../ledger/purposes.js';
import { monthsFrom } from '../ledger/reports.js';
import { summed } from '../ledger/sales.js';
import { today } from '../lib/dates.js';
import { ownParties } from '../middleware/access.js';
import { Books } from '../models/Books.js';
import { Invoice } from '../models/Invoice.js';
import { Receipt } from '../models/Receipt.js';
import { Refund } from '../models/Refund.js';
import { User } from '../models/User.js';
import { Voucher } from '../models/Voucher.js';
import { scopeOf } from './financeReports.js';
import { hiddenParties } from './receipts.js';
import { sold, unsoldNote } from './salesReports.js';

export const dashboardRoutes = Router();
const MONTHS = 7;

// The first day of the month six months ago.
function periodOf(to) {
  const [year, month] = to.split('-').map(Number);
  return { from: new Date(Date.UTC(year, month - MONTHS, 1)).toISOString().slice(0, 10), to };
}

// Each count uses the filter of the list that it opens, so the list has as many rows.
async function countsOf(request, { from, to }) {
  const can = (page) => request.rights.includes(`${page}:view`);
  const posted = { company: companyOf(request), branch: { $in: request.reportingBranches.map((branch) => branch._id) }, state: 'posted', date: { $gte: from, $lte: to } };
  const own = ownParties(request, 'customer');
  const customer = own._id ? { customer: own._id } : {};
  const seen = { party: { $nin: await hiddenParties(request) } };
  const receipts = (page) => ({ ...posted, ...seen, purpose: { $in: Object.keys(PURPOSES).filter((purpose) => PURPOSES[purpose].page === page) } });
  const counts = [
    ['users', User, {}],
    ['sale-invoices', Invoice, { ...posted, ...customer }],
    ['refund-invoices', Refund, { ...posted, ...customer, opening: false }],
    ...['customer-receipts', 'customer-payments', 'supplier-receipts', 'supplier-payments'].map((page) => [page, Receipt, receipts(page)]),
    ['journal-vouchers', Voucher, posted],
  ];
  return Promise.all(counts.filter(([page]) => can(page)).map(async ([page, model, filter]) => ({ page, count: await model.countDocuments(filter) })));
}

const both = (rows, sign = 1) => ({ receivable: sign * total(rows, (row) => row.money.receivable) || 0, payable: sign * total(rows, (row) => row.money.payable) || 0 });
const topFive = (rows, keyOf, textOf, side) => summed(rows, keyOf, textOf).map(({ _id, name, code, money }) => ({ _id, name, code, amount: money[side] }))
  .filter((row) => row.amount > 0).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name)).slice(0, 5);

dashboardRoutes.get('/', async (request, response) => {
  const books = await Books.findOne({ company: companyOf(request) }).lean();
  const period = periodOf(today());
  const input = { ...period, branches: scopeOf(request).map((branch) => branch._id) };
  const can = (report) => request.rights.includes(`${report}:view`);
  const [seesSales, seesCustomers, seesCash] = ['receivables-payables', 'customer-performance', 'cash-in-out'].map(can);
  const [counts, rows, cash, note] = await Promise.all([
    countsOf(request, period),
    seesSales || seesCustomers ? sold(books, input, request) : [], // one reading for every figure about sales
    seesCash ? cashLines(books, input) : null,
    seesSales ? unsoldNote(books, input, request) : '',
  ]);
  const months = monthsFrom(period.from.slice(0, 7), MONTHS);
  const byMonth = (list, figures) => {
    const groups = groupBy(list, (row) => row.date.slice(0, 7));
    return months.map((month) => ({ month, ...figures(groups.get(month) ?? []) }));
  };
  const cashOf = (lines) => Object.fromEntries(['cashIn', 'cashOut'].map((column) => [column, total(lines.filter((line) => line.column === column), (line) => line.amount)]));
  response.json({
    ...period, counts,
    ...(cash && { cash: byMonth(cash.lines, cashOf) }),
    ...(seesCustomers && { customers: topFive(rows, (row) => row.customerId, (row) => ({ name: row.customer, code: row.customerCode }), 'receivable') }),
    ...(seesSales && {
      note, sales: byMonth(rows, (list) => both(list)),
      sale: both(rows.filter((row) => row.invoiceType === 'Sale')), refund: both(rows.filter((row) => row.invoiceType === 'Refund'), -1),
      suppliers: topFive(rows, (row) => row.supplierId, (row) => ({ name: row.supplier, code: row.supplierCode }), 'payable'),
      airlines: topFive(rows.filter((row) => row.service === 'Ticket'), (row) => row.airlineId, (row) => ({ name: row.airline, code: row.airlineCode }), 'receivable'),
    }),
  });
});
