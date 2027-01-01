// The figures of the customer and supplier reports. Section 10 of ACCOUNTING.md has their formulas.
// Every amount is debits less credits: above zero they owe us, and below zero we owe them.
import { dateText } from '../lib/dates.js';
import { Currency } from '../models/lists.js';
import { Account } from '../models/Account.js';
import { ledgerLines, net } from './balances.js';
import { withVoucherDetails } from './reports.js';

export function groupBy(list, keyOf) {
  const groups = new Map();
  for (const item of list) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}
export const total = (list, value) => list.reduce((sum, item) => sum + value(item), 0);
const foreignNet = (line) => (line.foreignAmount === null ? net(line) : (line.debit ? 1 : -1) * line.foreignAmount);

// The part of a report that a line belongs to. A mirror goes where the entry it cancels went.
const PARTS = { opening: 'opening', invoice: 'sale', refund: 'refund', journal: 'journal', settlement: 'journal', closing: 'journal', allocation: 'journal' };
export function partOf(line) {
  if (line.kind !== 'receipt') return PARTS[line.kind];
  if (line.adjustment) return 'journal'; // a discount or tax is not money
  return Boolean(line.credit) !== Boolean(line.reverses || line.returned) ? 'receipt' : 'payment';
}

// Everything before the period is the opening balance, and so is every opening entry, whatever its date.
export const isBroughtForward = (line, from) => line.date < from || line.kind === 'opening';

// ---------- Customer balance ----------
// shortcut: reads every line of these customers up to the To date, group them in the database when there are more than about 200,000
export async function customerBalance(books, customers, { branches, from, to, currency }) {
  const lines = await ledgerLines({ company: books.company, branches, accounts: customers.map((customer) => customer.account), to, currency });
  const byAccount = groupBy(lines, (line) => String(line.account));
  const rows = customers.filter((customer) => byAccount.has(String(customer.account))).map((customer) => {
    const own = byAccount.get(String(customer.account)).map((line) => ({ amount: net(line), part: isBroughtForward(line, from) ? 'opening' : partOf(line) }));
    const sum = (...parts) => total(own.filter((line) => parts.includes(line.part)), (line) => line.amount);
    const balance = total(own, (line) => line.amount);
    return {
      _id: customer._id, name: customer.name, party: { kind: 'customer', _id: customer._id },
      opening: sum('opening'), netSale: sum('sale', 'refund'), receipts: -sum('receipt', 'payment'), adjustment: sum('journal'), balance, creditLimit: currency === 'Company' ? customer.creditLimit : null, netBalance: balance,
    };
  });
  const footer = { _id: 'total', bold: true, name: 'Total' };
  for (const key of ['opening', 'netSale', 'receipts', 'adjustment', 'balance', 'netBalance']) footer[key] = total(rows, (row) => row[key]);
  return { rows, footer: rows.length ? [footer] : [] };
}

// ---------- Reports with a table for each kind of document ----------
// A table lists its rows as [line, amount, foreign], where the amounts are positive for what the table is about.
export const bookingRow = (line, sign) => ({
  _id: `${line._id}-${line.account}-${line.index}`, date: line.documentDate, adjustmentDate: line.date, number: line.documentNumber, document: line.document, kind: line.kind, type: line.typeName, description: line.description,
  party: line.party, currency: line.currency, rate: line.rate ?? 1_000_000, amount: sign * net(line), foreign: sign * foreignNet(line),
});
export const voucherRow = (line) => ({
  ...bookingRow(line, 1), chequeNumber: line.chequeNumber, remarks: line.remarks, debit: line.debit, credit: line.credit, foreignDebit: line.debit ? foreignNet(line) : 0, foreignCredit: line.credit ? -foreignNet(line) : 0,
});
const TOTALS = ['amount', 'foreign', 'debit', 'credit', 'foreignDebit', 'foreignCredit'];
export function section(key, title, table, rows) {
  const footer = { _id: `${key}-total`, bold: true, isTotal: true, description: 'Total' };
  for (const name of TOTALS) if (rows.some((row) => row[name] !== undefined)) footer[name] = total(rows, (row) => row[name]);
  return { key, title, table, rows, footer: [footer] };
}

export async function linesOf(books, accounts, scope) {
  const lines = await ledgerLines({ company: books.company, accounts, ...scope });
  return (await withVoucherDetails(lines)).map((line, index) => ({ ...line, index }));
}
export const summaryRow = (label, lines, sign = 1) => ({ _id: label, label, amount: sign * total(lines, net), foreign: sign * total(lines, foreignNet) });
// Debits and credits of the journals are shown apart. A cancelled voucher and its mirror stay in both, as in the ledger.
export const debits = (lines) => lines.filter((line) => line.debit);
export const credits = (lines) => lines.filter((line) => line.credit);

// ---------- Customer multi-currency ----------
export async function multiCurrency(books, customer, { branches, from, to, includeOpening }) {
  const account = await Account.findById(customer.account).select('code title currency').lean();
  const { precision } = await Currency.findOne({ code: account.currency }).select('precision').lean();
  const lines = await linesOf(books, [customer.account], { branches, to });
  const before = lines.filter((line) => isBroughtForward(line, from));
  const own = groupBy(lines.filter((line) => !isBroughtForward(line, from)), partOf);
  const part = (name) => own.get(name) ?? [];
  const summary = [
    ...(includeOpening ? [{ ...summaryRow('Opening balance B/F', before), owed: true }] : []),
    summaryRow('Add: sale invoices', part('sale')),
    summaryRow('Less: refund invoices', part('refund'), -1),
    summaryRow('Add: journal voucher debits', debits(part('journal'))),
    summaryRow('Less: journal voucher credits', credits(part('journal')), -1),
    summaryRow('Less: customer receipts', part('receipt'), -1),
    summaryRow('Add: customer payments', part('payment')),
  ];
  const all = includeOpening ? lines : [...own.values()].flat();
  return {
    subtitle: `${customer.name} (${customer.code})`,
    note: includeOpening ? '' : 'Movement only, without the opening balance.',
    currency: account.currency,
    precision,
    sections: [
      section('sale', 'Sale invoices', 'bookings', part('sale').map((line) => bookingRow(line, 1))),
      section('refund', 'Refund invoices', 'bookings', part('refund').map((line) => bookingRow(line, -1))),
      section('journal', 'Journal vouchers', 'vouchers', part('journal').map(voucherRow)),
      section('receipt', 'Customer receipt vouchers', 'vouchers', part('receipt').map(voucherRow)),
      section('payment', 'Customer payment vouchers', 'vouchers', part('payment').map(voucherRow)),
    ].filter((one) => one.rows.length).concat({ key: 'summary', title: 'Summary', table: 'summary', rows: summary, footer: [{ ...summaryRow('Net balance', all), bold: true, owed: true }] }),
  };
}

// ---------- Customer and supplier account statement ----------
export async function customerSupplierStatement(books, customer, supplier, { branches, from, to, dateType, sort, currency, includeOpening }) {
  const byDocument = dateType === 'Invoice date';
  const accounts = [customer.account, supplier.account];
  const posted = await linesOf(books, accounts, { branches, to, currency });
  const listed = (byDocument ? await linesOf(books, accounts, { branches, from, to, currency, dates: 'documentDate' }) : posted.filter((line) => line.date >= from)).filter((line) => line.kind !== 'opening');
  const before = posted.filter((line) => isBroughtForward(line, from));
  const sideOf = (line) => (line.account.equals(customer.account) ? 'customer' : 'supplier');
  const marked = listed.map((line) => ({ ...line, party: sideOf(line) === 'customer' ? 'Customer' : 'Supplier' }));
  if (sort === 'Descending') marked.reverse();
  const find = (part, side) => marked.filter((line) => partOf(line) === part && (!side || sideOf(line) === side));

  const summary = [
    ...(includeOpening ? [{ ...summaryRow('Opening balance B/F', before), owed: true }] : []),
    summaryRow('Add: customer sales', find('sale', 'customer')),
    summaryRow('Less: supplier sales', find('sale', 'supplier'), -1),
    summaryRow('Less: customer refunds', find('refund', 'customer'), -1),
    summaryRow('Add: supplier refunds', find('refund', 'supplier')),
    summaryRow('Add: journal voucher debits', debits(find('journal'))),
    summaryRow('Less: journal voucher credits', credits(find('journal')), -1),
    summaryRow('Less: customer receipts', find('receipt', 'customer'), -1),
    summaryRow('Add: customer payments', find('payment', 'customer')),
    summaryRow('Add: supplier payments', find('payment', 'supplier')),
    summaryRow('Less: supplier receipts', find('receipt', 'supplier'), -1),
  ];
  // The closing balance always follows the adjustment dates, so by invoice date the rows may not add up to it.
  const counted = includeOpening ? posted : posted.filter((line) => !isBroughtForward(line, from));
  const closing = total(counted, net);
  const different = closing - total(listed, net) - (includeOpening ? total(before, net) : 0);
  if (different) summary.push({ _id: 'different', label: 'Dated differently: in the period by one date but not the other', amount: different, owed: true });
  const closingOf = (side) => ({ _id: side, label: side === 'customer' ? `As customer: ${customer.name}` : `As supplier: ${supplier.name}`, amount: total(counted.filter((line) => sideOf(line) === side), net), owed: true });

  const bookings = (key, title, sign) => section(key, title, 'bookings', find(key).map((line) => bookingRow(line, sign * (sideOf(line) === 'customer' ? 1 : -1))));
  const vouchers = (key, title, side) => section(side ? `${key}-${side}` : key, title, 'vouchers', find(key, side).map(voucherRow));
  return {
    subtitle: `Customer ${customer.name} (${customer.code}), supplier ${supplier.name} (${supplier.code})`,
    note: [!includeOpening && 'Movement only, without the opening balance.', byDocument && `Listed by invoice date. The net balance follows the adjustment dates up to ${dateText(to)}, like the ledger.`].filter(Boolean).join(' '),
    sections: [
      // A sale of the customer and one of the supplier work against each other, so a table never adds them up.
      ...['sale', 'refund'].map((key) => withTwoTotals(bookings(key, key === 'sale' ? 'Sale invoices' : 'Refund invoices', key === 'sale' ? 1 : -1))),
      vouchers('journal', 'Journal vouchers'),
      vouchers('receipt', 'Customer receipt vouchers', 'customer'),
      vouchers('payment', 'Customer payment vouchers', 'customer'),
      vouchers('payment', 'Supplier payment vouchers', 'supplier'),
      vouchers('receipt', 'Supplier receipt vouchers', 'supplier'),
    ].filter((one) => one.rows.length).concat({
      key: 'summary', title: 'Summary', table: 'summary', rows: summary,
      footer: [{ _id: 'net', label: 'Net balance', bold: true, owed: true, amount: closing }, closingOf('customer'), closingOf('supplier')],
    }),
  };
}
function withTwoTotals(one) {
  const footer = ['Customer', 'Supplier'].map((party) => ({ _id: `${one.key}-${party}`, bold: true, isTotal: true, party, amount: total(one.rows.filter((row) => row.party === party), (row) => row.amount) }));
  return { ...one, footer: footer.filter((row) => one.rows.some((line) => line.party === row.party)) };
}

