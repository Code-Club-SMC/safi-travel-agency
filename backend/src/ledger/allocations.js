// Which receipt settles which invoice. Section 8 of ACCOUNTING.md has the rules.
// An item is the net amount of one document, in one branch, on the account of one party. It is always added up from the
// ledger, and what is open on it is that amount less the allocations in force. Neither is ever stored.
import { recordChange } from '../lib/audit.js';
import { dateText, today } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import { moneyText, rateBetween, share } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Allocation } from '../models/Allocation.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { Currency, VoucherType } from '../models/lists.js';
import { nextNumber } from './books.js';
import { liveEntries, movedDate, postDocument, reverseEntries, whyClosed } from './posting.js';

const FOREVER = '9999-12-31';
const refuse = (message, status = 422) => { throw new AppError(status, message); };
const keyOf = ({ account, document, branch }) => `${account} ${document} ${branch}`;
const latest = (...dates) => dates.sort().at(-1);
const touches = (document) => ({ $or: [{ 'debit.document': document }, { 'credit.document': document }] });

// The open items of some accounts as at the end of `to`, oldest first: { account, document, branch, number, typeName, kind, date, documentDate,
// side: 'debit' or 'credit', original, open, originalCompany, openCompany, branchRate, groupRate }. `date` is the first day it can be settled from. `original` and `open` are in the currency of the account.
// `settled` keeps the items with nothing left open.
export async function openItems({ accounts, branches, to = FOREVER, settled = false, session = null }) {
  const groups = await JournalEntry.aggregate([
    { $match: { 'lines.account': { $in: accounts }, kind: { $ne: 'allocation' }, date: { $lte: to }, ...(branches && { branch: { $in: branches } }) } },
    { $set: { isPosting: { $cond: ['$reverses', 0, 1] } } }, // the last posting of a document describes it, never a reversal
    { $sort: { isPosting: 1, number: 1 } },
    { $unwind: '$lines' },
    { $match: { 'lines.account': { $in: accounts } } },
    { $group: {
      _id: { account: '$lines.account', document: '$document', branch: '$branch' },
      company: { $sum: { $subtract: ['$lines.debit', '$lines.credit'] } },
      foreign: { $sum: { $multiply: [{ $cond: [{ $gt: ['$lines.debit', 0] }, 1, -1] }, { $ifNull: ['$lines.foreignAmount', 0] }] } },
      isForeign: { $max: { $ne: ['$lines.foreignAmount', null] } },
      number: { $last: '$documentNumber' }, typeName: { $last: '$typeName' }, kind: { $last: '$kind' }, date: { $last: '$date' }, days: { $push: { date: '$date', amount: { $subtract: ['$lines.debit', '$lines.credit'] } } }, documentDate: { $last: '$documentDate' }, branchRate: { $last: '$branchRate' }, groupRate: { $last: '$groupRate' },
      description: { $last: '$lines.description' }, invoiceNumber: { $last: '$lines.invoiceNumber' }, order: { $max: '$number' },
    } },
    { $match: { $or: [{ company: { $ne: 0 } }, { foreign: { $ne: 0 } }] } },
    { $sort: { documentDate: 1, order: 1 } },
  ]).session(session);
  const items = groups.map(({ _id, company, foreign, isForeign, order, days, ...rest }) => {
    const signed = isForeign ? foreign : company;
    const sign = (signed || company) > 0 ? 1 : -1;
    // The bookings of an invoice or refund can count from different days, so it can be settled from its first one, up to what it is worth by then.
    const steps = isForeign || !['invoice', 'refund'].includes(rest.kind) ? [[rest.date, sign * signed]] : stepsOf(days, sign);
    return { ..._id, ...rest, date: steps[0][0], steps, key: keyOf(_id), side: sign > 0 ? 'debit' : 'credit', isForeign, original: sign * signed, open: sign * signed, originalCompany: sign * company, openCompany: sign * company };
  });
  const byKey = new Map(items.map((item) => [item.key, item]));
  for (const { account, amount, debit, credit } of await activeAllocations({ account: { $in: accounts } }, to, session)) {
    for (const part of [debit, credit]) {
      const item = byKey.get(keyOf({ account, document: part.document, branch: part.branch }));
      if (!item) continue; // in a branch that was not asked for
      item.open -= amount;
      item.openCompany -= part.amount;
    }
  }
  return settled ? items : items.filter((item) => item.open || item.openCompany);
}

// What an item is worth from each day that it changes: [[day, amount], …], from the first day it has a value.
function stepsOf(days, sign) {
  const byDay = new Map();
  for (const { date, amount } of days) byDay.set(date, (byDay.get(date) ?? 0) + sign * amount);
  let worth = 0;
  const steps = [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, change]) => [day, worth += change]);
  return steps.slice(Math.max(0, steps.findIndex(([, amount]) => amount > 0)));
}
// Whether `amount` more of an item can be settled from `day` on, beside the allocations in `own`: on no later day is it settled for more than it is worth.
function fits(item, own, amount, day) {
  const worthOn = (at) => item.steps.filter(([from]) => from <= at).at(-1)?.[1] ?? 0;
  const endOf = (one) => one.released?.date ?? FOREVER;
  return [day, ...own.map((one) => one.date), ...item.steps.map(([from]) => from)].filter((at) => at >= day)
    .every((at) => own.filter((one) => one.date <= at && endOf(one) > at).reduce((total, one) => total + one.amount, amount) <= worthOn(at));
}

// The allocations in force at the end of a day, oldest first.
export const activeAllocations = (filter, to = FOREVER, session = null) => Allocation.find({
  $and: [filter, { date: { $lte: to } }, { $or: [{ released: null }, { 'released.date': { $gt: to } }] }],
}).sort('date createdAt _id').session(session);
export const allocationsOf = (session, document) => activeAllocations(touches(document), undefined, session);

const partyAccount = async (session, books, id) => {
  const account = await Account.findOne({ _id: id, company: books.company }).session(session);
  const { precision } = await Currency.findOne({ code: account.currency }).session(session);
  return { account, precision, isForeign: account.currency !== (await Account.findById(books.accounts.customer).session(session)).currency };
};

// Settles `amount` of one item with another one of the same account. `debit` and `credit` are { document, branch }.
// Without a `date` it counts from the first day that both items do. When that day is closed it counts from today.
export async function allocate(session, request, books, { account: accountId, debit, credit, amount, adjustment = 0, date = '', from = '', reason = '' }) {
  const { account, precision, isForeign } = await partyAccount(session, books, accountId);
  const items = await openItems({ accounts: [account._id], session });
  const find = (part, side) => items.find((item) => item.side === side && item.document.equals(part.document) && item.branch.equals(part.branch));
  const [owed, used] = [find(debit, 'debit'), find(credit, 'credit')];
  if (!owed || !used) refuse('One of these documents has nothing left to settle. Reload the page and choose again.', 409);
  for (const item of [owed, used]) {
    if (amount > item.open) refuse(`${item.number} has only ${moneyText(item.open, precision)} left, so ${moneyText(amount, precision)} cannot be settled.`);
  }
  const day = await allocationDay(session, books, account, [owed, used], amount, { date, from });

  const part = (item) => ({ document: item.document, branch: item.branch, number: item.number, amount: share(item.openCompany, amount, item.open) });
  const allocation = new Allocation({ company: books.company, account: account._id, debit: part(owed), credit: part(used), amount, adjustment, date: day, user: request.user.displayName });
  const saved = await postAllocation(session, request, books, { account, precision, isForeign, allocation, owed, used, reason });
  await allocation.save({ session });
  await record(session, request, allocation, { account, precision, isForeign }, { action: 'Allocated', reason, saved, due: [owed.open, used.open], change: -amount });
  return allocation;
}

// Something the user should know after saving. closeBooks hands these over.
const note = (books, text) => (books.$locals.notes ??= []).push(text);

// The day an allocation counts from. A typed one is used as it is, or refused.
async function allocationDay(session, books, account, items, amount, { date, from }) {
  const first = latest(books.goLive, from, ...items.map((item) => item.date));
  if (date && date < first) refuse(`${items.map((item) => item.number).join(' and ')} can be settled from ${dateText(first)}. Choose that date or a later one.`);
  const closedOn = (day) => whyClosed(session, books, 'allocation', day, [account._id]);
  // An allocation that was released on a later day still counted until then, so for some days there can be less open than now.
  const past = await Allocation.find({ account: account._id, $or: [{ released: null }, { 'released.date': { $gt: date || first } }] }).session(session).lean();
  const ownOf = (item) => past.filter((one) => [one.debit, one.credit].some((part) => part.document.equals(item.document) && part.branch.equals(item.branch)));
  const allFit = (on) => items.every((item) => fits(item, ownOf(item), amount, on));
  if (date) {
    const closed = await closedOn(date);
    if (closed) refuse(closed);
    if (!allFit(date)) refuse(`On ${dateText(date)} one of these documents was worth less than now, or was still settled by another one. Choose a later date.`);
    return date;
  }
  const changes = [...past.map((one) => one.released?.date), ...items.flatMap((item) => item.steps.map(([from]) => from))].filter((other) => other > first).sort();
  let day = [first, ...changes].find(allFit);
  if (day < today() && await closedOn(day)) {
    note(books, `${items[0].number} and ${items[1].number} are settled from today, because ${dateText(day)} is closed.`);
    day = today();
  }
  const closed = await closedOn(day);
  if (closed) refuse(closed);
  return day;
}

// Nothing is posted when both documents are in one branch and are worth the same. Otherwise:
// - BT moves the money to the branch of the document that it settles, at its own value.
// - XD takes the difference between the two rates to Exchange difference, in that branch.
async function postAllocation(session, request, books, { account, precision, isForeign, allocation, owed, used, reason }) {
  const { debit, credit, amount, date } = allocation;
  const branchOf = (id) => request.branches.find((branch) => branch._id.equals(id))
    ?? refuse(`${debit.number} and ${credit.number} are in two branches, and one of them is not assigned to you or is switched off. Ask your administrator if you need it.`);
  const line = (target, balance, description, more) => ({ account: target, debit: Math.max(0, balance), credit: Math.max(0, -balance), description, ...more });
  const text = `Allocation of ${credit.number} to ${debit.number}`;
  const isMoney = (item) => item.kind === 'receipt';
  // The money moves. When neither or both are money, what the party can use moves to what they owe, or what we owe to what we can use.
  const isCustomer = account.path.some((id) => id.equals(books.accounts.customer));
  const creditMoves = isMoney(owed) === isMoney(used) ? isCustomer : isMoney(used);
  const [moving, settled, sign] = creditMoves ? [credit, debit, 1] : [debit, credit, -1];

  const saved = [];
  const post = async (prefix, typeName, entries) => {
    const number = nextNumber(books, books.numbering.voucherScheme, prefix, date);
    allocation.numbers.push(number);
    saved.push(...await postDocument(session, request, books, {
      kind: 'allocation', typeName, document: allocation._id, documentNumber: number, documentDate: date, date, version: 1, reason, entries,
    }));
  };
  if (!debit.branch.equals(credit.branch)) {
    const type = await VoucherType.findOne({ company: books.company, standard: 'BT' }).session(session);
    const [there, here] = [branchOf(moving.branch), branchOf(settled.branch)];
    const worth = isForeign ? { foreignAmount: amount, rate: rateBetween(moving.amount, amount, precision) } : {};
    const half = (branch, other, balance) => ({ branch, otherBranch: other._id, part: 'BT', lines: [line(account._id, balance, text, worth), line(other.settlementAccount, -balance, `Settlement with ${other.name}`)] });
    await post(type.prefix, type.title, [half(there, here, sign * moving.amount), half(here, there, -sign * moving.amount)]);
  }
  const difference = debit.amount - credit.amount;
  if (difference) {
    await post('XD', 'Exchange difference', [{ branch: branchOf(settled.branch), part: 'XD', lines: [line(books.accounts.exchangeDifference, difference, text), line(account._id, -difference, text, { foreignAmount: 0 })] }]);
  }
  return saved;
}

// Takes an allocation back, so both documents are open again. It then never counted at all, unless its day is closed: then it
// counted until today. `from` is the first day that the release may count from.
export async function release(session, request, books, allocation, { reason, from = '' }) {
  const context = await partyAccount(session, books, allocation.account);
  let day = latest(allocation.date, from);
  if (await whyClosed(session, books, 'allocation', day, [allocation.account])) day = latest(today(), day);
  const closed = await whyClosed(session, books, 'allocation', day, [allocation.account]);
  if (closed) refuse(`This cannot be changed now. ${closed}`);
  const { saved } = await reverseEntries(session, request, books, await liveEntries(session, allocation._id), reason, day);
  const items = await openItems({ accounts: [allocation.account], settled: true, session });
  const due = [allocation.debit, allocation.credit].map((part) => items.find((item) => item.document.equals(part.document) && item.branch.equals(part.branch))?.open);
  allocation.released = { date: day, user: request.user.displayName, reason };
  await allocation.save({ session });
  await record(session, request, allocation, context, { action: 'Allocation released', reason, saved, due, change: allocation.amount });
}

// The history of both documents shows what was due on them before and after. `due` is empty for a document that was cancelled.
async function record(session, request, { debit, credit, amount, adjustment, date, released, numbers }, { account, precision, isForeign }, { action, reason, saved, due, change }) {
  const show = (value) => `${isForeign ? `${account.currency} ` : ''}${moneyText(value, precision)}`;
  for (const [own, other, open, what, link] of [[debit, credit, due[0], 'Due', 'Settled from'], [credit, debit, due[1], 'Not used yet', 'Used for']]) {
    const known = open !== undefined;
    await recordChange(session, request, {
      module: 'Allocation', reference: own.number, document: own.document, action, reason,
      before: known ? { [what]: show(open) } : {},
      after: {
        ...(known && { [what]: show(open + change) }),
        [link]: [`${other.number}: ${show(amount)}`, adjustment && `of which discount or tax ${show(adjustment)}`, `counts from ${dateText(released?.date ?? date)}`, ...numbers].filter(Boolean).join(', '),
      },
      branch: request.assignedBranches?.find((branch) => branch._id.equals(own.branch)) ?? request.branch,
      ...(saved.length && { entries: saved.map((entry) => entry.number) }),
    });
  }
}

// The last day on which something that these documents settled was released, after it had counted. Until then it still counts,
// so none of them can be taken back from an earlier day. Empty when there is none.
export async function lastRelease(session, documents, accounts = null) {
  const past = await Allocation.find({ released: { $ne: null }, ...(accounts && { account: { $in: accounts } }), $or: documents.flatMap((document) => touches(document).$or) }).session(session).lean();
  return latest('', ...past.filter((one) => one.released.date > one.date).map((one) => one.released.date));
}

// The day that a change of a document counts from, so that all of it counts from one day: today when the date of the document
// or of one of its allocations is closed, or else the last release, or empty for its own date. `entries` are those that change, when
// it is not the whole document: the allocations of a party that they do not touch are left out.
const accountsIn = (entries) => entries?.flatMap((entry) => entry.lines.map((line) => line.account));
export const changeDay = async (session, books, document, entries) => await closedDay(session, books, document, entries) || lastRelease(session, [document], accountsIn(entries));
// Why what settles a document on these accounts cannot change on a date, or an empty text.
export async function whySettledIsClosed(session, books, document, date, accounts) {
  for (const { account } of await allocationsOf(session, document)) {
    const closed = accounts.some((id) => id.equals(account)) && await whyClosed(session, books, 'allocation', date, [account]);
    if (closed) return closed;
  }
  return '';
}
export async function closedDay(session, books, document, changed) {
  const entries = changed ?? await liveEntries(session, document);
  const accounts = accountsIn(changed);
  const days = [
    ...entries.map((entry) => [entry.kind, entry.date, entry.lines.map((line) => line.account)]),
    ...(await allocationsOf(session, document)).filter((one) => !accounts || accounts.some((id) => id.equals(one.account))).map((one) => ['allocation', one.date, [one.account]]),
  ];
  for (const day of days) if (await whyClosed(session, books, ...day)) return today();
  return '';
}

// Call this after a document was corrected or cancelled: its allocations must still fit. The newest ones are reduced first.
// When a foreign document is worth another amount now, its allocations are made again, so the exchange difference is right.
// `changedFrom` is the day that the change counts from, when the caller knows it.
export async function fitAllocations(session, request, books, document, reason, changedFrom) {
  const active = await allocationsOf(session, document);
  if (!active.length) return;
  const from = changedFrom ?? await movedDate(session, document);
  const isReceipt = Boolean(await JournalEntry.exists({ document, kind: 'receipt' }).session(session));
  const accounts = [...new Map(active.map((one) => [String(one.account), one.account])).values()];
  const items = await openItems({ accounts, settled: true, session });
  const sideOf = (one) => (one.debit.document.equals(document) ? 'debit' : 'credit');
  const itemOf = (one) => items.find((item) => item.side === sideOf(one) && item.key === keyOf({ account: one.account, document, branch: one[sideOf(one)].branch }));
  const left = new Map(items.map((item) => [item.key, item.original]));
  const again = [];
  const kept = [];
  for (const one of active) {
    const item = itemOf(one);
    const amount = item ? Math.min(one.amount, left.get(item.key)) : 0;
    if (item) left.set(item.key, left.get(item.key) - amount);
    const stays = item && amount === one.amount && fits(item, kept.filter((other) => itemOf(other) === item), amount, one.date) && !isWorthAnother(item, active.filter((another) => itemOf(another) === item), sideOf);
    if (stays) { kept.push(one); continue; }
    // The discount or tax on a receipt settles its invoice, and can never become money that the party may use.
    if (amount < one.adjustment && (item || !isReceipt)) mustKeepAdjustment(one, isReceipt ? sideOf(one) : other(sideOf(one)));
    await release(session, request, books, one, { reason, from });
    if (amount < one.amount) note(books, `${one.credit.number} now settles ${amount ? `only ${moneyText(amount, (await partyAccount(session, books, one.account)).precision)} of` : 'nothing of'} ${one.debit.number}, because ${one[sideOf(one)].number} changed.`);
    if (amount) again.push({ ...one.toObject(), amount, date: '', from: latest(one.date, from) });
  }
  for (const one of again) await allocate(session, request, books, { ...one, reason });
}
const other = (side) => (side === 'debit' ? 'credit' : 'debit');
function mustKeepAdjustment(allocation, receiptSide) {
  const receipt = allocation[receiptSide].number;
  refuse(`${receipt} settles part of ${allocation[other(receiptSide)].number} with a discount or tax, which cannot be left without its invoice. Correct the D/T amount on ${receipt} first.`);
}
// Each part of a foreign item is worth its share. Rounding moves that by at most one paisa for each part.
function isWorthAnother(item, own, sideOf) {
  if (!item.isForeign) return false;
  const total = (value) => own.reduce((sum, one) => sum + value(one), 0);
  const worth = total((one) => one[sideOf(one)].amount);
  return own.some((one) => Math.abs(one[sideOf(one)].amount - share(item.originalCompany, one.amount, item.original)) > own.length)
    || (total((one) => one.amount) === item.original && worth !== item.originalCompany);
}
