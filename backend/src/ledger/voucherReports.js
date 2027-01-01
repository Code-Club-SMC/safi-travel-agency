// The reports that list vouchers and receipts, the cash and bank book, and the bank reconciliation.
import { dateText } from '../lib/dates.js';
import { showIn } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Currency, VoucherType } from '../models/lists.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { OpeningCheque } from '../models/OpeningCheque.js';
import { ledgerLines, net } from './balances.js';
import { groupBy, total } from './partyReports.js';
import { withVoucherDetails } from './reports.js';

const VOUCHER_KINDS = ['receipt', 'journal', 'closing', 'settlement', 'allocation'];
const totalRow = (rows, more = {}) => ({ _id: 'total', bold: true, description: 'Total', debit: total(rows, (row) => row.debit), credit: total(rows, (row) => row.credit), ...more });

// Every line of the posted vouchers in a period, with its account. A filter by account keeps whole vouchers, so their debits still equal their credits.
async function voucherLines(books, { branches, from, to, currency, account, kinds = VOUCHER_KINDS }, belongs) {
  const lines = (await withVoucherDetails(await ledgerLines({ company: books.company, branches, kinds, from, to, currency }))).map((line, index) => ({ ...line, index })).filter(belongs);
  const touching = account && new Set(lines.filter((line) => String(line.account) === account).map((line) => String(line._id)));
  const kept = account ? lines.filter((line) => touching.has(String(line._id))) : lines;
  const accounts = new Map((await Account.find({ company: books.company }).select('code title').lean()).map((one) => [String(one._id), one]));
  return kept.map((line) => {
    const { code, title } = accounts.get(String(line.account));
    return {
      _id: `${line._id}-${line.index}`, account: line.account, date: line.date, number: line.documentNumber, document: line.document, kind: line.kind, type: line.typeName, accountCode: code, accountTitle: title,
      chequeNumber: line.chequeNumber, reference: line.reference, description: line.description, debit: line.debit, credit: line.credit,
    };
  });
}

// ---------- All vouchers, and by cheque status ----------
// An allocation has no voucher of its own, so its entries go by the name of their type.
async function ofTypes(books, ids) {
  const wanted = ids.filter(Boolean);
  if (!wanted.length) return () => true;
  const names = await VoucherType.find({ _id: { $in: wanted }, company: books.company }).distinct('title');
  return (line) => (line.voucherType ? wanted.includes(String(line.voucherType)) : names.includes(line.typeName));
}
export async function allVouchers(books, input) {
  const rows = await voucherLines(books, input, await ofTypes(books, [input.voucherType, input.allocationVoucherType]));
  return { rows, footer: rows.length ? [totalRow(rows)] : [] };
}
export async function vouchersByChequeStatus(books, input) {
  const isType = await ofTypes(books, [input.voucherType]);
  const rows = await voucherLines(books, input, (line) => line.chequeStatus === input.chequeStatus && isType(line));
  return { rows: rows.map((row, index) => ({ ...row, no: index + 1 })), footer: rows.length ? [totalRow(rows)] : [], subtitle: `Cheque status: ${input.chequeStatus}` };
}

// ---------- Receipts and payments of customers ----------
// `accounts` are those of the customers that the user may see. Bounced ones appear with their reversal, each on its own date.
async function customerLines(books, accounts, { purpose, number, ...input }) {
  const isOwn = new Set(accounts.map(String));
  const wanted = number.toLowerCase();
  const lines = await voucherLines(books, { ...input, kinds: ['receipt'] }, (line) => line.purpose === purpose && line.documentNumber.toLowerCase().includes(wanted));
  const seen = new Set(lines.filter((line) => isOwn.has(String(line.account))).map((line) => String(line.document)));
  return lines.filter((line) => seen.has(String(line.document))).map((line) => ({ ...line, isCustomer: isOwn.has(String(line.account)) }));
}
export async function customerMoneyStatement(books, accounts, input) {
  const rows = await customerLines(books, accounts, input);
  return { rows, footer: rows.length ? [totalRow(rows)] : [] };
}
// Customers in one table, and where their money went or came from in another. Both have the same total.
export async function customerMoneySummary(books, accounts, input) {
  const lines = await customerLines(books, accounts, input);
  const sign = input.purpose === 'customer-receipt' ? 1 : -1;
  const table = (key, title, list, tableSign) => {
    const rows = [...groupBy(list, (line) => String(line.account))].map(([id, own]) => ({ _id: id, accountCode: own[0].accountCode, accountTitle: own[0].accountTitle, amount: tableSign * total(own, net) })).filter((row) => row.amount).sort((a, b) => a.accountCode.localeCompare(b.accountCode));
    return { key, title, rows, footer: [{ _id: `${key}-total`, bold: true, accountTitle: 'Total', amount: total(rows, (row) => row.amount) }] };
  };
  return { sections: [
    table('customers', 'Customers', lines.filter((line) => line.isCustomer), -sign),
    table('money', 'Cash, bank, and discounts or tax', lines.filter((line) => !line.isCustomer), sign),
  ].filter((one) => one.rows.length) };
}

// ---------- Cash and bank book ----------
// Adds the other accounts of its entry to every row, signed so that they add up to the row.
export async function withOtherAccounts(rows, account) {
  const entries = await JournalEntry.find({ _id: { $in: rows.map((row) => row.entry).filter(Boolean) } }).select('lines').lean();
  const accounts = new Map((await Account.find({ _id: { $in: entries.flatMap((entry) => entry.lines.map((line) => line.account)) } }).select('code title').lean()).map((one) => [String(one._id), one]));
  const byId = new Map(entries.map((entry) => [String(entry._id), entry]));
  const listed = new Set();
  return rows.map((row) => {
    const entry = byId.get(row.entry);
    if (!entry || listed.has(row.entry)) return row; // an entry with several lines on this account lists the others once
    listed.add(row.entry);
    const others = groupBy(entry.lines.filter((line) => !line.account.equals(account)), (line) => String(line.account));
    const sign = total(entry.lines.filter((line) => line.account.equals(account)), net) > 0 ? -1 : 1;
    return { ...row, others: [...others].map(([id, lines]) => ({ ...accounts.get(id), amount: sign * total(lines, net) })) };
  });
}

// ---------- Bank reconciliation ----------
// Our record - receipts that the bank has not cleared + payments that it has not cleared = the bank statement.
export async function bankReconciliation(books, account, { branches, to, currency, chequeStatus }) {
  const isForeign = account.currency !== (await Account.findById(books.accounts.cash).select('currency').lean()).currency;
  const lines = await withVoucherDetails(await ledgerLines({ company: books.company, branches, accounts: [account._id], to, currency }));
  const foreignNet = (line) => (line.debit ? 1 : -1) * (line.foreignAmount ?? 0);

  // A receipt that was corrected or cancelled counts once, for what is in force at the end of that day.
  const documents = [...groupBy(lines.filter((line) => line.kind === 'receipt' && line.moneyAccount), (line) => String(line.document)).values()].map((own) => {
    const last = own.filter((line) => !line.reverses).at(-1);
    // Money that needs nobody to see it is on the statement on the day of the entry in force. An account that the receipt has since left never had it.
    const [day, isByHand] = account._id.equals(last.moneyAccount) ? [last.clearedOn, last.statusByHand] : account._id.equals(last.targetAccount) ? [last.targetClearedOn, last.targetStatusByHand] : ['', true];
    const clearedOn = day && !isByHand ? last.date : day;
    return { ...last, balance: total(own, net), foreign: total(own, foreignNet), clearedOn };
  });
  const waiting = documents.filter(({ balance, clearedOn }) => balance && (!clearedOn || clearedOn > to)).map((line) => ({
    _id: String(line.document), branch: line.branch, date: line.documentDate, number: line.documentNumber, document: line.document, kind: line.kind, chequeNumber: line.chequeNumber,
    chequeStatus: line.clearedOn ? `Cleared on ${dateText(line.clearedOn)}` : ['Processing', 'In transit'].includes(line.chequeStatus) ? line.chequeStatus : 'Processing', isTransit: line.chequeStatus === 'In transit',
    description: line.description, remarks: line.remarks, balance: line.balance, foreign: line.foreign,
  }));
  // Cheques from before go-live are inside the opening balance of the bank. shortcut: only for accounts in company currency, at the rate of one.
  const old = to < books.goLive ? [] : await OpeningCheque.find({ company: books.company, account: account._id, branch: { $in: branches } }).sort('date').lean();
  const rate = { Branch: 'branchRate', GOC: 'groupRate' }[currency];
  const openingRates = old.length && rate ? await JournalEntry.findOne({ company: books.company, kind: 'opening', 'lines.account': account._id }).select('branchRate groupRate').lean() : null;
  waiting.push(...old.filter((cheque) => !cheque.statusDate || cheque.statusDate > to || ['Processing', 'In transit'].includes(cheque.status)).map((cheque) => {
    const amount = openingRates ? showIn(cheque.amount, openingRates[rate]) : cheque.amount;
    return { _id: String(cheque._id), branch: cheque.branch, date: cheque.date, number: '', chequeNumber: cheque.number, chequeStatus: cheque.statusDate ? `${cheque.status} on ${dateText(cheque.statusDate)}` : cheque.status, isTransit: cheque.status === 'In transit', description: 'From before go-live', remarks: cheque.description, balance: cheque.out ? -amount : amount, foreign: 0 };
  }));

  const [receipts, payments] = [waiting.filter((row) => row.balance > 0), waiting.filter((row) => row.balance < 0)];
  const amounts = (list, sign) => ({ amount: sign * total(list, (row) => row.balance), foreign: sign * total(list, (row) => row.foreign) });
  const record = { amount: total(lines, net), foreign: total(lines, foreignNet) };
  const [uncleared, unpaid] = [amounts(receipts, 1), amounts(payments, -1)];
  const isShown = (row) => !chequeStatus || (chequeStatus === 'In transit') === row.isTransit;
  const table = (key, title, list, sign) => {
    const rows = list.filter(isShown).map((row) => ({ ...row, amount: sign * row.balance, foreign: sign * row.foreign }));
    return { key, title, table: 'cheques', rows, footer: [{ _id: `${key}-total`, bold: true, isTotal: true, description: 'Total', amount: total(rows, (row) => row.amount), foreign: total(rows, (row) => row.foreign) }] };
  };
  const line = (label, figures, more) => ({ _id: label, label, ...figures, ...more });
  return {
    subtitle: `${account.title} (${account.code})`,
    note: chequeStatus ? `Only cheques that are ${chequeStatus.toLowerCase()} are listed. The figures at the top count all of them.` : '',
    ...(isForeign && { currency: account.currency, precision: (await Currency.findOne({ code: account.currency }).select('precision').lean()).precision }),
    sections: [
      {
        key: 'summary', title: `As at ${dateText(to)}`, table: 'summary',
        rows: [line('Balance as per our record', record), line('Less: receipts that the bank has not cleared', uncleared), line('Add: payments that the bank has not cleared', unpaid)],
        footer: [line('Balance as per bank statement', { amount: record.amount - uncleared.amount + unpaid.amount, foreign: record.foreign - uncleared.foreign + unpaid.foreign }, { bold: true })],
      },
      table('receipts', 'Cheques and cards not cleared: receipts', receipts, 1),
      table('payments', 'Cheques issued but not presented: payments', payments, -1),
    ],
  };
}
