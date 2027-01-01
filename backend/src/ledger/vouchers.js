// What happens to a journal voucher in the ledger. Each function runs inside the caller's transaction.
import { recordChange } from '../lib/audit.js';
import { dateText } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import { foreignText, moneyText, rateText } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { BudgetPeriod, Currency, VoucherType } from '../models/lists.js';
import { changeDay, fitAllocations } from './allocations.js';
import { liveEntries, postDocument, reverseEntries } from './posting.js';

const refuse = (message, field) => { throw new AppError(422, message, field && { [field]: message }); };
const net = (lines) => lines.reduce((total, line) => total + line.debit - line.credit, 0);

export async function postVoucher(session, request, books, voucher, reason = '') {
  const type = await VoucherType.findById(voucher.type).session(session);
  // The settlement lines are added below, never typed.
  const typed = await Account.findOne({ _id: { $in: voucher.lines.map((line) => line.account) }, path: books.accounts.branchSettlement }).session(session);
  if (typed) refuse(`${typed.code} ${typed.title} is filled in by the system. Remove that row, and enter the other accounts only.`);
  const { kind, entries } = entriesOf(request, books, voucher, type);
  voucher.postings += 1;
  voucher.state = 'posted';
  const saved = await postDocument(session, request, books, {
    kind,
    typeName: type.title,
    document: voucher._id,
    documentNumber: voucher.number,
    documentDate: voucher.date,
    date: voucher.adjustmentDate,
    version: voucher.postings,
    reason,
    entries,
  });
  if (voucher.closing) await checkClosed(session, books, voucher);
  return saved;
}

export async function unpostVoucher(session, request, books, voucher, reason) {
  const entries = await liveEntries(session, voucher._id);
  const { saved } = await reverseEntries(session, request, books, entries, reason, await changeDay(session, books, voucher._id));
  await fitAllocations(session, request, books, voucher._id, reason);
  voucher.state = 'draft';
  return saved;
}

// Reverses the posted version and posts the corrected one. When the old date is closed, both take today's date, or the
// correction a later one that the user chose.
export async function correctVoucher(session, request, books, voucher, reason) {
  const entries = await liveEntries(session, voucher._id);
  const { saved, date } = await reverseEntries(session, request, books, entries, reason, await changeDay(session, books, voucher._id));
  if (date !== entries[0].date && voucher.adjustmentDate < date) voucher.adjustmentDate = date;
  const posted = await postVoucher(session, request, books, voucher, reason);
  await fitAllocations(session, request, books, voucher._id, reason);
  return [...saved, ...posted];
}

// The parts of a voucher that its ledger entries hold. When none of them changed, nothing is posted again.
export function postedContent(voucher) {
  const lines = voucher.lines.map((line) => [line.branch, line.account, line.debit, line.credit, line.foreignAmount, line.rate, line.description, line.invoiceNumber].map(String));
  return JSON.stringify([voucher.date, voucher.adjustmentDate, voucher.branchRate, voucher.groupRate, lines]);
}

// The entries a voucher posts: one, or one in each branch of a branch settlement.
function entriesOf(request, books, voucher, type) {
  const own = { branch: findBranch(request, voucher.branch), branchRate: voucher.branchRate, groupRate: voucher.groupRate };
  const lines = voucher.toObject().lines.map(({ branch, ...line }) => ({ ...line, branch: String(branch) }));
  const plain = (id) => lines.filter((line) => line.branch === String(id)).map(({ branch, ...line }) => line);
  const others = [...new Set(lines.map((line) => line.branch))].filter((id) => id !== String(voucher.branch));

  if (type.standard !== 'BT') {
    if (others.length) refuse('Only a Branch settlement voucher can have rows in two branches.');
    if (voucher.closing) checkClosingAccounts(books, voucher);
    return { kind: voucher.closing ? 'closing' : 'journal', entries: [{ ...own, lines: plain(voucher.branch) }] };
  }

  const ownLines = plain(voucher.branch);
  if (others.length !== 1 || !ownLines.length) refuse(`A branch settlement needs rows in ${own.branch.name} and in one other branch.`);
  const branch = findBranch(request, others[0]);
  const otherLines = plain(branch._id);
  const amount = net(ownLines);
  if (!amount) refuse(`The rows of ${own.branch.name} already balance, so there is nothing to settle between the branches. Use a journal voucher.`);
  if (amount !== -net(otherLines)) {
    refuse(`${own.branch.name} differs by ${moneyText(Math.abs(amount))} and ${branch.name} by ${moneyText(Math.abs(net(otherLines)))}. The two must be the same amount on opposite sides.`);
  }
  // Each branch records what it now owes the other one, or is owed by it.
  const settle = (other, difference) => ({
    account: other.settlementAccount,
    debit: Math.max(0, -difference),
    credit: Math.max(0, difference),
    description: `Settlement with ${other.name}`,
  });
  return {
    kind: 'settlement',
    entries: [
      { ...own, otherBranch: branch._id, lines: [...ownLines, settle(branch, amount)] },
      // Both halves use the rates of the voucher, so in every currency they cancel out.
      { branch, otherBranch: own.branch._id, groupRate: voucher.groupRate, ...(branch.currency === own.branch.currency && { branchRate: voucher.branchRate }), lines: [...otherLines, settle(own.branch, -amount)] },
    ],
  };
}

function findBranch(request, id) {
  const branch = request.branches.find((item) => item._id.equals(id));
  if (!branch) refuse('A branch of this voucher is not assigned to you, or is switched off. Ask your administrator if you need it.');
  return branch;
}

function checkClosingAccounts(books, voucher) {
  const { openingEquity, profitBroughtForward } = books.accounts;
  if (!voucher.lines.every((line) => openingEquity.equals(line.account) || profitBroughtForward.equals(line.account))) {
    refuse('A closing voucher can only move Opening balance equity to Profit brought forward. Remove the other accounts.');
  }
  if (!voucher.remarks) refuse('Write in Remarks who approved this closing voucher.', 'remarks');
}

async function checkClosed(session, books, voucher) {
  const left = (await balancesOf(session, { company: books.company, branch: voucher.branch, date: { $lte: voucher.adjustmentDate } }, [books.accounts.openingEquity]))[0]?.balance ?? 0;
  if (left) refuse(`After this voucher, Opening balance equity would still hold ${moneyText(Math.abs(left))} ${left > 0 ? 'debit' : 'credit'} on ${dateText(voucher.adjustmentDate)}. A closing voucher must bring it to zero.`);
}

// Debits less credits of each account, over the entries that match.
export function balancesOf(session, match, accounts) {
  return JournalEntry.aggregate([
    { $match: { ...match, 'lines.account': { $in: accounts } } },
    { $unwind: '$lines' },
    { $match: { 'lines.account': { $in: accounts } } },
    { $group: { _id: '$lines.account', balance: { $sum: { $subtract: ['$lines.debit', '$lines.credit'] } } } },
  ]).session(session);
}

// Budgets never stop a posting. The user is told when one is passed.
export async function budgetWarnings(session, books, voucher) {
  const ids = voucher.lines.map((line) => line.account);
  const accounts = await Account.find({ _id: { $in: ids }, type: { $in: ['Assets', 'Expense'] }, 'budgets.0': { $exists: true } }).session(session);
  const date = voucher.adjustmentDate;
  const periods = await BudgetPeriod.find({ company: books.company, startDate: { $lte: date }, endDate: { $gte: date } }).session(session);
  const warnings = [];
  for (const account of accounts) {
    for (const period of periods) {
      const budget = account.budgets.find((item) => item.period.equals(period._id))?.amount;
      if (!budget) continue;
      const [spent] = await balancesOf(session, { company: books.company, date: { $gte: period.startDate, $lte: period.endDate } }, [account._id]);
      if (spent?.balance > budget) warnings.push(`${account.title} is over its ${period.name} budget by ${moneyText(spent.balance - budget)}.`);
    }
  }
  return warnings;
}

const STATES = { draft: 'Draft', posted: 'Posted', deleted: 'Deleted' };

// For the audit trail. Every row is one readable line, so a changed amount shows as old and new.
async function voucherText(session, request, voucher) {
  const type = await VoucherType.findById(voucher.type).session(session);
  const accounts = await Account.find({ _id: { $in: voucher.lines.map((line) => line.account) } }).session(session);
  const currencies = await Currency.find({ code: { $in: accounts.map((account) => account.currency) } }).session(session);
  const rows = voucher.lines.map((line, index) => {
    const account = accounts.find((item) => item._id.equals(line.account));
    const branch = line.branch.equals(voucher.branch) ? '' : request.assignedBranches.find((item) => item._id.equals(line.branch))?.name;
    const amount = line.debit ? `debit ${moneyText(line.debit)}` : `credit ${moneyText(line.credit)}`;
    const foreign = line.foreignAmount && foreignText(line, account?.currency, currencies.find((item) => item.code === account?.currency)?.precision);
    const invoice = line.invoiceNumber && `invoice ${line.invoiceNumber}`;
    return [`Row ${index + 1}`, [`${account?.code} ${account?.title}`, branch, amount, foreign, invoice, line.description].filter(Boolean).join(', ')];
  });
  return {
    'Voucher type': type?.title,
    Status: STATES[voucher.state],
    Locked: voucher.locked ? 'Yes' : 'No',
    Date: dateText(voucher.date),
    'Adjustment date': dateText(voucher.adjustmentDate),
    Total: moneyText(voucher.total),
    'Closing voucher': voucher.closing ? 'Yes' : 'No',
    Reference: voucher.reference,
    'Ticket no.': voucher.ticketNumber,
    'Cheque number': voucher.chequeNumber,
    'Cheque status': voucher.chequeStatus,
    'Branch exchange rate': rateText(voucher.branchRate),
    'Group exchange rate': rateText(voucher.groupRate),
    Remarks: voucher.remarks,
    ...Object.fromEntries(rows),
  };
}

// Runs `work` on a voucher, saves it, and records what changed in the same transaction. `work` returns the ledger entries it made.
export async function changeVoucher(session, request, voucher, { action, reason = '' }, work) {
  const before = voucher.isNew ? null : await voucherText(session, request, voucher);
  const saved = await work() || [];
  voucher.total = voucher.lines.reduce((total, line) => total + line.debit, 0);
  await voucher.save({ session });
  await recordChange(session, request, {
    module: 'Journal voucher',
    reference: voucher.number,
    document: voucher._id,
    action,
    before,
    after: await voucherText(session, request, voucher),
    reason,
    branch: request.assignedBranches.find((branch) => branch._id.equals(voucher.branch)),
    ...(saved.length && { version: voucher.postings, entries: saved.map((entry) => entry.number) }),
  });
  return saved;
}
