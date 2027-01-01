import { z } from 'zod';
import { balanceSheet, balanceSheetSummary, cashInOut, financialPosition, incomeStatement, profitByMonth } from '../ledger/financialStatements.js';
import { accountLedger, branchWiseExpenditure, chartOfAccounts, fixedAssets, monthWiseExpenditure, trialBalance } from '../ledger/reports.js';
import { companyOf } from '../ledger/books.js';
import { fieldError } from '../lib/errors.js';
import { check, day, id, optionalId } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { Account, ACCOUNT_TYPES } from '../models/Account.js';
import { Books } from '../models/Books.js';
import { Party } from '../models/Party.js';
import { PartyOpening } from '../models/PartyOpening.js';
import { checkExportSize, inOrder, paging, period, reportRoutes } from './reports.js';

export const tick = (start) => z.stringbool().default(start);
export const oneOf = (...values) => z.enum(values).optional();
export const currency = z.enum(['Company', 'Branch', 'GOC']).default('Company');
export const withDates = (fields) => z.object({ ...period, ...fields }).refine(...inOrder);

// Reports cover the user's reporting branches, within the company of the branch they work in.
export function scopeOf(request) {
  const company = companyOf(request);
  const mine = request.reportingBranches.filter((branch) => branch.company._id.equals(company));
  return mine.length ? mine : [request.branch];
}

// Adds a report. A report that takes a file is asked for with `method` post. `figures` returns { rows, footer, ... }. The page gets one page of rows, and totals that cover all of them.
export function report(name, schema, figures, method = 'get') {
  reportRoutes[method](`/${name}`, requireRight(`${name}:view`), async (request, response) => {
    const { page, size, all, ...input } = check(schema, method === 'get' ? request.query : request.body);
    const books = await Books.findOne({ company: companyOf(request) }).lean();
    const branches = scopeOf(request);
    if (input.currency === 'Branch' && new Set(branches.map((branch) => branch.currency)).size > 1) {
      throw fieldError('currency', 'Your reporting branches use different currencies, which cannot be added together. Choose Company or GOC, or tick branches of one currency in your profile.');
    }
    const { rows = [], ...rest } = await figures(books, { ...input, branches: branches.map((branch) => branch._id) }, request);
    if (rest.sections) { // a report with several tables always shows all of them
      const count = rest.sections.reduce((sum, section) => sum + section.rows.length, 0);
      checkExportSize(count);
      response.json({ ...rest, total: count });
      return;
    }
    if (all) checkExportSize(rows.length);
    response.json({ ...rest, total: rows.length, rows: all ? rows : rows.slice((page - 1) * size, page * size) });
  });
}

report('trial-balance', withDates({
  account: optionalId, control: optionalId, accountType: oneOf('Control', 'Subsidiary'), balanceType: oneOf('Opening', 'Activity', 'Closing'),
  grossActivity: tick(false), grossClosing: tick(false), showZero: tick(false),
}), (books, input) => trialBalance(books, input));

// ---------- Financial statements ----------
const dateType = z.enum(['Adjustment date', 'Invoice date'], 'Date type is required.').default('Adjustment date');
report('income-statement', withDates({ dateType }), incomeStatement);
report('profit-loss-by-month', withDates({ dateType, currency, showZero: tick(false), onlyExpense: tick(false), onlyIncome: tick(false) }), profitByMonth);
report('balance-sheet', z.object({ ...paging, to: day('As at date'), showZero: tick(false) }), balanceSheet);
report('balance-sheet-ii', z.object({ ...paging, to: day('As at date') }), balanceSheetSummary);
report('financial-position', withDates({ accountType: oneOf(...ACCOUNT_TYPES), balanceType: oneOf('Opening', 'Activity', 'Closing'), showZero: tick(false) }), financialPosition);
report('cash-in-out', withDates({}), cashInOut);

report('chart-of-accounts', z.object({ ...paging, type: oneOf(...ACCOUNT_TYPES), activeOnly: tick(false) }), chartOfAccounts);

async function findAccount(books, accountId) {
  const account = await Account.findOne({ _id: accountId, company: books.company, isControl: false }).lean();
  if (!account) throw fieldError('account', 'Choose an account from the list.');
  return account;
}

// The three ledgers show the same lines with different columns.
export async function ledger(books, input, request) {
  const account = await findAccount(books, input.account);
  const { rows, ...totals } = await accountLedger(books, { ...input, account });
  const owners = await openingOwners(rows, request);
  const codes = new Map(request.assignedBranches.map((branch) => [String(branch._id), branch.code]));
  return {
    subtitle: `${account.title} (${account.code})`,
    rows: rows.map(({ shownDate, typeName, branch, documentNumber, document, kind, description, chequeNumber, ticketNumber, reference, remarks, debit, credit, balance, _id, reverses }, index) => ({
      _id: `${_id}-${index}`, entry: String(_id), reverses: reverses && String(reverses), date: shownDate, type: typeName, branchCode: codes.get(String(branch)) ?? '', number: documentNumber, document, kind, party: owners.get(String(document)), description, chequeNumber, ticketNumber, reference, remarks, debit, credit, balance,
    })),
    ...totals,
  };
}
// The opening balance of a customer, supplier, officer or staff member is on the page of that party. Others are on the page of the account.
export async function openingOwners(rows, request) {
  const documents = rows.filter((row) => row.kind === 'opening').map((row) => row.document);
  const [items, parties] = await Promise.all([
    PartyOpening.find({ _id: { $in: documents } }).populate({ path: 'party', select: 'kind' }).select('party').lean(),
    Party.find({ company: companyOf(request), account: { $in: documents } }).select('kind account').lean(),
  ]);
  return new Map([...items.map((item) => [String(item._id), item.party]), ...parties.map(({ _id, kind, account }) => [String(account), { _id, kind }])]);
}
export const beginningRow = (input, beginning) => ({ _id: 'beginning', description: input.includeOpening ? 'Beginning balance' : 'Movement only, without the opening balance', balance: beginning });
const endings = ({ change, ending, datedDifferently }) => [
  { _id: 'change', bold: true, description: 'Period change', ...change },
  ...(datedDifferently ? [{ _id: 'different', description: 'Dated differently: in the period by one date but not the other', balance: datedDifferently }] : []),
  { _id: 'ending', bold: true, description: 'Ending balance', balance: ending },
];

report('general-ledger', withDates({ account: id('Account'), includeOpening: tick(false), showSummary: tick(false) }), async (books, input, request) => {
  const { rows, change, ending, beginning, subtitle } = await ledger(books, input, request);
  return {
    subtitle,
    rows: [beginningRow(input, beginning), ...(input.showSummary ? summaryByType(rows, beginning) : rows)],
    footer: [{ _id: 'total', bold: true, description: 'Total', ...change, balance: ending }],
  };
});

// One row for each kind of transaction, instead of every transaction.
export function summaryByType(rows, beginning) {
  const byType = new Map();
  for (const row of rows) {
    const so = byType.get(row.type) ?? { _id: row.type, type: row.type, count: 0, debit: 0, credit: 0 };
    byType.set(row.type, { ...so, count: so.count + 1, debit: so.debit + row.debit, credit: so.credit + row.credit });
  }
  let balance = beginning;
  return [...byType.values()].map(({ count, ...row }) => {
    balance += row.debit - row.credit;
    return { ...row, description: `${count} ${count === 1 ? 'transaction' : 'transactions'}`, balance };
  });
}

report('general-ledger-detail', withDates({ account: id('Account'), currency, showZero: tick(false) }), async (books, input, request) => {
  const { rows, beginning, subtitle, ...totals } = await ledger(books, { ...input, includeOpening: true }, request);
  const shown = input.showZero ? rows : withoutCancelled(rows);
  return { subtitle, rows: [beginningRow({ includeOpening: true }, beginning), ...shown], footer: endings({ ...totals, change: totalsOf(shown) }) };
});
const totalsOf = (rows) => rows.reduce((so, row) => ({ debit: so.debit + row.debit, credit: so.credit + row.credit }), { debit: 0, credit: 0 });

// Leaves out an entry and its reversal when both have the same date. The balances stay the same.
export function withoutCancelled(rows) {
  const dates = new Map(rows.map((row) => [row.entry, row.date]));
  const cancelled = new Set(rows.filter((row) => row.reverses && dates.get(row.reverses) === row.date).flatMap((row) => [row.entry, row.reverses]));
  let balance = rows.length ? rows[0].balance - rows[0].debit + rows[0].credit : 0;
  return rows.filter((row) => !cancelled.has(row.entry)).map((row) => {
    balance += row.debit - row.credit;
    return { ...row, balance };
  });
}

report('ledger-summary', withDates({ account: id('Account'), dateType: z.enum(['Adjustment date', 'Document date'], 'Date type is required.'), currency, includeOpening: tick(false) }), async (books, input, request) => {
  const { rows, beginning, subtitle, ...totals } = await ledger(books, input, request);
  return { subtitle, rows: [beginningRow(input, beginning), ...rows], footer: endings(totals) };
});

report('month-wise-expenditure', withDates({ account: optionalId, control: optionalId, currency, showZero: tick(false), onlyControl: tick(false) }), monthWiseExpenditure);
report('branch-wise-expenditure', withDates({ currency }), (books, input, request) => branchWiseExpenditure(books, input, request.assignedBranches));
report('fixed-assets', withDates({ account: optionalId, balanceType: oneOf('Opening', 'Activity', 'Closing'), currency }), fixedAssets);
