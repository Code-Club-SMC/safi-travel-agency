import { addDays, dateText, today } from '../lib/dates.js';
import { AppError, fieldError } from '../lib/errors.js';
import { foreignText, moneyText } from '../lib/money.js';
import { changeDay, fitAllocations } from './allocations.js';
import { nextNumber } from './books.js';
import { firstFreeOpening, isUnder, liveEntries, postDocument, reverseEntries, whyClosed } from './posting.js';

const same = (a, b) => a.side === b.side && a.amount === b.amount && a.foreignAmount === b.foreignAmount && a.rate === b.rate;

// Why an account cannot have an opening balance, or an empty text when it can.
export function whyNoOpening(books, account) {
  const { openingEquity, profitBroughtForward, branchSettlement, customer, supplier } = books.accounts;
  if (['Income', 'Expense'].includes(account.type)) return 'Income and expense accounts start the year at zero, so they have no opening balance.';
  if (openingEquity.equals(account._id)) return 'The other side of every opening balance is posted here, so it has none of its own.';
  if (profitBroughtForward.equals(account._id)) return 'This account is filled by the closing voucher, so it has no opening balance.';
  if (isUnder(account, branchSettlement)) return 'Branch settlement accounts are filled in by the system, so they have no opening balance.';
  if (isUnder(account, customer) || isUnder(account, supplier)) return 'Enter the opening balance on the page of this customer or supplier.';
  return '';
}

export const openingDate = (books) => (books.goLive ? addDays(books.goLive, -1) : '');

export const NO_GO_LIVE = 'Set the go-live date on the Account setup page first. Opening balances are dated the day before it.';

// Takes back `old` entries of one account and posts `next` in their place. Every item of `next` is
// { document, number, version, branch, side, amount, foreignAmount, rate, documentDate, invoiceNumber, description }.
// All of it counts from one date, so on no day in between do both count, or neither. `redate` moves them to a new opening date.
// The answer is { saved, date }: the new entries of the ledger, and the date that `next` counts from.
export async function replaceOpenings(session, request, books, account, old, next, { reason, redate = false }) {
  const opening = openingDate(books);
  const closedOn = (date) => whyClosed(session, books, 'opening', date, [account._id, books.accounts.openingEquity]);
  // What an old item settles, or did settle, can hold the change back to a later day.
  let from = '';
  for (const entry of redate ? [] : old) from = [from, await changeDay(session, books, entry.document)].sort().at(-1);
  let date = opening;
  if (redate) {
    for (const entry of old) {
      const closed = await closedOn(entry.date);
      if (closed) throw new AppError(422, closed);
    }
  } else if (next.length) {
    const closed = !old.length && await closedOn(opening);
    if (closed) throw new AppError(422, `A new opening balance counts from ${dateText(opening)}. ${closed} Or the accountant enters it with a journal voucher against Profit brought forward.`);
    date = [opening, await firstFreeOpening(session, account._id), from, ...old.map((entry) => entry.date)].sort().at(-1);
    if (date < today() && await closedOn(date)) date = today();
  }

  const saved = [];
  for (const entry of old) saved.push(...(await reverseEntries(session, request, books, [entry], reason, next.length && !redate ? date : from)).saved);
  for (const { document, number, version, branch, side, amount, foreignAmount, rate, documentDate = opening, invoiceNumber = '', description } of next) {
    saved.push(...await postDocument(session, request, books, {
      kind: 'opening',
      typeName: 'Opening balance',
      document,
      documentNumber: number,
      documentDate,
      date,
      version,
      reason,
      entries: [{
        branch,
        lines: [
          { account: account._id, [side]: amount, foreignAmount, rate, invoiceNumber, description },
          { account: books.accounts.openingEquity, [side === 'debit' ? 'credit' : 'debit']: amount, description: `${description} of ${account.code} ${account.title}` },
        ],
      }],
    }));
  }
  return { saved, date };
}

// Makes the opening balances of an account equal to `wanted`: one item per branch, with { branch, side, amount, foreignAmount, rate }.
// A changed balance is reversed and posted again, so both amounts stay in the ledger. `redate` posts every balance again.
export async function setOpenings(session, request, books, account, wanted, { reason = '', branches = request.branches, redate = false } = {}) {
  const current = account.openings;
  const changed = [...new Set([...current, ...wanted].map((item) => String(item.branch)))].filter((id) => {
    const [before, after] = [find(current, id), find(wanted, id)];
    return redate || !before || !after || !same(before, after);
  });
  if (!changed.length) return [];
  if (!reason && changed.some((id) => find(current, id))) {
    throw fieldError('reason', 'Write the reason for changing the opening balance. It is kept in the history.');
  }

  if (wanted.length) {
    const problem = whyNoOpening(books, account) || (!books.goLive && NO_GO_LIVE);
    if (problem) throw new AppError(422, problem, { openings: problem });
  }
  account.openingVersion += 1;
  const posting = changed.map((id) => {
    const branch = branches.find((one) => String(one._id) === id);
    if (!branch) throw fieldError('openings', 'You can only change the opening balance of your own branches.');
    return { ...find(wanted, id), branch };
  }).filter((item) => item.side).map((item) => ({
    ...item, document: account._id, version: account.openingVersion, description: 'Opening balance',
    number: find(current, String(item.branch._id))?.number ?? nextNumber(books, 'Serial', 'OPN', openingDate(books)),
  }));
  const old = (await liveEntries(session, account._id)).filter((entry) => changed.includes(String(entry.branch)));
  const { saved, date } = await replaceOpenings(session, request, books, account, old, posting, { reason, redate });
  if (old.length && !redate) await fitAllocations(session, request, books, account._id, reason);
  account.openings = [
    ...current.filter((item) => !changed.includes(String(item.branch))).map((item) => item.toObject()),
    ...posting.map(({ branch, number, side, amount, foreignAmount, rate }) => ({ branch: branch._id, number, side, amount, foreignAmount, rate, date })),
  ];
  return saved;
}

const find = (list, id) => list.find((item) => String(item.branch) === id);

// For the audit trail: one readable line per branch.
export function openingText(account, branches, precision) {
  return Object.fromEntries(account.openings.map((item) => {
    const branch = branches.find((one) => one._id.equals(item.branch));
    const foreign = item.foreignAmount === null ? '' : `, from ${foreignText(item, account.currency, precision)}`;
    return [`Opening balance, ${branch?.name ?? 'another branch'}`, `${moneyText(item.amount)} ${item.side} on ${dateText(item.date)}${foreign}`];
  }));
}
