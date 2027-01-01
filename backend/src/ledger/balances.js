// Balances are always added up from journal lines, never stored. A balance is debits less credits.
import { accountingYear, addDays } from '../lib/dates.js';
import { showIn } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { JournalEntry } from '../models/JournalEntry.js';

export const restartsEachYear = (account) => account.type === 'Income' || account.type === 'Expense';

// The first day of the accounting year that holds `from`, and of each later year up to `to`.
// Calendar periods only open and close dates: a short one never restarts income and expenses.
export function yearsOf(from, to) {
  const newYears = [];
  for (let year = accountingYear(to).startDate; year > from; year = accountingYear(addDays(year, -1)).startDate) newYears.unshift(year);
  return { yearFrom: accountingYear(from).startDate, newYears };
}

// The debits and credits of each account up to a date, split at each of the `starts`.
// The answer is a Map of account id to a list of { from, debit, credit }, where `from` is '' before the first start.
export async function sumsByAccount({ company, branches, to }, starts, session = null) {
  const groups = await JournalEntry.aggregate([
    { $match: { company, branch: { $in: branches }, date: { $lte: to } } },
    { $set: { part: { $size: { $filter: { input: starts, cond: { $lte: ['$$this', '$date'] } } } } } },
    { $unwind: '$lines' },
    { $group: { _id: { account: '$lines.account', part: '$part' }, debit: { $sum: '$lines.debit' }, credit: { $sum: '$lines.credit' } } },
  ]).session(session);
  const sums = new Map();
  for (const { _id, debit, credit } of groups) {
    const key = String(_id.account);
    if (!sums.has(key)) sums.set(key, []);
    sums.get(key).push({ from: _id.part ? starts[_id.part - 1] : '', debit, credit });
  }
  return sums;
}

const add = (total, { debit, credit }) => ({ debit: total.debit + debit, credit: total.credit + credit });
const total = (parts) => parts.reduce(add, { debit: 0, credit: 0 });
export const net = ({ debit, credit }) => debit - credit;
// A balance on its own side: above zero is a debit.
export const sides = (balance) => ({ debit: Math.max(0, balance), credit: Math.max(0, -balance) });

// The opening, activity and closing of every subsidiary account.
// Income and expense accounts restart each year, and what they held before moves to one calculated line, `earlier`.
export async function accountBalances({ company, branches, from, to }) {
  const { yearFrom, newYears } = yearsOf(from, to);
  const starts = [...new Set([yearFrom, from, ...newYears])].sort();
  const [accounts, sums] = await Promise.all([
    Account.find({ company }).sort('code').lean(),
    sumsByAccount({ company, branches, to }, starts),
  ]);
  const earlier = { opening: 0, activity: { debit: 0, credit: 0 }, closing: 0 };
  const moved = new Map(newYears.map((date) => [date, 0])); // the profit that leaves the accounts at each new year

  const rows = accounts.filter((account) => !account.isControl).map((account) => {
    const parts = sums.get(String(account._id)) ?? [];
    const before = parts.filter((part) => part.from < from);
    let activity = total(parts.filter((part) => part.from >= from));
    if (!restartsEachYear(account)) {
      const opening = net(total(before));
      return { account, opening, activity, closing: opening + net(activity) };
    }

    earlier.opening += net(total(before.filter((part) => part.from < yearFrom)));
    const opening = net(total(before.filter((part) => part.from >= yearFrom)));
    let yearBegan = yearFrom;
    for (const newYear of newYears) {
      const balance = net(total(parts.filter((part) => part.from >= yearBegan && part.from < newYear)));
      activity = add(activity, sides(-balance)); // brings the account back to zero
      moved.set(newYear, moved.get(newYear) + balance);
      yearBegan = newYear;
    }
    return { account, opening, activity, closing: opening + net(activity) };
  });
  for (const profit of moved.values()) earlier.activity = add(earlier.activity, sides(profit));
  earlier.closing = earlier.opening + net(earlier.activity);
  return { controls: accounts.filter((account) => account.isControl), rows, earlier };
}

// ---------- Single lines, for the ledgers and expense reports ----------
const RATE_FIELD = { Branch: 'branchRate', GOC: 'groupRate' }; // nothing to convert for Company

// Journal lines between two dates, oldest first, of some `accounts` or some `kinds` of entries. `dates` is 'date' (adjustment) or 'documentDate'.
export async function ledgerLines({ company, branches, accounts, kinds, from = '', to, dates = 'date', currency = 'Company' }) {
  const own = accounts ? { 'lines.account': { $in: accounts } } : {};
  const lines = await JournalEntry.aggregate([
    { $match: { company, branch: { $in: branches }, ...own, ...(kinds && { kind: { $in: kinds } }), [dates]: { $gte: from, $lte: to } } },
    { $sort: { [dates]: 1, number: 1 } },
    { $unwind: '$lines' },
    { $match: own },
    {
      $project: {
        number: 1, date: 1, documentDate: 1, branch: 1, otherBranch: 1, kind: 1, service: 1, part: 1, typeName: 1, document: 1, documentNumber: 1, reverses: 1, returned: 1, reason: 1, branchRate: 1, groupRate: 1,
        account: '$lines.account', debit: '$lines.debit', credit: '$lines.credit', description: '$lines.description', currency: '$lines.currency', foreignAmount: '$lines.foreignAmount', rate: '$lines.rate', adjustment: '$lines.adjustment', costCentre: '$lines.costCentre', invoiceNumber: '$lines.invoiceNumber',
      },
    },
  ]);
  const rate = RATE_FIELD[currency];
  return rate ? lines.map((line) => ({ ...line, debit: showIn(line.debit, line[rate]), credit: showIn(line.credit, line[rate]) })) : lines;
}
