// What a receipt does to the ledger. Each function runs inside the caller's transaction.
import { recordChange } from '../lib/audit.js';
import { dateText, today } from '../lib/dates.js';
import { AppError, fieldError } from '../lib/errors.js';
import { convert, foreignText, moneyText, rateBetween, rateText, share } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Branch } from '../models/Branch.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { CostCentre, Currency, VoucherType } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { Receipt } from '../models/Receipt.js';
import { BookingCategory } from '../models/sharedLists.js';
import { allocate, allocationsOf, changeDay, closedDay, fitAllocations, lastRelease, openItems, release } from './allocations.js';
import { dailyBalances } from './moneyCheck.js';
import { liveEntries, postDocument, reverseEntries, whyClosed } from './posting.js';
import { PURPOSES } from './purposes.js';

const refuse = (message, status = 422) => { throw new AppError(status, message); };
const total = (list, value) => list.reduce((sum, item) => sum + value(item), 0);
const sameItem = (one, other) => String(one.document) === String(other.document) && String(one.branch) === String(other.branch);

// ---------- The entry ----------
async function accountOf(session, id) {
  const account = await Account.findById(id).session(session);
  return { account, id: account._id, currency: account.currency, precision: (await Currency.findOne({ code: account.currency }).session(session)).precision };
}
const line = (account, balance, description, more) => ({ account, debit: Math.max(0, balance), credit: Math.max(0, -balance), description, ...more });

// Money leaves a foreign account at the average rate of what is in it on that day.
async function averageOf(session, receipt, from) {
  const days = await dailyBalances(session, from.id);
  const held = days.filter((day) => day.date <= receipt.adjustmentDate).at(-1) ?? { balance: 0, foreign: 0 };
  if (receipt.foreignAmount > held.foreign) {
    const message = `${from.account.title} holds ${from.currency} ${moneyText(held.foreign, from.precision)} on ${dateText(receipt.adjustmentDate)}. Enter a smaller amount, or the money that came in first.`;
    throw fieldError('foreignAmount', message);
  }
  const last = days.at(-1);
  return last.foreign === receipt.foreignAmount ? last.balance : share(held.balance, receipt.foreignAmount, held.foreign);
}

// The entries of a receipt: one, or one in each branch of a transfer between branches.
async function entriesOf(session, request, books, receipt, company) {
  const branchOf = (id) => request.branches.find((branch) => branch._id.equals(id)) ?? refuse('A branch of this receipt is not assigned to you, or is switched off. Ask your administrator if you need it.');
  const [money, target] = [await accountOf(session, receipt.account), await accountOf(session, receipt.target)];
  const isForeign = (one) => one.currency !== company;
  const text = receipt.remarks || defaultText(receipt, request);
  const own = { branch: branchOf(receipt.branch), branchRate: receipt.branchRate, groupRate: receipt.groupRate };
  const sign = receipt.out ? 1 : -1; // of the other side: money out debits it
  const worth = (one, amount = receipt.amount) => (isForeign(one) ? { foreignAmount: receipt.foreignAmount, rate: rateFor(receipt, amount, one.precision) } : {});

  const paid = receipt.out && isForeign(money) ? await averageOf(session, receipt, money) : receipt.amount;
  // Both accounts of a transfer in one foreign currency: the money keeps its value.
  if (receipt.purpose === 'transfer' && isForeign(money) && isForeign(target)) receipt.amount = paid;
  const moneyLines = [
    line(money.id, -sign * paid, text, worth(money, paid)),
    ...(paid === receipt.amount ? [] : [line(books.accounts.exchangeDifference, paid - receipt.amount, `Exchange difference of ${receipt.number}`)]),
  ];
  const targetLine = line(target.id, sign * receipt.amount, text, { ...worth(target), costCentre: receipt.costCentre });

  if (receipt.targetBranch && !receipt.targetBranch.equals(receipt.branch)) {
    const there = branchOf(receipt.targetBranch);
    const settle = (other, balance) => line(other.settlementAccount, balance, `Settlement with ${other.name}`);
    return [
      { ...own, otherBranch: there._id, lines: [settle(there, receipt.amount), ...moneyLines] },
      { branch: there, otherBranch: own.branch._id, groupRate: receipt.groupRate, ...(there.currency === own.branch.currency && { branchRate: receipt.branchRate }), lines: [targetLine, settle(own.branch, -receipt.amount)] },
    ];
  }
  const adjustments = receipt.rows.filter((row) => row.adjustment).flatMap(({ adjustment, adjustmentKind }) => {
    const amount = isForeign(target) ? convert(adjustment, receipt.rate, target.precision) : adjustment;
    const account = adjustmentKind === 'Tax held back' ? books.accounts.withholdingTax : receipt.discountAccount ?? books.accounts.discountGiven;
    return [line(account, -sign * amount, `${adjustmentKind} on ${receipt.number}`), line(target.id, sign * amount, adjustmentKind, { adjustment: true, ...(isForeign(target) && { foreignAmount: adjustment, rate: receipt.rate }) })];
  });
  return [{ ...own, lines: [targetLine, ...moneyLines, ...adjustments] }];
}
// The rate that was typed, or the average that money was worth.
const rateFor = ({ foreignAmount, rate, amount }, worth, precision) => (rate && worth === amount && convert(foreignAmount, rate, precision) === worth ? rate : rateBetween(worth, foreignAmount, precision));
function defaultText({ purpose, printName, targetBranch, branch }, request) {
  const nameOf = (id) => request.branches.find((one) => one._id.equals(id))?.name;
  if (purpose === 'transfer') return targetBranch && !targetBranch.equals(branch) ? `Transfer from ${nameOf(branch)} to ${nameOf(targetBranch)}` : 'Transfer between our accounts';
  return [PURPOSES[purpose].title, printName].filter(Boolean).join(', ');
}

// ---------- Posting, correcting and taking back ----------
async function post(session, request, books, receipt, reason) {
  const type = await VoucherType.findById(receipt.type).session(session);
  receipt.postings += 1;
  receipt.state = 'posted';
  return postDocument(session, request, books, {
    kind: 'receipt', typeName: type.title, document: receipt._id, documentNumber: receipt.number, documentDate: receipt.date, date: receipt.adjustmentDate, version: receipt.postings, reason,
    entries: await entriesOf(session, request, books, receipt, request.branch.company.currency),
  });
}

// Cash is never on a bank statement. Cheques and cards wait until someone sees them on it, and anything else is there on its own day.
// A correction keeps that day, also when its entry has to move to a later one: the bank statement did not change.
async function setCleared(session, books, receipt) {
  const [account, target] = [await Account.findById(receipt.account).session(session), await Account.findById(receipt.target).session(session)];
  const isBank = (one) => one.path.some((id) => id.equals(books.accounts.bank));
  const waits = Boolean(receipt.chequeNumber) || ['POS', 'Credit card'].includes(receipt.mode);
  if (!isBank(account)) Object.assign(receipt, { chequeStatus: '', clearedOn: '', statusByHand: false });
  else if (!receipt.statusByHand) Object.assign(receipt, waits ? { chequeStatus: 'Processing', clearedOn: '' } : { chequeStatus: 'Cleared', clearedOn: await firstDayAt(session, receipt, account._id) });
  else if (receipt.chequeStatus === 'Cleared') receipt.clearedOn ||= await firstDayAt(session, receipt, account._id);
  if (receipt.purpose !== 'transfer') return;
  if (!isBank(target)) Object.assign(receipt, { targetClearedOn: '', targetStatusByHand: false });
  else if (!receipt.targetStatusByHand) receipt.targetClearedOn = waits ? '' : await firstDayAt(session, receipt, target._id);
}
// The first day that the receipt counted on one of our accounts. After a correction in a closed month its entry has a later date,
// but the bank had the money before that. An entry that was cancelled on its own day never counted.
export async function firstDayAt(session, receipt, account) {
  const entries = await JournalEntry.find({ document: receipt._id, 'lines.account': account }).select('date reverses').session(session).lean();
  const cancelledOn = new Map(entries.filter((entry) => entry.reverses).map((entry) => [String(entry.reverses), entry.date]));
  const days = entries.filter((entry) => !entry.reverses && cancelledOn.get(String(entry._id)) !== entry.date).map((entry) => entry.date);
  return [...days, receipt.adjustmentDate].sort()[0];
}

export async function postReceipt(session, request, books, receipt, reason = '') {
  await setCleared(session, books, receipt);
  const saved = await post(session, request, books, receipt, reason);
  await checkRefund(session, receipt, reason);
  for (const row of receipt.rows) await settle(session, request, books, receipt, row, reason);
  await settleSale(session, request, books, receipt, reason);
  return saved;
}

// Money that was taken at a sale settles that invoice, as far as both are open. While the invoice is a draft it stays on account.
export async function settleSale(session, request, books, receipt, reason = '') {
  if (!receipt.invoice || receipt.state !== 'posted') return;
  const items = await openItems({ accounts: [receipt.target], session });
  const find = (document, side) => items.find((item) => item.document.equals(document) && item.side === side);
  const [owed, used] = [find(receipt.invoice, 'debit'), find(receipt._id, 'credit')];
  if (!owed || !used) return;
  const at = ({ document, branch }) => ({ document, branch });
  await allocate(session, request, books, { account: receipt.target, debit: at(owed), credit: at(used), amount: Math.min(owed.open, used.open), reason });
}

// Joins the receipt, and the older credits that the row asks for, to one document.
async function settle(session, request, books, receipt, { document, branch, amount, adjustment, credit }, reason, day = '') {
  const owed = { document, branch };
  const sides = (used) => (receipt.out ? { debit: used, credit: owed } : { debit: owed, credit: used });
  const base = { account: receipt.target, reason };
  if (amount + adjustment) await allocate(session, request, books, { ...base, ...sides({ document: receipt._id, branch: receipt.branch }), amount: amount + adjustment, adjustment, from: day });
  let left = credit;
  if (!left) return;
  const side = receipt.out ? 'debit' : 'credit';
  const credits = (await openItems({ accounts: [receipt.target], branches: request.branches.map((one) => one._id), session })).filter((item) => item.side === side && item.open && !item.document.equals(receipt._id));
  for (const item of credits) {
    const part = Math.min(left, item.open);
    if (part) await allocate(session, request, books, { ...base, ...sides({ document: item.document, branch: item.branch }), amount: part, from: day });
    left -= part;
  }
  if (left) throw fieldError('rows', 'There is less unused credit than you entered. Reload the invoices and choose again.');
}

// Money back to a customer is at most what we owe them, on its own day and on every later one. More than that needs a reason.
async function checkRefund(session, receipt, reason) {
  if (receipt.purpose !== 'customer-payment' || reason) return;
  const key = receipt.currency && (await accountOf(session, receipt.target)).currency === receipt.currency ? 'foreign' : 'balance';
  const most = Math.max(...(await dailyBalances(session, receipt.target)).filter((day) => day.date >= receipt.adjustmentDate).map((day) => day[key]));
  if (most > 0) throw fieldError('reason', `This is more than we owe this customer: they would owe us ${moneyText(most)}. Correct the amount, or write the reason here.`);
}

// The parts of a receipt that its ledger entries hold. When none of them changed, nothing is posted again.
export function postedContent(receipt) {
  const { date, adjustmentDate, account, target, targetBranch, currency, foreignAmount, rate, amount, costCentre, remarks, printName, branchRate, groupRate, discountAccount } = receipt;
  const adjustments = receipt.rows.filter((row) => row.adjustment).map((row) => [row.adjustment, row.adjustmentKind]);
  return JSON.stringify([date, adjustmentDate, account, target, targetBranch, currency, foreignAmount, currency ? rate : null, currency ? null : amount, costCentre, remarks || printName, branchRate, groupRate, discountAccount, adjustments].map(String));
}

// Reverses the posted version and posts the corrected one, then brings the allocations in line. `rows` is null when the
// user did not touch them, and then the newest ones are reduced if the amount no longer covers them.
export async function correctReceipt(session, request, books, receipt, { reason, rows, isChanged }) {
  const saved = [];
  const wanted = rows ?? [];
  const settledBy = (allocation) => (receipt.out ? allocation.credit : allocation.debit);
  const before = await receiptAllocations(session, receipt);
  const from = await (isChanged ? changeDay : closedDay)(session, books, receipt._id);
  // One document may have been settled in several steps, and its row holds them all. The older ones stay as they are: what a row
  // has less comes off the newest ones, which keep their day, and what it has more is added.
  const dropped = [];
  const again = [];
  const extra = wanted.map((row) => ({ ...row }));
  for (const one of rows ? before : []) {
    const row = extra.find((item) => sameItem(item, settledBy(one)));
    const amount = Math.min(one.amount - one.adjustment, row?.amount ?? 0);
    const adjustment = Math.min(one.adjustment, row?.adjustment ?? 0);
    if (row) Object.assign(row, { amount: row.amount - amount, adjustment: row.adjustment - adjustment });
    if (amount + adjustment === one.amount && adjustment === one.adjustment) continue;
    dropped.push(one);
    if (row) again.push([{ ...row, amount, adjustment, credit: 0 }, [one.date, from].sort().at(-1)]);
  }
  for (const one of dropped) await release(session, request, books, one, { reason, from });
  if (isChanged) {
    const entries = await liveEntries(session, receipt._id);
    const { saved: mirrors, date } = await reverseEntries(session, request, books, entries, reason, from);
    if (date !== entries[0].date && receipt.adjustmentDate < date) receipt.adjustmentDate = date;
    await setCleared(session, books, receipt);
    saved.push(...mirrors, ...await post(session, request, books, receipt, reason));
    await checkRefund(session, receipt, reason);
    await fitAllocations(session, request, books, receipt._id, reason);
  } else await setCleared(session, books, receipt);
  for (const [row, day] of again) await settle(session, request, books, receipt, row, reason, day);
  // A discount or tax is part of the receipt, so it settles as early as it can. Money counts from the day it is added.
  for (const row of extra) {
    await settle(session, request, books, receipt, { ...row, amount: 0, credit: 0 }, reason);
    await settle(session, request, books, receipt, { ...row, adjustment: 0 }, reason, today());
  }
  return saved;
}
export const receiptAllocations = async (session, receipt) => (await allocationsOf(session, receipt._id)).filter((one) => one.account.equals(receipt.target) || !receipt.party);

// Takes the entries back. A bounce counts from the day the bank returned the cheque, and never moves by itself to another day.
export async function reverseReceipt(session, request, books, receipt, reason, bouncedOn = '') {
  const entries = await liveEntries(session, receipt._id);
  if (bouncedOn) {
    const closed = await whyClosed(session, books, 'receipt', bouncedOn, entries.flatMap((entry) => entry.lines.map((one) => one.account)));
    if (closed) throw fieldError('date', closed);
    const released = await lastRelease(session, [receipt._id]);
    if (bouncedOn < released) throw fieldError('date', `${receipt.number} still settled another document until ${dateText(released)}. Choose that day or a later one.`);
  }
  // It keeps what it settled, so that as a draft it can be posted again.
  receipt.rows = (await rowsOf(session, receipt)).filter((row) => !receipt.invoice || String(row.document) !== String(receipt.invoice)); // its own sale is settled again by itself
  const { saved } = await reverseEntries(session, request, books, entries, reason, bouncedOn || await changeDay(session, books, receipt._id));
  await fitAllocations(session, request, books, receipt._id, reason);
  return saved;
}

// What a receipt settles now, as rows of its form.
export async function rowsOf(session, receipt) {
  if (receipt.state !== 'posted') return receipt.rows;
  const kindOf = (item) => receipt.rows.find((row) => row.adjustment && sameItem(row, item))?.adjustmentKind ?? '';
  const rows = [];
  for (const one of await receiptAllocations(session, receipt)) {
    const item = receipt.out ? one.credit : one.debit;
    let row = rows.find((other) => sameItem(other, item));
    if (!row) rows.push(row = { document: item.document, branch: item.branch, number: item.number, amount: 0, adjustment: 0, adjustmentKind: '', credit: 0 });
    row.amount += one.amount - one.adjustment;
    row.adjustment += one.adjustment;
    if (one.adjustment) row.adjustmentKind = kindOf(item);
  }
  return rows;
}

// ---------- History ----------
const STATES = { draft: 'Draft', posted: 'Posted', bounced: 'Bounced', deleted: 'Deleted' };
async function receiptText(session, receipt) {
  const name = async (model, id, show) => { const found = id && await model.findById(id).session(session); return found ? show(found) : ''; };
  const label = (account) => `${account.code} ${account.title}`;
  const account = await accountOf(session, receipt.account);
  const target = await accountOf(session, receipt.target);
  const foreign = receipt.currency && [account, target].find((one) => one.currency === receipt.currency);
  const isTransfer = receipt.purpose === 'transfer';
  return {
    Purpose: PURPOSES[receipt.purpose].title,
    'Voucher type': await name(VoucherType, receipt.type, (type) => type.title),
    Status: STATES[receipt.state],
    Locked: receipt.locked ? 'Yes' : 'No',
    Date: dateText(receipt.date),
    'Adjustment date': dateText(receipt.adjustmentDate),
    'Payment mode': receipt.mode,
    [isTransfer ? 'From account' : 'Account']: label(account.account),
    [isTransfer ? 'To account' : receipt.out ? 'Paid to' : 'Received from']: await name(Party, receipt.party, (party) => party.name) || label(target.account),
    'To branch': await name(Branch, receipt.targetBranch, (branch) => branch.name),
    Amount: moneyText(receipt.amount),
    'Original amount': foreign ? (receipt.rate ? foreignText(receipt, receipt.currency, foreign.precision) : `${receipt.currency} ${moneyText(receipt.foreignAmount, foreign.precision)}`) : '',
    'Discount and tax': receipt.rows.filter((row) => row.adjustment).map((row) => `${row.adjustmentKind} ${moneyText(row.adjustment, target.precision)}`).join('; '),
    'Discount account': await name(Account, receipt.discountAccount, label),
    'Cheque number': receipt.chequeNumber,
    'Cheque status': receipt.chequeStatus,
    'Cleared on': dateText(receipt.clearedOn),
    'Cleared on, second account': dateText(receipt.targetClearedOn),
    'Bounced on': dateText(receipt.bouncedOn),
    'Print name': receipt.printName,
    'Reference no.': receipt.reference,
    'Booking category': await name(BookingCategory, receipt.bookingCategory, (one) => one.name),
    'Cost centre': await name(CostCentre, receipt.costCentre, (one) => `${one.code} ${one.title}`),
    'Branch exchange rate': rateText(receipt.branchRate),
    'Group exchange rate': rateText(receipt.groupRate),
    Remarks: receipt.remarks,
  };
}

// Runs `work` on a receipt, saves it, and records what changed in the same transaction. `work` returns the ledger entries it made.
export async function changeReceipt(session, request, receipt, { action, reason = '' }, work) {
  const before = receipt.isNew ? null : await receiptText(session, receipt);
  const saved = await work() || [];
  await receipt.save({ session });
  await recordChange(session, request, {
    module: PURPOSES[receipt.purpose].title, reference: receipt.number, document: receipt._id, action, before, after: await receiptText(session, receipt), reason,
    branch: request.assignedBranches.find((branch) => branch._id.equals(receipt.branch)),
    ...(saved.length && { version: receipt.postings, entries: saved.map((entry) => entry.number) }),
  });
  return saved;
}

export const draftsWith = (session, account) => Receipt.findOne({ state: 'draft', $or: [{ account }, { target: account }, { discountAccount: account }] }).session(session);
