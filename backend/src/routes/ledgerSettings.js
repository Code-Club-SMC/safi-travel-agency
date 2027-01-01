import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { companyOf, openBooks } from '../ledger/books.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { lostChargeAccount } from '../ledger/chargeRules.js';
import { setOpenings } from '../ledger/openings.js';
import { movePartyOpenings } from '../ledger/partyOpenings.js';
import { nextPeriod } from '../ledger/closing.js';
import { isUnder, moneyControls } from '../ledger/posting.js';
import { mustBeFreePrefix, NUMBERING_PREFIXES } from '../ledger/prefixes.js';
import { recordChange } from '../lib/audit.js';
import { dateText } from '../lib/dates.js';
import { AppError, fieldError } from '../lib/errors.js';
import { check, id, optionalDay, optionalText, text } from '../lib/validate.js';
import { mayUseType, requireRight } from '../middleware/access.js';
import { Account, ACCOUNT_TYPES } from '../models/Account.js';
import { Allocation } from '../models/Allocation.js';
import { Books, SCHEMES } from '../models/Books.js';
import { Branch } from '../models/Branch.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { Party } from '../models/Party.js';
import { BudgetPeriod, Currency, VoucherType } from '../models/lists.js';
import { PartyOpening } from '../models/PartyOpening.js';
import { Voucher } from '../models/Voucher.js';
import { LEDGER_RIGHTS, SALES_LEDGER_RIGHTS } from '../resources.js';
import { subsidiaryText } from './accounts.js';
import { needsReason } from './records.js';

export const ledgerSettingRoutes = Router();

const edit = { version: z.number().optional(), reason: optionalText('Reason') };

// Saves one part of the settings: checks the version, runs `work`, and records what changed.
export async function saveSettings(request, module, { version, reason }, describe, work) {
  await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    if (books.settingsVersion !== version) throw new AppError(409, 'Someone else changed the settings after you opened this page. Reload it and make your change again.');
    const before = await describe(session, books);
    await work(session, books);
    books.settingsVersion += 1;
    await closeBooks(session, books);
    await recordChange(session, request, { module, reference: request.branch.company.name, document: books._id, before, after: await describe(session, books), reason });
  });
}
export const loadBooks = (request) => Books.findOne({ company: companyOf(request) }).lean();

// ---------- What the forms and filters choose from ----------
ledgerSettingRoutes.get('/options', requireRight(...LEDGER_RIGHTS, ...SALES_LEDGER_RIGHTS), async (request, response) => {
  const company = companyOf(request);
  const [books, accounts, currencies, budgetPeriods, voucherTypes] = await Promise.all([
    loadBooks(request),
    Account.find({ company }).sort('code').select('code title type isControl parent path currency active branches').lean(),
    Currency.find({ active: true }).sort('name').select('code name symbol precision').lean(),
    BudgetPeriod.find({ company }).sort('-startDate').select('name startDate endDate').lean(),
    VoucherType.find({ company }).sort('title').select('title prefix kind standard ticket bank').lean(),
  ]);
  response.json({
    accounts, currencies, budgetPeriods, voucherTypes: voucherTypes.filter((type) => mayUseType(request, type._id)), setup: books.accounts, moneyControls: await moneyControls(null, books), nextPeriod: await nextPeriod(company), goLive: books.goLive, currency: request.branch.company.currency,
  });
});

// ---------- Account setup ----------
const SETUP = {
  customer: 'Customer', supplier: 'Supplier', voidCharge: 'Void charge', selfCancellation: 'Self cancellation', openingEquity: 'Opening balance equity', exchangeDifference: 'Exchange difference',
  cash: 'Cash account', bank: 'Bank account', currentAssets: 'Current assets', fixedAssets: 'Fixed assets', shortTermLiabilities: 'Short-term liabilities',
  longTermLiabilities: 'Long-term liabilities', capital: 'Capital', income: 'Income', expense: 'Expense',
  profitBroughtForward: 'Profit brought forward', accumulatedDepreciation: 'Accumulated depreciation', branchSettlement: 'Branch settlement',
  advances: 'Advances and deposits', otherLiabilities: 'Other liabilities', seatBlocks: 'Seat blocks',
  salaryExpenses: 'Salary expenses', discountGiven: 'Discount given', withholdingTax: 'Withholding tax', officerCommission: 'Sales officer commission',
};
const SUBSIDIARY = ['voidCharge', 'selfCancellation', 'openingEquity', 'exchangeDifference', 'profitBroughtForward', 'seatBlocks', 'discountGiven', 'withholdingTax', 'officerCommission'];
// Postings were already checked against these, so they stay once something is posted on or under them.
const FIXED_ONCE_USED = ['customer', 'supplier', 'cash', 'bank', 'openingEquity', 'profitBroughtForward', 'branchSettlement', 'fixedAssets', 'accumulatedDepreciation', 'seatBlocks'];
// The accounts of customers, suppliers, and officers and staff must all stay under one heading each.
const PARTY_HEADINGS = ['customer', 'supplier', 'otherLiabilities'];
const setupSchema = z.object({ ...edit, goLive: optionalDay, ...Object.fromEntries(Object.entries(SETUP).map(([key, label]) => [key, id(label)])) });

async function setupText(session, books) {
  const chosen = await Account.find({ _id: { $in: Object.keys(SETUP).map((key) => books.accounts[key]) } }).session(session);
  const name = (key) => { const account = chosen.find((item) => item._id.equals(books.accounts[key])); return account && `${account.code} ${account.title}`; };
  return { 'Go-live date': dateText(books.goLive), ...Object.fromEntries(Object.entries(SETUP).map(([key, label]) => [label, name(key)])) };
}

ledgerSettingRoutes.get('/account-setup', requireRight('account-setup:view'), async (request, response) => {
  const books = await loadBooks(request);
  response.json({ version: books.settingsVersion, goLive: books.goLive, accounts: books.accounts });
});
ledgerSettingRoutes.put('/account-setup', requireRight('account-setup:update'), async (request, response) => {
  const { goLive, version, reason, ...input } = check(setupSchema, request.body);
  await saveSettings(request, 'Account setup', { version, reason }, setupText, async (session, books) => {
    for (const [key, label] of Object.entries(SETUP)) {
      const old = await Account.findById(books.accounts[key]).session(session);
      if (old?._id.equals(input[key])) continue;
      const account = await Account.findOne({ _id: input[key], company: books.company }).session(session);
      if (account?.isControl !== !SUBSIDIARY.includes(key)) throw fieldError(key, `Choose a ${SUBSIDIARY.includes(key) ? 'subsidiary' : 'control'} account from the list.`);
      const type = old?.type ?? { selfCancellation: 'Income', advances: 'Assets', otherLiabilities: 'Liability', seatBlocks: 'Assets', salaryExpenses: 'Expense', discountGiven: 'Expense', withholdingTax: 'Assets', officerCommission: 'Expense' }[key];
      if (account.type !== type) throw fieldError(key, `${label} must stay under ${type}.`);
      if (old && FIXED_ONCE_USED.includes(key)) {
        const under = await Account.find({ $or: [{ _id: old._id }, { path: old._id }] }).distinct('_id').session(session);
        if (key === 'branchSettlement' || await JournalEntry.exists({ 'lines.account': { $in: under } }).session(session)) throw fieldError(key, `${old.title} is already in use, so ${label} cannot change.`);
      }
      if (old && PARTY_HEADINGS.includes(key)) {
        const under = await Account.find({ path: old._id }).distinct('_id').session(session);
        const party = await Party.findOne({ company: books.company, account: { $in: under } }).session(session);
        if (party) throw fieldError(key, `${party.name} has an account under ${old.title}, so ${label} cannot change.`);
      }
      books.accounts[key] = account._id;
    }
    const depreciation = await Account.findById(books.accounts.accumulatedDepreciation).session(session);
    if (!isUnder(depreciation, books.accounts.fixedAssets)) {
      throw fieldError('fixedAssets', `${depreciation.code} ${depreciation.title} must be under this account, or the fixed assets report would leave out the depreciation.`);
    }
    await checkChargeHeadings(session, books);
    if (goLive !== books.goLive) await changeGoLive(session, request, books, goLive, reason);
  });
  response.status(204).end();
});

// Charges can post to every account under these two headings, so neither may hold money, a party, seat blocks or a fixed asset.
// And what charges already use must stay allowed.
async function checkChargeHeadings(session, books) {
  const { accounts } = books;
  const special = await Account.find({ _id: { $in: [...await moneyControls(session, books), ...['customer', 'supplier', 'branchSettlement', 'seatBlocks', 'fixedAssets', 'capital'].map((key) => accounts[key])] } }).session(session);
  for (const key of ['advances', 'otherLiabilities']) {
    const heading = await Account.findById(accounts[key]).session(session);
    const other = special.find((account) => account._id.equals(heading._id) || isUnder(account, heading._id) || isUnder(heading, account._id));
    if (other) throw fieldError(key, `Charges can post to every account under this heading, so it cannot be shared with ${other.code} ${other.title}. Choose another heading.`);
  }
  const seatBlocks = special.find((account) => account._id.equals(accounts.seatBlocks));
  const holder = special.find((account) => isUnder(seatBlocks, account._id));
  if (holder) throw fieldError('seatBlocks', `Seat blocks cannot be an account under ${holder.code} ${holder.title}. Choose another one.`);
  const lost = await lostChargeAccount(session, books);
  if (lost) throw fieldError(lost.key, `${lost.account.code} ${lost.account.title} is used by ${lost.use}, and could not be used there any more. Change that first.`);
}

// Opening balances are dated the day before go-live, so a new date moves all of them.
async function changeGoLive(session, request, books, goLive, reason) {
  if (await Voucher.exists({ company: books.company, closing: true, state: 'posted' }).session(session)) {
    throw fieldError('goLive', 'A closing voucher is already posted, so the go-live date cannot change.');
  }
  // Nothing but opening balances may stay before the first day. An entry may, when its reversal is there too.
  const early = await JournalEntry.find({ company: books.company, kind: { $nin: ['opening', 'closing'] }, date: { $lt: goLive } }).select('documentNumber reverses').session(session).lean();
  const reversed = new Set(early.map((entry) => String(entry.reverses)));
  const left = early.find((entry) => !entry.reverses && !reversed.has(String(entry._id)));
  if (left) {
    const reversal = await JournalEntry.findOne({ reverses: left._id }).session(session).lean();
    throw fieldError('goLive', reversal
      ? `${left.documentNumber} was cancelled on ${dateText(reversal.date)}, so it still counts before this date. Choose an earlier date.`
      : `${left.documentNumber} is already posted before this date. Choose an earlier date, or unpost it first.`);
  }
  // A balance that was changed while its date was closed is split over two dates, so it cannot move.
  const late = await JournalEntry.find({ company: books.company, kind: 'opening', reverses: { $ne: null }, date: { $gte: goLive } }).select('date lines reverses').populate('reverses', 'date').session(session).lean();
  const split = late.find((entry) => entry.date > entry.reverses.date);
  if (split) {
    // The entry holds the account itself and Opening balance equity.
    const line = split.lines.find(({ account }) => !account.equals(books.accounts.openingEquity));
    const { code, title } = await Account.findById(line.account).session(session).lean();
    throw fieldError('goLive', `The opening balance of ${code} ${title} was changed on ${dateText(split.date)}, when its own date was closed. It cannot move, so the go-live date cannot change.`);
  }

  const settled = await Allocation.findOne({ company: books.company, date: { $lt: goLive } }).session(session).lean();
  if (settled) throw fieldError('goLive', `${settled.credit.number} was allocated to ${settled.debit.number} on ${dateText(settled.date)}, which is before this date. Choose an earlier date.`);

  books.goLive = goLive;
  const accounts = await Account.find({ company: books.company, 'openings.0': { $exists: true } }).sort('code').session(session);
  if (!accounts.length && !await PartyOpening.exists({ company: books.company, deleted: false }).session(session)) return;
  if (!goLive) throw fieldError('goLive', 'Opening balances are dated from this date, so it cannot be empty.');
  needsReason(reason);
  const branches = await Branch.find({ company: books.company }).session(session).lean();
  for (const account of accounts) {
    const wanted = account.openings.map((item) => item.toObject());
    const before = await subsidiaryText(session, account);
    const entries = await setOpenings(session, request, books, account, wanted, { reason, branches, redate: true });
    await account.save({ session });
    await recordChange(session, request, {
      module: 'Subsidiary account', reference: account.code, document: account._id, before, after: await subsidiaryText(session, account), reason,
      version: account.openingVersion, entries: entries.map((entry) => entry.number),
    });
  }
  await movePartyOpenings(session, request, books, reason);
}

// ---------- Numbering scheme ----------
const prefix = (label) => text(label, 6).toUpperCase().regex(/^[A-Z]+$/, 'Use letters only, such as SI.');
const scheme = z.enum(SCHEMES, 'Choose a scheme from the list.');
const TYPE_PREFIXES = { debitMemoPrefix: ['Debit memo prefix', 'DN'], creditMemoPrefix: ['Credit memo prefix', 'CN'], fundTransferPrefix: ['Fund transfer prefix', 'FT'] };
const numberingSchema = z.object({
  ...edit,
  invoiceScheme: scheme,
  voucherScheme: scheme,
  ...Object.fromEntries([...Object.entries(NUMBERING_PREFIXES), ...Object.entries(TYPE_PREFIXES).map(([key, [label]]) => [key, label])].map(([key, label]) => [key, prefix(label)])),
  decimals: z.number('Decimal precision is required.').int().min(0, 'Enter 0, 1 or 2.').max(2, 'Enter 0, 1 or 2.'),
});

// These prefixes are those of the voucher types that the system itself uses.
const standardType = (session, books, standard) => VoucherType.findOne({ company: books.company, standard }).session(session);
async function typePrefixes(session, books, nameOf) {
  const prefixes = {};
  for (const entry of Object.entries(TYPE_PREFIXES)) prefixes[nameOf(entry)] = (await standardType(session, books, entry[1][1])).prefix;
  return prefixes;
}
async function numberingText(session, books) {
  const { numbering } = books;
  return {
    'Invoice scheme': numbering.invoiceScheme,
    'Voucher scheme': numbering.voucherScheme,
    ...Object.fromEntries(Object.entries(NUMBERING_PREFIXES).map(([key, label]) => [label, numbering[key]])),
    ...await typePrefixes(session, books, ([, [label]]) => label),
    'Decimal precision': numbering.decimals,
  };
}

ledgerSettingRoutes.get('/numbering-scheme', requireRight('numbering-scheme:view'), async (request, response) => {
  const books = await loadBooks(request);
  response.json({ version: books.settingsVersion, ...books.numbering, ...await typePrefixes(null, books, ([key]) => key) });
});
ledgerSettingRoutes.put('/numbering-scheme', requireRight('numbering-scheme:update'), async (request, response) => {
  const { version, reason, ...input } = check(numberingSchema, request.body);
  const prefixes = Object.keys({ ...NUMBERING_PREFIXES, ...TYPE_PREFIXES });
  for (const key of prefixes) {
    if (prefixes.some((other) => other !== key && input[other] === input[key])) throw fieldError(key, `${input[key]} is used twice. Each kind of document needs its own prefix.`);
  }
  await saveSettings(request, 'Numbering scheme', { version, reason }, numberingText, async (session, books) => {
    for (const key of Object.keys(NUMBERING_PREFIXES)) await mustBeFreePrefix(session, books, input[key], key, { setting: key });
    for (const [key, [, standard]] of Object.entries(TYPE_PREFIXES)) {
      const type = await standardType(session, books, standard);
      if (type.prefix === input[key]) continue;
      await mustBeFreePrefix(session, books, input[key], key, { type: type._id });
      await type.set({ prefix: input[key] }).save({ session });
    }
    for (const key of ['invoiceScheme', 'voucherScheme', 'decimals', ...Object.keys(NUMBERING_PREFIXES)]) books.numbering[key] = input[key];
  });
  response.status(204).end();
});

// ---------- Date lock ----------
const isLocking = ({ active, invoices, refunds }) => active || invoices || refunds;
const lockSchema = z.object({ ...edit, from: optionalDay, to: optionalDay, active: z.boolean(), invoices: z.boolean().default(false), refunds: z.boolean().default(false) })
  .refine((input) => !isLocking(input) || input.from, { path: ['from'], message: 'Date lock start is required.' })
  .refine((input) => !isLocking(input) || input.to, { path: ['to'], message: 'Date lock end is required.' })
  .refine((input) => !input.from || !input.to || input.from <= input.to, { path: ['to'], message: 'The end must be the same as or after the start.' });
const lockText = async (session, { voucherLock }) => ({ 'Date lock start': dateText(voucherLock.from), 'Date lock end': dateText(voucherLock.to), 'Lock vouchers': voucherLock.active ? 'Yes' : 'No', 'Lock invoices': voucherLock.invoices ? 'Yes' : 'No', 'Lock refund invoices': voucherLock.refunds ? 'Yes' : 'No' });

ledgerSettingRoutes.get('/date-lock', requireRight('date-lock:view'), async (request, response) => {
  const books = await loadBooks(request);
  response.json({ version: books.settingsVersion, invoices: false, refunds: false, ...books.voucherLock });
});
ledgerSettingRoutes.put('/date-lock', requireRight('date-lock:update'), async (request, response) => {
  const { version, reason, ...input } = check(lockSchema, request.body);
  await saveSettings(request, 'Date lock', { version, reason }, lockText, async (session, books) => {
    if (isLocking(books.voucherLock)) needsReason(reason); // changing it may open dates again
    books.voucherLock = input;
  });
  response.status(204).end();
});

// ---------- Our bank details below a customer's statement ----------
const footerSchema = z.object({ ...edit, bank: optionalText('Bank', 100), title: optionalText('Account title', 100), number: optionalText('Account no.', 50), active: z.boolean() });
const footerText = async (session, { statementFooter: footer }) => ({ Bank: footer.bank, 'Account title': footer.title, 'Account no.': footer.number, 'Show footer': footer.active ? 'Yes' : 'No' });

ledgerSettingRoutes.get('/statement-footer', requireRight('statement-footer:view'), async (request, response) => {
  const books = await loadBooks(request);
  response.json({ version: books.settingsVersion, bank: '', title: '', number: '', active: false, ...books.statementFooter });
});
ledgerSettingRoutes.put('/statement-footer', requireRight('statement-footer:update'), async (request, response) => {
  const { version, reason, ...input } = check(footerSchema, request.body);
  if (input.active && !(input.bank && input.number)) throw fieldError(input.bank ? 'number' : 'bank', 'Fill in the bank and the account number before you show the footer.');
  await saveSettings(request, 'Statement footer', { version, reason }, footerText, async (session, books) => { books.statementFooter = input; });
  response.status(204).end();
});

// ---------- Financial report setup ----------
const headingText = async (session, books) => Object.fromEntries(ACCOUNT_TYPES.map((type) => [type, books.hiddenHeadings.includes(type) ? 'Hidden' : 'Shown']));

ledgerSettingRoutes.get('/financial-report-setup', requireRight('financial-report-setup:view'), async (request, response) => {
  const books = await loadBooks(request);
  response.json({ version: books.settingsVersion, headings: ACCOUNT_TYPES, hidden: books.hiddenHeadings });
});
ledgerSettingRoutes.put('/financial-report-setup', requireRight('financial-report-setup:update'), async (request, response) => {
  const input = check(z.object({ ...edit, hidden: z.array(z.enum(ACCOUNT_TYPES)) }), request.body);
  await saveSettings(request, 'Financial report setup', input, headingText, async (session, books) => { books.hiddenHeadings = input.hidden; });
  response.status(204).end();
});

// ---------- Branch settlement ----------
async function settlementText(session, books) {
  const branches = await Branch.find({ company: books.company }).sort('name').populate('settlementAccount').session(session);
  return Object.fromEntries(branches.map((branch) => [branch.name, branch.settlementAccount && `${branch.settlementAccount.code} ${branch.settlementAccount.title}`]));
}

ledgerSettingRoutes.get('/branch-settlement', requireRight('branch-settlement:view'), async (request, response) => {
  const books = await loadBooks(request);
  const branches = await Branch.find({ company: books.company }).sort('name').select('code name settlementAccount').lean();
  response.json({ version: books.settingsVersion, branches });
});
ledgerSettingRoutes.put('/branch-settlement', requireRight('branch-settlement:update'), async (request, response) => {
  const { items, ...input } = check(z.object({ ...edit, items: z.array(z.object({ branch: id('Branch'), account: id('Account') })) }), request.body);
  await saveSettings(request, 'Branch settlement', input, settlementText, async (session, books) => {
    const branches = await Branch.find({ company: books.company }).session(session);
    for (const branch of branches) {
      const chosen = items.find((item) => branch._id.equals(item.branch))?.account;
      if (!chosen || branch.settlementAccount?.equals(chosen)) continue;
      const account = await Account.findOne({ _id: chosen, company: books.company, isControl: false }).session(session);
      if (!account || !isUnder(account, books.accounts.branchSettlement)) throw fieldError(`account.${branch._id}`, 'Choose an account under Branch settlement.');
      if (branch.settlementAccount && await JournalEntry.exists({ 'lines.account': branch.settlementAccount }).session(session)) {
        throw fieldError(`account.${branch._id}`, `${branch.name} already has settlements, so its account cannot change.`);
      }
      branch.settlementAccount = account._id;
      await branch.save({ session });
    }
    const used = branches.map((branch) => String(branch.settlementAccount));
    const twice = branches.find((branch, index) => used.indexOf(String(branch.settlementAccount)) !== index);
    if (twice) throw fieldError(`account.${twice._id}`, 'Each branch needs its own settlement account.');
  });
  response.status(204).end();
});
