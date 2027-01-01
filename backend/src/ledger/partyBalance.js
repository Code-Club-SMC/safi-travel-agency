// What a party owes, read from the ledger, for its page and for the lists that choose accounts.
import { Invoice } from '../models/Invoice.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { PartyOpening } from '../models/PartyOpening.js';
import { Receipt } from '../models/Receipt.js';
import { Refund } from '../models/Refund.js';
import { Voucher } from '../models/Voucher.js';

// The balance of accounts in each branch, in company currency and in the account's own: [{ account, branch, balance, foreign }].
// Above zero they owe us, and below zero we owe them.
export async function balancesByBranch(accounts, filter = {}, session = null) {
  const rows = await JournalEntry.aggregate([
    { $match: { ...filter, 'lines.account': { $in: accounts } } },
    { $unwind: '$lines' },
    { $match: { 'lines.account': { $in: accounts } } },
    { $group: {
      _id: { account: '$lines.account', branch: '$branch' },
      balance: { $sum: { $subtract: ['$lines.debit', '$lines.credit'] } },
      foreign: { $sum: { $cond: [{ $gt: ['$lines.debit', 0] }, { $ifNull: ['$lines.foreignAmount', 0] }, { $multiply: [-1, { $ifNull: ['$lines.foreignAmount', 0] }] }] } },
    } },
    { $sort: { _id: 1 } },
  ]).session(session);
  return rows.map(({ _id, balance, foreign }) => ({ ..._id, balance, foreign }));
}

// The latest documents that still count on an account, one row for each document and branch.
// shortcut: at most 100 documents on the page of a party, the full list is in the ledger report
export async function documentsOf(account) {
  const reversed = await JournalEntry.distinct('reverses', { 'lines.account': account, reverses: { $ne: null } });
  const entries = await JournalEntry.find({ 'lines.account': account, reverses: null, _id: { $nin: reversed } }).sort('-date -number').limit(100).lean();
  const ids = entries.map((entry) => entry.document);
  const [vouchers, receipts, openings, invoices, refunds] = await Promise.all([
    Voucher.find({ _id: { $in: ids }, locked: true }).distinct('_id'),
    Receipt.find({ _id: { $in: ids }, locked: true }).distinct('_id'),
    PartyOpening.find({ _id: { $in: ids }, locked: true }).distinct('_id'),
    Invoice.find({ _id: { $in: ids }, locked: true }).distinct('_id'),
    Refund.find({ _id: { $in: ids }, locked: true }).distinct('_id'),
  ]);
  const locked = new Set([...vouchers, ...receipts, ...openings, ...invoices, ...refunds].map(String));
  return entries.map((entry) => {
    const lines = entry.lines.filter((line) => line.account.equals(account));
    return {
      _id: entry._id, date: entry.date, documentDate: entry.documentDate, number: entry.documentNumber, typeName: entry.typeName, kind: entry.kind, document: entry.document, branch: entry.branch,
      description: lines.map((line) => line.description).filter(Boolean).join('; '),
      amount: lines.reduce((total, line) => total + line.debit - line.credit, 0),
      foreign: lines.reduce((total, line) => total + (line.debit ? 1 : -1) * (line.foreignAmount ?? 0), 0),
      locked: locked.has(String(entry.document)),
    };
  });
}
