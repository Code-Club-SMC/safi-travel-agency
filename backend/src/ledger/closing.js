// Closing, reopening and splitting the calendar periods. Section 9 of ACCOUNTING.md has the rules.
import { recordChange } from '../lib/audit.js';
import { accountingYear, addDays, dateText, today } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import { moneyText } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Booking } from '../models/Booking.js';
import { Branch } from '../models/Branch.js';
import { Invoice } from '../models/Invoice.js';
import { CalendarPeriod } from '../models/lists.js';
import { PnrBlock } from '../models/PnrBlock.js';
import { Receipt } from '../models/Receipt.js';
import { Refund } from '../models/Refund.js';
import { Voucher } from '../models/Voucher.js';
import { balanceSheetFigures, periodFigures } from './financialStatements.js';
import { dateOf } from './invoices.js';
import { total } from './partyReports.js';
import { PURPOSES } from './purposes.js';
import { checkBooks, checkOpeningEquity } from './selfCheck.js';
import { bankReconciliation } from './voucherReports.js';

// What must be right before a period is closed, and what to look at. A warning can have the address of a page: { text, link }.
// It reads outside the closing transaction. That is safe after openBooks, because nobody else can post until the period is closed.
// shortcut: the whole check of the books runs inside that transaction, which MongoDB ends after a minute. Check only the period when the nightly check takes longer than about 30 seconds
export async function closingChecklist(books, { _id = null, startDate, endDate }) {
  if (endDate >= today()) return { refusals: [`The period ends on ${dateText(endDate)}, so it can be closed from the day after.`], warnings: [] };
  const branches = await Branch.find({ company: books.company }).sort('name').lean();
  const ids = branches.map((branch) => branch._id);
  const refusals = (await checkBooks(books)).failures;
  for (const [name, some] of [['The company', ids], ...branches.map((branch) => [branch.name, [branch._id]])]) {
    const { difference } = await balanceSheetFigures(books, { branches: some, to: endDate });
    if (difference) refusals.push(`${name}: the balance sheet on ${dateText(endDate)} is wrong by ${moneyText(Math.abs(difference))}.`);
  }
  if (refusals.length) return { refusals: [...new Set(refusals)], warnings: [] };

  const others = await CalendarPeriod.find({ company: books.company, _id: { $ne: _id } }).sort('startDate').lean();
  const next = addDays(endDate, 1);
  const warnings = [
    ...others.filter((one) => !one.closed && one.endDate < startDate).map((one) => ({ text: `The earlier period ${one.name} is still open.` })),
    ...await draftsIn(books, { startDate, endDate }),
    ...(await checkOpeningEquity(books, branches, endDate)).map((text) => ({ text })),
    ...await unclearedCheques(books, ids, endDate),
    ...await freeSeats(books, endDate),
    ...(others.some((one) => one.startDate <= next && one.endDate >= next) ? [] : [{ text: `There is no calendar period for ${dateText(next)}. Until you add one, nothing can be posted from that day.` }]),
  ];
  return { refusals, warnings, figures: await periodFigures(books, ids, { startDate, endDate }) };
}

const RECEIPT_NAMES = { 'customer-receipts': 'customer receipt', 'customer-payments': 'customer payment', 'supplier-receipts': 'supplier receipt', 'supplier-payments': 'supplier payment', 'other-receipts': 'other receipt or payment' };
async function draftsIn({ company }, { startDate, endDate }) {
  const drafts = { company, state: 'draft', adjustmentDate: { $gte: startDate, $lte: endDate } };
  const receipts = await Receipt.find(drafts).select('purpose').lean();
  // A booking can have an adjustment date of its own, and that is the day it posts on.
  const isIn = (date) => date >= startDate && date <= endDate;
  const invoices = await Invoice.find({ company, state: 'draft', type: { $ne: 'Quotation' } }).select('adjustmentDate').lean();
  const bookings = await Booking.find({ invoice: { $in: invoices.map((invoice) => invoice._id) }, removed: false }).select('invoice ownDate').lean();
  const datesOf = (invoice, rows) => (rows.length ? rows.map((row) => dateOf(invoice, row)) : [invoice.adjustmentDate]);
  const sales = invoices.filter((invoice) => datesOf(invoice, bookings.filter((booking) => booking.invoice.equals(invoice._id))).some(isIn));
  const refunds = (await Refund.find({ company, state: 'draft' }).select('opening adjustmentDate rows.ownDate rows.removed').lean()).filter((refund) => datesOf(refund, refund.rows.filter((row) => !row.removed)).some(isIn));
  const kinds = [
    ['sale invoice', '/sale-invoices', sales.length],
    ['refund invoice', '/refund-invoices', refunds.filter((refund) => !refund.opening).length],
    ['opening refund', '/opening-refunds', refunds.filter((refund) => refund.opening).length],
    ...Object.entries(RECEIPT_NAMES).map(([page, name]) => [name, `/${page}`, receipts.filter(({ purpose }) => PURPOSES[purpose].page === page).length]),
    ['journal voucher', '/journal-vouchers', await Voucher.countDocuments(drafts)],
  ];
  return kinds.filter(([, , count]) => count).map(([name, page, count]) => ({ text: `Drafts of this period: ${count} of the kind ${name}. They can only be posted later with a later date.`, link: `${page}?state=draft` }));
}

// The receipts and old cheques that a bank has not cleared at the end of a day, one row for each. `waits` has each bank where it waits: { branch, balance }.
export async function unclearedDocuments(books, branches, to) {
  const byDocument = new Map(); // a transfer between two banks waits at both, and is one cheque
  for (const account of await Account.find({ company: books.company, isControl: false, path: books.accounts.bank }).lean()) {
    const { sections } = await bankReconciliation(books, account, { branches, to, currency: 'Company' });
    for (const row of sections.filter((section) => section.table === 'cheques').flatMap((section) => section.rows)) byDocument.set(row._id, { ...row, waits: [...byDocument.get(row._id)?.waits ?? [], { branch: row.branch, balance: row.balance }] });
  }
  return [...byDocument.values()];
}
async function unclearedCheques(books, branches, to) {
  const waiting = await unclearedDocuments(books, branches, to);
  return waiting.length ? [{ text: `Cheques and cards that the bank has not cleared: ${waiting.length}, together ${moneyText(total(waiting, (row) => Math.abs(row.balance)))}.`, link: `/reports/bank-reconciliation` }] : [];
}

async function freeSeats({ company }, endDate) {
  const blocks = await PnrBlock.find({ company, state: 'posted', endDate: { $lte: endDate }, 'seats.state': 'free' }).lean();
  const seats = blocks.flatMap((block) => block.seats.filter((seat) => seat.state === 'free'));
  return seats.length ? [{ text: `Seats that nobody bought in blocks that have ended: ${seats.length}, which cost ${moneyText(total(seats, (seat) => seat.cost))}. Write them off or give them back.`, link: '/pnr-blocks' }] : [];
}

// The closed periods after this one. Their opening balances can change when this one is reopened.
export async function reopeningWarnings(session, { company, endDate }) {
  const later = await CalendarPeriod.find({ company, closed: true, startDate: { $gt: endDate } }).sort('startDate').select('name').session(session).lean();
  return later.length ? [`The opening balances of ${later.map((one) => one.name).join(', ')} can change, and ${later.length === 1 ? 'that period is' : 'those periods are'} closed.`] : [];
}

// Runs in the transaction that closes the period, after openBooks. Returns what the period keeps.
export async function closePeriod(books, period, accepted) {
  const { refusals, warnings, figures } = await closingChecklist(books, period);
  if (refusals.length) throw new AppError(409, `This period cannot be closed. ${refusals.slice(0, 3).join(' ')}${refusals.length > 3 ? ` There are ${refusals.length - 3} more: see the check of the books.` : ''}`);
  if (warnings.length && !accepted) throw new AppError(409, `Read the checklist first: use Close in the list of periods. ${warnings.map(({ text }) => text).join(' ')}`);
  return { ...figures, warnings: warnings.map(({ text }) => text) };
}

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
// Replaces an open period by one for each month, over exactly the same dates. So everything that is posted stays covered.
export async function splitPeriod(session, request, period, text) {
  if (period.closed) throw new AppError(409, `${period.name} is closed. Reopen it before splitting it into months.`);
  if (period.startDate.slice(0, 7) === period.endDate.slice(0, 7)) throw new AppError(409, `${period.name} is not longer than one month, so there is nothing to split.`);
  const months = [];
  for (let start = period.startDate; start <= period.endDate; start = addDays(months.at(-1).endDate, 1)) {
    const monthEnd = addDays(`${addDays(`${start.slice(0, 7)}-01`, 31).slice(0, 7)}-01`, -1);
    months.push({ company: period.company, name: monthName.format(new Date(start)), description: `Part of ${period.name}`, startDate: start, endDate: monthEnd < period.endDate ? monthEnd : period.endDate });
  }
  const taken = await CalendarPeriod.findOne({ company: period.company, _id: { $ne: period._id }, name: { $in: months.map((month) => month.name) } }).session(session);
  if (taken) throw new AppError(409, `Another period is already called ${taken.name}. Rename it first.`);
  const names = `${months[0].name} to ${months.at(-1).name}`;
  const change = { module: 'Calendar period' };
  await recordChange(session, request, { ...change, reference: period.name, document: period._id, before: text(period), after: null, reason: `Split into ${months.length} months: ${names}` });
  await period.deleteOne({ session });
  for (const month of await CalendarPeriod.insertMany(months, { session })) {
    await recordChange(session, request, { ...change, reference: month.name, document: month._id, before: null, after: text(month), reason: `Split from ${period.name}` });
  }
  return months.length;
}

// The dates that a new period starts with: from the day after the last one to the end of that accounting year.
export async function nextPeriod(company) {
  const last = await CalendarPeriod.findOne({ company }).sort('-endDate').lean();
  if (!last) return accountingYear(today());
  const startDate = addDays(last.endDate, 1);
  return { ...accountingYear(startDate), startDate };
}
