import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { companyOf, nextCode, openBooks } from '../ledger/books.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { draftsWith } from '../ledger/receipts.js';
import { isControlCode, parentCode, prefixOf } from '../ledger/chart.js';
import { openingDate, openingText, setOpenings } from '../ledger/openings.js';
import { chargeUse, isChargeAccount } from '../ledger/chargeRules.js';
import { balancesByBranch } from '../ledger/partyBalance.js';
import { recordChange } from '../lib/audit.js';
import { dateText } from '../lib/dates.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { listPage } from '../lib/list.js';
import { convert, MAX_AMOUNT, MAX_RATE, moneyText } from '../lib/money.js';
import { amount, check, id, optionalDay, optionalText, readReason, text } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { AuditLog } from '../models/AuditLog.js';
import { Booking } from '../models/Booking.js';
import { Refund } from '../models/Refund.js';
import { Books } from '../models/Books.js';
import { Branch } from '../models/Branch.js';
import { ChequeBook } from '../models/ChequeBook.js';
import { OpeningCheque } from '../models/OpeningCheque.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { BudgetPeriod, Currency, PeriodClosing } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { Voucher } from '../models/Voucher.js';

const code = text('Account code').regex(/^\d{10}$/, 'Enter 10 digits.');
const common = { reason: optionalText('Reason'), code, title: text('Title'), parent: id('Parent account') };
const controlSchema = z.object(common);
// One opening balance for each branch.
export const openingRows = z.array(z.object({
  branch: id('Branch'),
  side: z.enum(['debit', 'credit']),
  amount: amount('Opening balance'),
  foreignAmount: z.number().int().min(0).max(MAX_AMOUNT).nullable(),
  rate: z.number().int().min(1).max(MAX_RATE).nullable(),
})).max(200);
const subsidiarySchema = z.object({
  ...common,
  currency: text('Currency', 3),
  active: z.boolean(),
  personal: z.boolean().default(false),
  branches: z.array(id('Branch')).min(1, 'Assign at least one branch.').transform((ids) => [...new Set(ids)]),
  postingFrom: optionalDay,
  postingTo: optionalDay,
  budgets: z.array(z.object({ period: id('Budget period'), amount: amount('Budget amount') })).max(200),
  openings: openingRows,
}).refine((input) => !input.postingFrom || !input.postingTo || input.postingFrom <= input.postingTo, { path: ['postingTo'], message: 'The end date must be the same as or after the start date.' });

const inUse = (message) => { throw new AppError(409, message); };
export const label = (account) => `${account.code} ${account.title}`;
export const PARTY_NAMES = { customer: 'customer', supplier: 'supplier', officer: 'sales officer', staff: 'staff member' };

async function findParent(session, books, parentId) {
  const parent = await Account.findOne({ _id: parentId, company: books.company, isControl: true }).session(session);
  if (!parent) throw fieldError('parent', 'Choose a control account from the list.');
  return parent;
}

// A code must sort directly under its parent, or the reports would show it in the wrong place.
async function checkCode(session, books, parent, newCode, accountId) {
  const controls = await Account.find({ company: books.company, isControl: true, _id: { $ne: accountId } }).distinct('code').session(session);
  if (parentCode(newCode, controls) !== parent.code) {
    const other = controls.includes(newCode) ? newCode : parentCode(newCode, controls);
    throw fieldError('code', newCode.startsWith(prefixOf(parent.code)) ? `This code belongs under ${other}. Choose another code or parent.` : `Codes under ${label(parent)} start with ${prefixOf(parent.code)}.`);
  }
}

const place = (parent) => ({ parent: parent._id, path: [...parent.path, parent._id], type: parent.type });

// ---------- Control accounts ----------
export const controlAccountRoutes = Router();

const controlText = (account, parent) => ({ 'Account code': account.code, Title: account.title, 'Parent account': parent ? label(parent) : '', 'Account type': account.type });

controlAccountRoutes.get('/', requireRight('control-accounts:view'), async (request, response) => {
  const list = await listPage(Account, request.query, { filter: { company: companyOf(request), isControl: true }, searchIn: ['title', 'code'], sort: { code: 1 }, select: 'code title type parent path __v' });
  await Account.populate(list.rows, { path: 'parent', select: 'code title' });
  response.json(list);
});

async function saveControl(request, accountId, body) {
  const { reason, parent: parentId, ...input } = check(controlSchema, body);
  if (!isControlCode(input.code)) throw fieldError('code', 'A control account ends in six zeros, such as 5340000000.');
  await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const account = accountId ? await loadForEdit(session, Account, accountId, body.version, 'account') : null;
    if (account && (!account.company.equals(books.company) || !account.isControl)) throw notFound('account');
    const parent = account && !account.parent ? null : await findParent(session, books, parentId);
    if (account?.parent && !account.parent.equals(parent._id)) throw fieldError('parent', 'The parent account cannot change after saving.');
    if (account && input.code !== account.code && (!parent || await Account.exists({ parent: account._id }).session(session))) {
      throw fieldError('code', 'This account has accounts under it, so its code cannot change.');
    }
    if (parent && input.code !== account?.code) {
      await checkCode(session, books, parent, input.code, account?._id);
      const inside = await Account.findOne({ company: books.company, code: new RegExp(`^${prefixOf(input.code)}`), _id: { $ne: account?._id } }).session(session);
      if (inside) throw fieldError('code', `${label(inside)} already uses this range of codes. Choose another code.`);
    }
    const before = account && controlText(account, parent);
    const saved = account ?? new Account({ company: books.company, isControl: true, currency: request.branch.company.currency, ...place(parent) });
    await saved.set(input).save({ session });
    await recordChange(session, request, { module: 'Control account', reference: saved.code, document: saved._id, before, after: controlText(saved, parent), reason });
  });
}
controlAccountRoutes.post('/', requireRight('control-accounts:create'), async (request, response) => {
  await saveControl(request, null, request.body);
  response.status(201).end();
});
controlAccountRoutes.put('/:id', requireRight('control-accounts:update'), async (request, response) => {
  await saveControl(request, request.params.id, request.body);
  response.status(204).end();
});

// An account that something depends on cannot be deleted.
export async function mustBeUnused(session, books, account) {
  if (await JournalEntry.exists({ 'lines.account': account._id }).session(session)) inUse(`${label(account)} has postings, so it cannot be deleted. Switch it off instead.`);
  if (await Voucher.exists({ 'lines.account': account._id, state: 'draft' }).session(session)) inUse(`${label(account)} is on a draft voucher. Remove it there first.`);
  const receipt = await draftsWith(session, account._id);
  if (receipt) inUse(`${label(account)} is on the draft receipt ${receipt.number}. Remove it there first.`);
  if (await ChequeBook.exists({ account: account._id }).session(session)) inUse(`${label(account)} has a cheque book. Delete that first.`);
  if (await OpeningCheque.exists({ account: account._id }).session(session)) inUse(`${label(account)} has cheques from before go-live. Delete those first.`);
  if (Object.values(books.accounts.toObject()).some((used) => account._id.equals(used))) inUse(`${label(account)} is chosen on the Account setup page. Choose another account there first.`);
  if (await Branch.exists({ settlementAccount: account._id }).session(session)) inUse(`${label(account)} is the settlement account of a branch, so it cannot be deleted.`);
  if (await PeriodClosing.exists({ account: account._id }).session(session)) inUse(`${label(account)} has a period closing. Delete that first.`);
  const booking = await Booking.findOne({ removed: false, $or: ['charges.debit', 'charges.credit', 'officer.account', 'officer.expense'].map((field) => ({ [field]: account._id })) }).populate('invoice', 'number').session(session);
  if (booking) inUse(`${label(account)} is on ${booking.invoice.number}, so it cannot be deleted. Switch it off instead.`);
  const refund = await Refund.findOne({ $or: ['charges.debit', 'charges.credit', 'officer.account', 'officer.expense'].map((field) => ({ [`rows.${field}`]: account._id })) }).session(session);
  if (refund) inUse(`${label(account)} is on ${refund.number}, so it cannot be deleted. Switch it off instead.`);
  const use = await chargeUse(session, account);
  if (use) inUse(`${label(account)} is used by ${use}. Choose another account there first.`);
}

async function deleteAccount(request, isControl) {
  await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const account = await loadForEdit(session, Account, request.params.id, request.body?.version, 'account');
    if (!account.company.equals(books.company) || account.isControl !== isControl) throw notFound('account');
    if (isControl && await Account.exists({ parent: account._id }).session(session)) inUse(`${label(account)} has accounts under it. Delete those first.`);
    const party = await Party.findOne({ account: account._id }).session(session);
    if (party) inUse(`${label(account)} belongs to the ${PARTY_NAMES[party.kind]} ${party.name}, so it cannot be deleted here.`);
    await mustBeUnused(session, books, account);
    await recordChange(session, request, {
      module: isControl ? 'Control account' : 'Subsidiary account', reference: account.code, document: account._id,
      before: { 'Account code': account.code, Title: account.title, 'Account type': account.type }, after: null, reason: readReason(request.body),
    });
    await account.deleteOne({ session });
  });
}
controlAccountRoutes.delete('/:id', requireRight('control-accounts:delete'), async (request, response) => {
  await deleteAccount(request, true);
  response.status(204).end();
});

// ---------- Subsidiary accounts ----------
export const subsidiaryAccountRoutes = Router();

subsidiaryAccountRoutes.get('/', requireRight('subsidiary-accounts:view'), async (request, response) => {
  const list = await listPage(Account, request.query, { filter: { company: companyOf(request), isControl: false }, searchIn: ['title', 'code'], sort: { code: 1 }, select: 'code title type parent currency active __v' });
  await Account.populate(list.rows, { path: 'parent', select: 'code title' });
  const openings = await balancesByBranch(list.rows.map((row) => row._id), { kind: 'opening' }); // those of customers and suppliers too
  response.json({
    total: list.total,
    rows: list.rows.map((row) => ({ ...row, opening: openings.filter((item) => item.account.equals(row._id)).reduce((total, item) => total + item.balance, 0) })),
  });
});

subsidiaryAccountRoutes.get('/next-code/:parent', requireRight('subsidiary-accounts:create'), async (request, response) => {
  const parent = await findParent(null, { company: companyOf(request) }, request.params.parent);
  response.json({ code: await nextCode(null, parent) });
});

subsidiaryAccountRoutes.get('/:id', requireRight('subsidiary-accounts:view'), async (request, response) => {
  const account = await Account.findOne({ _id: request.params.id, company: companyOf(request), isControl: false }).lean();
  if (!account) throw notFound('account');
  const party = await Party.findOne({ account: account._id }).select('kind name').lean();
  response.json({ ...account, party, history: await AuditLog.find({ document: account._id }).sort('at _id').lean() });
});

export async function subsidiaryText(session, account) {
  const [parent, branches, currency, periods] = [
    await Account.findById(account.parent).session(session),
    await Branch.find({ company: account.company }).session(session),
    await Currency.findOne({ code: account.currency }).session(session),
    await BudgetPeriod.find({ _id: { $in: account.budgets.map((item) => item.period) } }).session(session),
  ];
  const budgets = account.budgets.map((item) => [`Budget ${periods.find((period) => period._id.equals(item.period))?.name}`, moneyText(item.amount)]);
  return {
    'Account code': account.code,
    Title: account.title,
    'Parent account': label(parent),
    'Account type': account.type,
    Currency: account.currency,
    Active: account.active ? 'Yes' : 'No',
    'Belongs to a person or business': account.personal ? 'Yes' : undefined, // the account of a customer or staff member has no such tick
    Branches: branches.filter((branch) => account.branches.some((one) => one.equals(branch._id))).map((branch) => branch.name).join(', '),
    'Posting from': dateText(account.postingFrom),
    'Posting to': dateText(account.postingTo),
    ...Object.fromEntries(budgets),
    ...openingText(account, branches, currency.precision),
  };
}

// Only branches of this company, and only the user's own, can be added or removed.
export async function checkBranches(session, request, books, account, wanted) {
  const company = await Branch.find({ company: books.company }).distinct('_id').session(session);
  if (!wanted.every((one) => company.some((branch) => branch.equals(one)))) throw fieldError('branches', 'Choose branches of this company only.');
  const old = (account?.branches ?? []).map(String);
  const removed = old.filter((one) => !wanted.includes(one));
  const mine = request.branches.map((branch) => String(branch._id));
  if (![...removed, ...wanted.filter((one) => !old.includes(one))].every((one) => mine.includes(one))) {
    throw fieldError('branches', 'You can only add or remove your own branches.');
  }
  if (removed.length && await JournalEntry.exists({ branch: { $in: removed }, 'lines.account': account._id }).session(session)) {
    throw fieldError('branches', 'This account has postings in a branch that you removed. Assign it again.');
  }
}

// The company amount of a foreign opening balance is worked out here, never taken from the browser.
export function readOpenings(openings, input, currency, companyCurrency) {
  return openings.filter((item) => item.amount || item.foreignAmount).map((item) => {
    if (!input.branches.includes(item.branch)) throw fieldError('openings', 'An opening balance is on a branch that is not assigned to this account.');
    if (input.currency === companyCurrency) return { ...item, foreignAmount: null, rate: null };
    if (!item.foreignAmount || !item.rate) throw fieldError('openings', `Enter the ${input.currency} amount and the exchange rate.`);
    const worth = convert(item.foreignAmount, item.rate, currency.precision);
    if (!worth) throw fieldError('openings', `This opening balance is less than the smallest ${companyCurrency} amount. Check the rate.`);
    return { ...item, amount: worth };
  });
}

async function saveSubsidiary(request, accountId, body) {
  const { reason, parent: parentId, openings, ...input } = check(subsidiarySchema, body);
  if (isControlCode(input.code)) throw fieldError('code', 'Codes ending in six zeros are for control accounts.');
  return inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const account = accountId ? await loadForEdit(session, Account, accountId, body.version, 'account') : null;
    if (account && (!account.company.equals(books.company) || account.isControl)) throw notFound('account');
    const parent = await findParent(session, books, parentId);
    if (account && !account.parent.equals(parent._id)) throw fieldError('parent', 'The parent account cannot change after saving.');
    if (account && account.currency !== input.currency) throw fieldError('currency', 'The currency cannot change after saving.');
    if (!account && parent._id.equals(books.accounts.branchSettlement)) throw fieldError('parent', 'Settlement accounts are opened by the system, one for each branch.');
    const currency = await Currency.findOne({ code: input.currency }).session(session);
    if (!currency || (!account && !currency.active)) throw fieldError('currency', 'Choose an active currency from the list.');
    if (input.code !== account?.code) await checkCode(session, books, parent, input.code, account?._id);
    await checkBranches(session, request, books, account, input.branches);
    // The name, the branches and the opening balance of a party are changed on its own page, where the history is kept.
    const party = account && await Party.findOne({ account: account._id }).session(session);
    const onItsPage = party && `This account belongs to the ${PARTY_NAMES[party.kind]} ${party.name}. Change this on the page of the ${PARTY_NAMES[party.kind]}.`;
    if (party && input.title !== account.title) throw fieldError('title', onItsPage);
    if (party && [...input.branches].sort().join() !== account.branches.map(String).sort().join()) throw fieldError('branches', onItsPage);
    const use = account?.active && !input.active && await chargeUse(session, account);
    if (use) throw fieldError('active', `This account is used by ${use}. Choose another account there before you switch it off.`);
    // Charges can post to the advances and other liabilities, but never to the account of a person.
    input.personal = input.personal && !['Income', 'Expense'].includes(parent.type) && isChargeAccount({ _id: account?._id, type: parent.type, path: [...parent.path, parent._id] }, books);
    const chargedTo = account && !account.personal && input.personal && await chargeUse(session, account);
    if (chargedTo) throw fieldError('personal', `This account is used by ${chargedTo}. Choose another account there first.`);
    input.budgets = input.budgets.filter((item) => item.amount);

    const before = account && await subsidiaryText(session, account);
    const saved = account ?? new Account({ company: books.company, isControl: false, ...place(parent) });
    await saved.set(input).save({ session }); // the posting service reads the saved account
    const entries = await setOpenings(session, request, books, saved, readOpenings(openings, input, currency, request.branch.company.currency), { reason });
    if (party && entries.length) throw fieldError('openings', onItsPage);
    await saved.save({ session });
    await closeBooks(session, books);
    await recordChange(session, request, {
      module: 'Subsidiary account', reference: saved.code, document: saved._id, before, after: await subsidiaryText(session, saved), reason,
      ...(entries.length && { version: saved.openingVersion, entries: entries.map((entry) => entry.number) }),
    });
    const moved = entries.findLast((entry) => entry.date !== openingDate(books));
    return { _id: saved._id, warnings: moved ? [`The change of the opening balance counts from ${dateText(moved.date)}. Reports of earlier dates still show the old balance.`] : [] };
  });
}
subsidiaryAccountRoutes.post('/', requireRight('subsidiary-accounts:create'), async (request, response) => {
  response.status(201).json(await saveSubsidiary(request, null, request.body));
});
subsidiaryAccountRoutes.put('/:id', requireRight('subsidiary-accounts:update'), async (request, response) => {
  response.json(await saveSubsidiary(request, request.params.id, request.body));
});
subsidiaryAccountRoutes.delete('/:id', requireRight('subsidiary-accounts:delete'), async (request, response) => {
  await deleteAccount(request, false);
  response.status(204).end();
});
