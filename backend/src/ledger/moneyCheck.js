// The last step of every transaction that posts: cash that is not there cannot be spent, on its own day or on any later one.
import { dateText } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import { moneyText } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { Currency } from '../models/lists.js';
import { isUnder, moneyControls } from './posting.js';

// The balance of an account at the end of each day that it moved: [{ date, balance, foreign }], over all branches.
export async function dailyBalances(session, account) {
  const days = await JournalEntry.aggregate([
    { $match: { 'lines.account': account } }, { $unwind: '$lines' }, { $match: { 'lines.account': account } },
    { $group: {
      _id: '$date', change: { $sum: { $subtract: ['$lines.debit', '$lines.credit'] } },
      foreignChange: { $sum: { $multiply: [{ $cond: [{ $gt: ['$lines.debit', 0] }, 1, -1] }, { $ifNull: ['$lines.foreignAmount', 0] }] } },
    } },
    { $sort: { _id: 1 } },
  ]).session(session);
  let [balance, foreign] = [0, 0];
  return days.map(({ _id: date, change, foreignChange }) => ({ date, balance: balance += change, foreign: foreign += foreignChange }));
}

// Checks the accounts that this transaction took money from, saves the books, and returns warnings.
// Cash and foreign bank accounts are refused below zero. A bank account in company currency may be overdrawn, with a warning.
export async function closeBooks(session, books) {
  const entries = books.$locals.posted ?? [];
  await books.save({ session });
  const firstDay = new Map(); // the first day that each account changed
  const lowered = new Set();
  for (const { date, lines } of entries) {
    for (const { account, credit } of lines) {
      const id = String(account);
      if (date < (firstDay.get(id) ?? '9999')) firstDay.set(id, date);
      if (credit) lowered.add(id);
    }
  }
  const accounts = await Account.find({ _id: { $in: [...firstDay.keys()] }, path: { $in: await moneyControls(session, books) } }).session(session);
  const { currency } = await Account.findById(books.accounts.cash).session(session);
  const warnings = [...books.$locals.notes ?? []];
  for (const account of accounts) {
    const isForeign = account.currency !== currency;
    if (!isForeign && !lowered.has(String(account._id))) continue;
    const days = (await dailyBalances(session, account._id)).filter(({ date }) => date >= firstDay.get(String(account._id)));
    const key = isForeign ? 'foreign' : 'balance';
    const short = days.find((day) => day[key] < 0);
    const precision = isForeign ? (await Currency.findOne({ code: account.currency }).session(session)).precision : 2;
    const text = short && `${account.title} would be ${isForeign ? `${account.currency} ` : ''}${moneyText(-short[key], precision)} below zero on ${dateText(short.date)}`;
    if (short && !isForeign && isUnder(account, books.accounts.bank)) warnings.push(`${text.replace('would be', 'is')}.`);
    else if (short) throw new AppError(422, `${text}. Enter the money that came in first, use another account, or choose a later date.`);
    const left = isForeign && days.find((day) => !day.foreign && day.balance);
    if (left) throw new AppError(422, `${account.title} would hold no ${account.currency} on ${dateText(left.date)}, but still ${moneyText(left.balance)} in value, because later payments left it at another average rate. Unpost the later payments of this account first.`);
  }
  return warnings;
}
