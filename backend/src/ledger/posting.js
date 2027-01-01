// The only code that writes to the ledger. Everything here runs inside the caller's transaction,
// after openBooks(), so a document and its entries are saved together or not at all.
import { AppError } from '../lib/errors.js';
import { dateText, today } from '../lib/dates.js';
import { convert, foreignText, MAX_AMOUNT, moneyText, RATE_OF_ONE, rateBetween } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { CompanyGroup } from '../models/CompanyGroup.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { CalendarPeriod, Currency, ExchangeRate, PeriodClosing } from '../models/lists.js';
import { Party } from '../models/Party.js';

// What each kind of document may do. Everything not listed is refused. `dateLock` names the tick of the date lock that stops it.
const KINDS = {
  opening: { dateLock: 'active', cashAndBank: true, openingEquity: true, seatBlocks: true, beforeGoLive: true },
  journal: { dateLock: 'active' },
  closing: { dateLock: 'active', openingEquity: true, beforeGoLive: true },
  settlement: { dateLock: 'active', settlement: true },
  receipt: { dateLock: 'active', cashAndBank: true, settlement: true, averageRate: true },
  allocation: { dateLock: 'active', settlement: true, averageRate: true },
  invoice: { dateLock: 'invoices', seatBlocks: true },
  refund: { dateLock: 'refunds', seatBlocks: true },
};

const refuse = (message) => { throw new AppError(422, message); };
const sum = (lines, side) => lines.reduce((total, line) => total + (line[side] || 0), 0);

// Posts one version of a document. `entries` has one item per branch (or per booking), and each must balance alone:
// { branch, part, otherBranch, branchRate, groupRate, lines: [{ account, debit or credit, foreignAmount, rate, description }] }
export async function postDocument(session, request, books, { entries, ...document }) {
  const rules = KINDS[document.kind];
  if (!rules.beforeGoLive && document.date < books.goLive) refuse(`The books start on ${dateText(books.goLive)}. Choose that date or a later one.`);
  const free = await firstFreeDate(session, document.document, entries);
  if (document.date < free) refuse(`${document.documentNumber} was cancelled on ${dateText(free)}, so that earlier reports stay as they were. Use an adjustment date of ${dateText(free)} or later, so that it never counts twice.`);

  const accounts = await loadAccounts(session, books, entries);
  if (document.kind === 'opening') await checkOpeningDate(session, books, document, accounts);
  await checkParties(session, books, accounts);
  const money = await moneyControls(session, books);
  const currencies = await Currency.find({ code: { $in: [...accounts.values()].map((account) => account?.currency) } }).session(session);
  let settlement = 0;
  for (const { branch, lines } of entries) {
    checkAmounts(lines);
    for (const line of lines) {
      const account = accounts.get(String(line.account));
      checkAccount(books, rules, money, account, branch, document.date);
      if (isUnder(account, books.accounts.branchSettlement)) settlement += (line.debit || 0) - (line.credit || 0);
      if (account.currency !== request.branch.company.currency) checkForeign(account, line, currencies.find((item) => item.code === account.currency).precision, rules.averageRate);
    }
  }
  if (settlement) refuse('The two branches of this settlement do not match, so nothing was saved.');
  const closed = await whyClosed(session, books, document.kind, document.date, [...accounts.keys()]);
  if (closed) refuse(closed);

  const saved = [];
  for (const { lines, branch, ...entry } of entries) {
    saved.push(await addEntry(session, request, books, {
      ...document,
      ...entry,
      ...await ratesFor(session, request, branch, document.date, entry),
      branch: branch._id,
      lines: lines.map((line) => ({ ...line, currency: accounts.get(String(line.account)).currency })),
    }));
  }
  return saved;
}

// Cancels entries with an exact mirror of each. The mirror takes the old date while that date is still open, and today's if not.
// `from` is the first date that the mirror may have, for a change that counts from a later date.
export async function reverseEntries(session, request, books, entries, reason, from = '') {
  if (!entries.length) return { saved: [], date: '' };
  if (!entries.every((entry) => entry.company.equals(books.company))) refuse('This document belongs to another company. Switch to one of its branches first.');
  const { kind } = entries[0];
  const accounts = entries.flatMap((entry) => entry.lines.map((line) => line.account));
  let date = [entries[0].date, from].sort().at(-1);
  const oldDateClosed = await whyClosed(session, books, kind, date, accounts);
  if (oldDateClosed) {
    // A reversal can never come before the entry that it cancels.
    const closed = date > today() ? oldDateClosed : await whyClosed(session, books, kind, today(), accounts);
    if (closed) refuse(`This cannot be changed now. ${closed}`);
    date = today();
  }
  const saved = [];
  for (const entry of entries) {
    const { _id, at, user, number, __v, ...copy } = entry.toObject();
    saved.push(await addEntry(session, request, books, {
      ...copy,
      date,
      reason,
      reverses: _id,
      lines: copy.lines.map((line) => ({ ...line, debit: line.credit, credit: line.debit })),
    }));
  }
  return { saved, date };
}

// The entries of a document that are still in force: not mirrors, and not cancelled by one.
export async function liveEntries(session, document) {
  const all = await JournalEntry.find({ document }).sort('number').session(session);
  const reversed = new Set(all.map((entry) => String(entry.reverses)));
  return all.filter((entry) => !entry.reverses && !reversed.has(String(entry._id)));
}

// A reversal that had to move to a later date leaves the old version in force until then.
// A new version may not start before that date, or both would count. The bookings of an invoice are `part`s, and each is judged alone.
export const firstFreeDate = (session, document, entries) => lastMoved(session, { document, $or: entries.map(({ branch, part = '' }) => ({ branch: branch._id, part })) });
export const movedDate = (session, document) => lastMoved(session, { document });
// The opening balance of an account can be many documents, in several branches. One can take the place of another,
// so a cancelled one holds back every new one.
export const firstFreeOpening = (session, account) => lastMoved(session, { kind: 'opening', 'lines.account': account });

async function lastMoved(session, filter) {
  const mirrors = await JournalEntry.find({ ...filter, reverses: { $ne: null } }).select('date reverses').populate('reverses', 'date').session(session);
  return mirrors.filter((mirror) => mirror.date > mirror.reverses.date).map((mirror) => mirror.date).sort().at(-1) ?? '';
}

async function checkOpeningDate(session, books, { date }, accounts) {
  for (const account of accounts.values()) {
    if (!account || account._id.equals(books.accounts.openingEquity)) continue;
    const free = await firstFreeOpening(session, account._id);
    if (date < free) refuse(`An opening balance of ${name(account)} was cancelled on ${dateText(free)}, because its old date was closed at the time. A new one cannot count from an earlier date, or both would count.`);
  }
}

// Every account of the customers and suppliers belongs to one of them. Without its owner, a posting would be missing from their reports.
async function checkParties(session, books, accounts) {
  const { customer, supplier } = books.accounts;
  const wanted = [...accounts.values()].filter((account) => account && !account.isControl && (isUnder(account, customer) || isUnder(account, supplier)));
  if (!wanted.length) return;
  const owned = await Party.find({ account: { $in: wanted.map((account) => account._id) } }).distinct('account').session(session);
  const lost = wanted.find((account) => !owned.some((id) => id.equals(account._id)));
  const what = lost && (isUnder(lost, customer) ? 'customer' : 'supplier');
  if (lost) refuse(`${name(lost)} has no ${what} yet. Add the ${what} first, and choose this as its ledger account.`);
}

async function addEntry(session, request, books, entry) {
  books.entries += 1;
  const [saved] = await JournalEntry.create([{ ...entry, company: books.company, number: books.entries, user: request.user._id }], { session });
  (books.$locals.posted ??= []).push(saved); // closeBooks checks the money of these before anything is saved for good
  return saved;
}

function checkAmounts(lines) {
  if (lines.length < 2) refuse('A voucher needs at least two rows: one debit and one credit.');
  for (const { debit = 0, credit = 0 } of lines) {
    const valid = [debit, credit].every((amount) => Number.isSafeInteger(amount) && amount >= 0 && amount <= MAX_AMOUNT);
    if (!valid || Boolean(debit) === Boolean(credit)) refuse('Each row needs an amount above zero in either debit or credit, not both.');
  }
  const [debit, credit] = [sum(lines, 'debit'), sum(lines, 'credit')];
  if (debit !== credit) refuse(`Debits are ${moneyText(debit)} and credits are ${moneyText(credit)}. They must be equal, and differ by ${moneyText(Math.abs(debit - credit))}.`);
}

// The rupees of a foreign line are always the foreign amount at its rate. An exchange difference has rupees only.
// Money at an average rate is the other way round: its rate comes from the two amounts, and is rounded.
function checkForeign(account, line, precision, averageRate) {
  const valid = Number.isSafeInteger(line.foreignAmount) && line.foreignAmount >= 0 && (!line.foreignAmount || line.rate > 0);
  if (!valid) refuse(`${name(account)} is kept in ${account.currency}. Enter the ${account.currency} amount and the exchange rate.`);
  if (!line.foreignAmount) return;
  const worth = convert(line.foreignAmount, line.rate, precision);
  const amount = line.debit || line.credit;
  if (worth === amount || (averageRate && line.rate === rateBetween(amount, line.foreignAmount, precision))) return;
  refuse(`${name(account)}: ${foreignText(line, account.currency, precision)} is ${moneyText(worth)}, not ${moneyText(amount)}.`);
}

// The headings of the accounts that hold money: Cash, Bank, and the heading that the two share, so petty cash and
// mobile wallets count too. A shared heading that also holds the customers is too wide for that.
export async function moneyControls(session, books) {
  const { cash, bank, customer } = books.accounts;
  const controls = await Account.find({ _id: { $in: [cash, bank, customer] } }).session(session);
  const [ofCash, ofBank, ofCustomer] = [cash, bank, customer].map((id) => controls.find((account) => account._id.equals(id)));
  const isMoney = ofCash.parent?.equals(ofBank.parent) && !isUnder(ofCustomer, ofCash.parent);
  return [cash, bank, ...(isMoney ? [ofCash.parent] : [])];
}

const name = (account) => `${account.code} ${account.title}`;
export const isUnder = (account, control) => account.path.some((id) => id.equals(control));

function checkAccount(books, rules, money, account, branch, date) {
  if (!account) refuse('An account on this voucher no longer exists. Choose another one.');
  if (account.isControl) refuse(`${name(account)} is a control account. Choose one of the accounts under it.`);
  if (!account.active) refuse(`${name(account)} is switched off. Choose another account, or switch it on.`);
  if (!account.branches.some((id) => id.equals(branch._id))) refuse(`${name(account)} is not assigned to ${branch.name}. Assign it on the account's page, or choose another account.`);
  if (date < account.postingFrom || (account.postingTo && date > account.postingTo)) {
    refuse(`${name(account)} only takes dates from ${dateText(account.postingFrom) || 'the start'} to ${dateText(account.postingTo) || 'any later day'}.`);
  }
  if (!rules.cashAndBank && money.some((control) => isUnder(account, control))) {
    refuse(`${name(account)} is a cash or bank account, and only a receipt can move money. Use a customer, supplier, expense or fund transfer receipt instead.`);
  }
  if (!rules.settlement && isUnder(account, books.accounts.branchSettlement)) {
    refuse(`${name(account)} is filled in by the system. Use a Branch settlement voucher and enter the other accounts.`);
  }
  if (!rules.seatBlocks && account._id.equals(books.accounts.seatBlocks)) {
    refuse(`${name(account)} is filled in by the system. Buy and return group seats on the PNR blocks page.`);
  }
  if (!rules.openingEquity && account._id.equals(books.accounts.openingEquity)) {
    refuse(`Only opening balances and a closing voucher can use ${name(account)}.`);
  }
}

// Why nothing can be posted on a date, or an empty text when it is open.
export async function whyClosed(session, books, kind, date, accounts) {
  const covering = { company: books.company, startDate: { $lte: date }, endDate: { $gte: date } };
  const period = await CalendarPeriod.findOne(covering).session(session);
  if (!period) return `There is no calendar period for ${dateText(date)}. Add one on the Calendar periods page, or choose another date.`;
  if (period.closed) return `The calendar period ${period.name} is closed. Choose a later date, or reopen the period.`;

  const { dateLock } = KINDS[kind];
  const lock = books.voucherLock;
  const locked = { active: 'Vouchers', invoices: 'Invoices', refunds: 'Refund invoices' }[dateLock];
  if (lock[dateLock] && date >= lock.from && date <= lock.to) return `${locked} from ${dateText(lock.from)} to ${dateText(lock.to)} are locked. Choose another date, or change the date lock in Preferences.`;

  const closing = await PeriodClosing.findOne({ ...covering, account: { $in: accounts } }).populate('account').session(session);
  if (closing) return `${name(closing.account)} is closed from ${dateText(closing.startDate)} to ${dateText(closing.endDate)} (${closing.title}). Choose another date, or remove that period closing.`;
  return '';
}

async function loadAccounts(session, books, entries) {
  const ids = [...new Set(entries.flatMap((entry) => entry.lines.map((line) => String(line.account))))];
  const accounts = await Account.find({ _id: { $in: ids }, company: books.company }).session(session);
  return new Map(ids.map((id) => [id, accounts.find((account) => account._id.equals(id))]));
}

// What one unit of a currency is worth in company currency on a date.
export async function rateOn(session, from, to, date) {
  if (from === to) return RATE_OF_ONE;
  const found = await ExchangeRate.findOne({ from, to, startDate: { $lte: date } }).sort('-startDate').session(session);
  return found?.rate ?? null;
}

// The rates that reports need to show an entry in the branch's and the group's currency. `known` holds those the document has.
async function ratesFor(session, request, branch, date, known) {
  const { currency } = request.branch.company;
  const group = await CompanyGroup.findOne().session(session);
  const rates = {};
  for (const [field, code] of [['branchRate', branch.currency], ['groupRate', group.currency]]) {
    rates[field] = known[field] ?? await rateOn(session, code, currency, date);
    if (!rates[field]) refuse(`There is no exchange rate from ${code} to ${currency} for ${dateText(date)}. Add one on the Exchange rates page.`);
  }
  return rates;
}
