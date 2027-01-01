// The reports that list vouchers and receipts, the cash and bank book, the bank reconciliation, and the bulk print.
import { z } from 'zod';
import { companyOf } from '../ledger/books.js';
import { moneyControls } from '../ledger/posting.js';
import { allVouchers, bankReconciliation, customerMoneyStatement, customerMoneySummary, vouchersByChequeStatus, withOtherAccounts } from '../ledger/voucherReports.js';
import { fieldError } from '../lib/errors.js';
import { check, id, optionalDay, optionalId, optionalText } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { Receipt } from '../models/Receipt.js';
import { Voucher } from '../models/Voucher.js';
import { beginningRow, currency, ledger, oneOf, report, tick, withDates, withoutCancelled } from './financeReports.js';
import { findCustomers } from './partyReports.js';
import { hiddenParties, linesOf } from './receipts.js';
import { paging, reportRoutes } from './reports.js';

async function findMoneyAccount(books, accountId) {
  const account = await Account.findOne({ _id: accountId, company: books.company, isControl: false, path: { $in: await moneyControls(null, books) } }).lean();
  if (!account) throw fieldError('account', 'Choose a cash or bank account from the list.');
  return account;
}

report('cash-bank-book', withDates({ account: id('Account'), includeOpening: tick(false), showZero: tick(false) }), async (books, input, request) => {
  const account = await findMoneyAccount(books, input.account);
  const { rows, beginning, ending, subtitle } = await ledger(books, input, request);
  const shown = input.showZero ? rows : withoutCancelled(rows);
  const total = (key) => shown.reduce((sum, row) => sum + row[key], 0);
  return {
    subtitle,
    rows: [beginningRow(input, beginning), ...await withOtherAccounts(shown, account._id)],
    footer: [{ _id: 'total', bold: true, description: 'Total', debit: total('debit'), credit: total('credit'), balance: ending }],
  };
});
report('bank-reconciliation', withDates({ account: id('Account'), chequeStatus: oneOf('Processing', 'In transit'), currency }), async (books, input) => bankReconciliation(books, await findMoneyAccount(books, input.account), input));

report('all-vouchers', withDates({ account: optionalId, voucherType: optionalId, allocationVoucherType: optionalId }), allVouchers);
report('vouchers-by-cheque-status', withDates({ account: optionalId, voucherType: optionalId, chequeStatus: z.enum(['Cleared', 'Processing', 'In transit', 'Bounced'], 'Cheque status is required.') }), vouchersByChequeStatus);

const moneyFields = withDates({ number: optionalText('Voucher number', 50), account: optionalId, currency });
for (const [name, purpose, figures] of [
  ['customer-receipt-statement', 'customer-receipt', customerMoneyStatement], ['customer-receipt-summary', 'customer-receipt', customerMoneySummary],
  ['customer-payment-statement', 'customer-payment', customerMoneyStatement], ['customer-payment-summary', 'customer-payment', customerMoneySummary],
]) {
  report(name, moneyFields, async (books, input, request) => figures(books, (await findCustomers(books, request, {})).map((customer) => customer.account), { ...input, purpose }));
}

// ---------- Bulk voucher print ----------
const mine = (request) => ({ company: companyOf(request), branch: { $in: request.reportingBranches.map((branch) => branch._id) }, state: 'posted' });
const bulkSchema = z.object({ ...paging, from: optionalDay, to: optionalDay, account: optionalId, voucherType: optionalId, sort: z.enum(['Ascending', 'Descending']).default('Descending'), search: optionalText('Search') })
  .refine((input) => !input.from || !input.to || input.from <= input.to, { path: ['to'], message: 'The To date must be the same as or after the From date.' });
// shortcut: reads the posted vouchers of the period and pages them here, page them in the database when there are more than about 20,000 without a period
report('bulk-vouchers', bulkSchema, async (books, input, request) => {
  const { from, to, account, voucherType, sort, search } = input;
  const seen = { party: { $nin: await hiddenParties(request) } };
  const dated = { ...((from || to) && { date: { ...(from && { $gte: from }), ...(to && { $lte: to }) } }), ...(voucherType && { type: voucherType }) };
  const [vouchers, receipts] = await Promise.all([
    Voucher.find({ ...mine(request), ...dated, ...(account && { 'lines.account': account }) }).select('number date type total lines.account').populate('type', 'title').populate('lines.account', 'title').lean(),
    Receipt.find({ ...mine(request), ...dated, ...seen, ...(account && { $or: [{ account }, { target: account }] }) }).select('number date type amount target').populate('type', 'title').populate('target', 'title').lean(),
  ]);
  const wanted = search.toLowerCase();
  const rows = [
    ...vouchers.map(({ _id, number, date, type, total, lines }) => ({ _id, number, date, type: type.title, accountTitle: lines[0]?.account?.title ?? '', amount: total })),
    ...receipts.map(({ _id, number, date, type, amount, target }) => ({ _id, number, date, type: type.title, accountTitle: target.title, amount })),
  ].filter((row) => [row.number, row.type, row.accountTitle].some((value) => value.toLowerCase().includes(wanted)));
  const sign = sort === 'Ascending' ? 1 : -1;
  return { rows: rows.sort((a, b) => sign * (a.date.localeCompare(b.date) || a.number.localeCompare(b.number))) };
});
// The ticked vouchers and receipts, with all that the layout "voucher default" shows.
reportRoutes.post('/bulk-vouchers/documents', requireRight('bulk-vouchers:view'), async (request, response) => {
  const { ids } = check(z.object({ ids: z.array(id('Voucher')).min(1, 'Tick at least one voucher.').max(100, 'Print at most 100 vouchers at a time.') }), request.body);
  const filter = { ...mine(request), _id: { $in: ids } };
  const fields = 'number date type branch chequeNumber chequeStatus reference remarks preparedBy state';
  const [vouchers, receipts] = await Promise.all([
    Voucher.find(filter).select(`${fields} lines`).populate('type', 'title standard').populate('lines.account', 'code title currency').lean(),
    Receipt.find({ ...filter, party: { $nin: await hiddenParties(request) } }).select(`${fields} out account target amount`).populate('type', 'title standard').populate('account target', 'code title currency').lean(),
  ]);
  const documents = [...vouchers, ...await Promise.all(receipts.map(async (receipt) => ({ ...receipt, lines: await linesOf(receipt) })))];
  response.json(ids.map((one) => documents.find((document) => String(document._id) === one)).filter(Boolean));
});
