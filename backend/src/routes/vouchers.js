import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { companyOf, nextNumber, openBooks } from '../ledger/books.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { rateOn } from '../ledger/posting.js';
import { budgetWarnings, changeVoucher, correctVoucher, postedContent, postVoucher, unpostVoucher } from '../ledger/vouchers.js';
import { dateText } from '../lib/dates.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { escapeRegex, listPage } from '../lib/list.js';
import { convert, MAX_AMOUNT, MAX_RATE, RATE_OF_ONE } from '../lib/money.js';
import { amount, check, day, id, optionalText } from '../lib/validate.js';
import { mayUseType, requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { AuditLog } from '../models/AuditLog.js';
import { CompanyGroup } from '../models/CompanyGroup.js';
import { Currency, VoucherType } from '../models/lists.js';
import { CHEQUE_STATUSES, Voucher } from '../models/Voucher.js';
import { RECEIPT_RIGHTS } from '../resources.js';

export const voucherRoutes = Router();

const JOURNAL_KINDS = ['Journal', 'Credit note', 'Debit note']; // payments and receipts have their own pages
const rate = z.number().int().min(1, 'The rate must be above zero.').max(MAX_RATE, 'This rate is too large.');
const schema = z.object({
  version: z.number().optional(),
  reason: optionalText('Reason'),
  post: z.boolean(),
  type: id('Voucher type'),
  date: day('Date'),
  adjustmentDate: day('Adjustment date'),
  reference: optionalText('Reference', 100),
  ticketNumber: optionalText('Ticket no.', 50),
  chequeNumber: optionalText('Cheque number', 50),
  chequeStatus: z.enum(['', ...CHEQUE_STATUSES]),
  remarks: optionalText('Remarks', 500),
  branchRate: rate,
  groupRate: rate,
  closing: z.boolean(),
  lines: z.array(z.object({
    branch: id('Branch'),
    account: id('Account'),
    invoiceNumber: optionalText('Invoice number', 50),
    description: optionalText('Description', 300),
    debit: amount('Debit'),
    credit: amount('Credit'),
    foreignAmount: z.number().int().min(1).max(MAX_AMOUNT).nullable(),
    rate: rate.nullable(),
  }).refine((line) => Boolean(line.debit) !== Boolean(line.credit), { message: 'Each row needs an amount in either debit or credit.' }))
    .min(1, 'Add at least one row.').max(200, 'A voucher can have at most 200 rows.'),
});

const POST = 'voucher-posting:update';
const UNPOST = 'voucher-unposting:update';
function mustHave(request, right, what) {
  if (!request.rights.includes(right)) throw new AppError(403, `You do not have the right to ${what}. Ask your administrator if you need it.`);
}
const mayClose = (request, voucher) => voucher.closing && mustHave(request, 'closing-vouchers:create', 'work with closing vouchers');
const needsReason = (reason) => { if (!reason) throw fieldError('reason', 'Write the reason. It is kept in the history.'); };
const has = (branches, id) => branches.some((branch) => branch._id.equals(id));

// The user sees a voucher of an assigned branch, while working in the company it belongs to.
function mustSee(request, voucher) {
  if (!voucher || !has(request.assignedBranches, voucher.branch)) throw notFound('voucher');
  if (!voucher.company.equals(companyOf(request))) throw new AppError(409, `${voucher.number} belongs to another company. Switch to one of its branches first.`);
}

async function loadVoucher(session, request, voucherId, version) {
  const voucher = await loadForEdit(session, Voucher, voucherId, version, 'voucher');
  mustSee(request, voucher);
  if (![voucher.branch, ...voucher.lines.map((line) => line.branch)].every((id) => has(request.branches, id))) {
    throw new AppError(403, `${voucher.number} has rows in a branch that is not assigned to you, or is switched off. Ask your administrator if you need to change it.`);
  }
  if (!mayUseType(request, voucher.type)) throw new AppError(403, `${voucher.number} is of a voucher type that is not assigned to you. Ask your administrator if you need it.`);
  if (voucher.state === 'deleted') throw new AppError(409, `${voucher.number} was deleted, so it can only be viewed.`);
  mayClose(request, voucher);
  return voucher;
}

// The clean values of the form. Amounts on foreign accounts are worked out here, never taken from the browser.
async function readForm(session, request, branch, input) {
  const { company } = branch;
  const own = request.branches.filter((item) => item.company._id.equals(company._id));
  if (!input.lines.every((line) => has(own, line.branch))) throw fieldError('lines', 'A row is in a branch that is not assigned to you, or is switched off. Choose another branch.');
  const ids = [...new Set(input.lines.map((line) => line.account))];
  const [accounts, currencies, group] = [
    await Account.find({ _id: { $in: ids }, company: company._id, isControl: false }).session(session),
    await Currency.find().session(session),
    await CompanyGroup.findOne().session(session),
  ];
  if (accounts.length !== ids.length) throw fieldError('lines', 'An account in the rows no longer exists. Remove that row and add it again.');
  const lines = input.lines.map((line) => {
    const { currency, title } = accounts.find((account) => account._id.equals(line.account));
    if (currency === company.currency) return { ...line, foreignAmount: null, rate: null };
    if (!line.foreignAmount || !line.rate) throw fieldError('lines', `${title} is kept in ${currency}. Enter the ${currency} amount and the exchange rate.`);
    const worth = convert(line.foreignAmount, line.rate, currencies.find((item) => item.code === currency).precision);
    if (!worth) throw fieldError('lines', `The amount for ${title} is less than the smallest ${company.currency} amount. Check the rate.`);
    return { ...line, debit: line.debit && worth, credit: line.credit && worth };
  });
  return {
    ...input,
    lines,
    branchRate: branch.currency === company.currency ? RATE_OF_ONE : input.branchRate,
    groupRate: group.currency === company.currency ? RATE_OF_ONE : input.groupRate,
  };
}

voucherRoutes.get('/', requireRight('journal-vouchers:view', POST.replace('update', 'view'), UNPOST.replace('update', 'view'), 'voucher-delete:view'), async (request, response) => {
  const { state, from, to, number } = request.query;
  const search = String(request.query.search ?? '').trim();
  const accounts = search ? await Account.find({ company: companyOf(request), title: new RegExp(escapeRegex(search), 'i') }).distinct('_id') : [];
  const list = await listPage(Voucher, { ...request.query, search: '' }, {
    filter: {
      company: companyOf(request),
      branch: { $in: request.reportingBranches.map((branch) => branch._id) },
      state: ['draft', 'posted', 'deleted'].includes(state) ? state : { $ne: 'deleted' },
      ...(request.query.locked === 'no' && { locked: false }),
      ...((from || to) && { date: { ...(from && { $gte: String(from) }), ...(to && { $lte: String(to) }) } }),
      ...(number && { number: new RegExp(escapeRegex(String(number).trim()), 'i') }),
      ...(search && { $or: [...['number', 'reference', 'remarks', 'ticketNumber'].map((field) => ({ [field]: new RegExp(escapeRegex(search), 'i') })), { 'lines.account': { $in: accounts } }] }),
    },
    searchIn: [],
    sort: { date: -1, _id: -1 },
    select: 'number date reference total state locked branch lines.account closing __v',
  });
  await Voucher.populate(list.rows, { path: 'lines.account', select: 'title' });
  response.json({ total: list.total, rows: list.rows.map(({ lines, ...row }) => ({ ...row, account: lines[0]?.account?.title })) });
});

// The rates a new voucher starts with.
voucherRoutes.get('/rates', requireRight('journal-vouchers:view', 'sale-invoices:view', 'pnr-blocks:view', ...RECEIPT_RIGHTS), async (request, response) => {
  const { date } = check(z.object({ date: day('Date') }), request.query);
  const { currency } = request.branch.company;
  const group = await CompanyGroup.findOne().lean();
  const codes = await Currency.find({ active: true }).distinct('code');
  const rates = await Promise.all(codes.map(async (code) => [code, await rateOn(null, code, currency, date)]));
  response.json({
    branch: { currency: request.branch.currency, rate: await rateOn(null, request.branch.currency, currency, date) },
    group: { currency: group.currency, rate: await rateOn(null, group.currency, currency, date) },
    company: currency,
    rates: Object.fromEntries(rates),
  });
});

voucherRoutes.get('/:id', requireRight('journal-vouchers:view'), async (request, response) => {
  const voucher = await Voucher.findById(request.params.id)
    .populate('lines.account', 'code title currency').populate('type', 'title prefix kind standard').lean();
  mustSee(request, voucher);
  const history = await AuditLog.find({ document: voucher._id }).sort('at _id').lean();
  response.json({ ...voucher, history });
});

async function typeFor(session, request, input) {
  const type = await VoucherType.findOne({ _id: input.type, company: companyOf(request) }).session(session);
  if (!type) throw fieldError('type', 'Choose a voucher type from the list.');
  if (!mayUseType(request, type._id)) throw fieldError('type', `${type.title} is not assigned to you. Choose another type.`);
  if (!JOURNAL_KINDS.includes(type.kind)) throw fieldError('type', `${type.title} moves money, so it is recorded as a receipt.`);
  if (input.closing && type.standard !== 'JV') throw fieldError('closing', 'A closing voucher must be a Journal voucher.');
  return type;
}

voucherRoutes.post('/', requireRight('journal-vouchers:create'), async (request, response) => {
  const { version, reason, post, ...form } = check(schema, request.body);
  mayClose(request, form);
  if (post) mustHave(request, POST, 'post vouchers');
  const answer = await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const type = await typeFor(session, request, form);
    const input = await readForm(session, request, request.branch, form);
    const voucher = new Voucher({
      ...input,
      company: books.company,
      branch: request.branch._id,
      number: nextNumber(books, books.numbering.voucherScheme, type.prefix, form.date),
      preparedBy: request.user.displayName,
      total: 0,
    });
    await changeVoucher(session, request, voucher, { reason }, () => post && postVoucher(session, request, books, voucher));
    await closeBooks(session, books);
    return { _id: voucher._id, number: voucher.number, warnings: post ? await budgetWarnings(session, books, voucher) : [] };
  });
  response.status(201).json(answer);
});

voucherRoutes.put('/:id', requireRight('journal-vouchers:update'), async (request, response) => {
  const { version, reason, post, type: _type, ...form } = check(schema, request.body);
  mayClose(request, form);
  const answer = await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const voucher = await loadVoucher(session, request, request.params.id, version);
    if (voucher.locked) throw new AppError(409, `${voucher.number} is locked. Unlock it first.`);
    const wasPosted = voucher.state === 'posted';
    if (wasPosted) needsReason(reason);
    if (wasPosted && form.closing !== voucher.closing) throw fieldError('closing', 'This cannot change on a posted voucher. Unpost it first.');
    if (wasPosted || post) mustHave(request, POST, 'post vouchers');
    await typeFor(session, request, { type: voucher.type, closing: form.closing });

    // The rates and the branch belong to the voucher's own branch, which may not be the one the user is in now.
    const own = request.branches.find((branch) => branch._id.equals(voucher.branch));
    const input = await readForm(session, request, own, form);
    const before = postedContent(voucher);
    const oldDate = form.adjustmentDate;
    await changeVoucher(session, request, voucher, { action: wasPosted ? 'Corrected' : post ? 'Posted' : 'Modified', reason }, () => {
      voucher.set(input);
      if (wasPosted) return postedContent(voucher) === before ? [] : correctVoucher(session, request, books, voucher, reason);
      return post && postVoucher(session, request, books, voucher);
    });
    await closeBooks(session, books);
    const moved = wasPosted && voucher.adjustmentDate !== oldDate;
    return {
      _id: voucher._id,
      number: voucher.number,
      warnings: [
        ...(moved ? [`The correction counts from ${dateText(voucher.adjustmentDate)}, so that earlier reports stay as they were.`] : []),
        ...(voucher.state === 'posted' ? await budgetWarnings(session, books, voucher) : []),
      ],
    };
  });
  response.json(answer);
});

// What can be done to a voucher without opening its form. The batch pages use these too.
const ACTIONS = {
  post: {
    action: 'Posted',
    rights: () => [[POST, 'post vouchers']],
    from: 'draft',
    work: (session, request, books, voucher) => postVoucher(session, request, books, voucher),
  },
  unpost: {
    action: 'Unposted',
    rights: () => [[UNPOST, 'unpost vouchers']],
    from: 'posted',
    reason: true,
    work: unpostVoucher,
  },
  delete: {
    action: 'Deleted',
    rights: (voucher, isBatch) => [
      isBatch ? ['voucher-delete:delete', 'delete vouchers in batches'] : ['journal-vouchers:delete', 'delete vouchers'],
      ...(voucher.state === 'posted' ? [[UNPOST, 'unpost vouchers, which deleting a posted one needs']] : []),
    ],
    reason: true,
    // A deleted voucher keeps its number, its entries and its history.
    async work(session, request, books, voucher, reason) {
      const saved = voucher.state === 'posted' ? await unpostVoucher(session, request, books, voucher, reason) : [];
      voucher.state = 'deleted';
      return saved;
    },
  },
  lock: {
    action: 'Locked',
    rights: () => [['journal-vouchers:lock', 'lock vouchers']],
    from: 'posted',
    work(session, request, books, voucher) { voucher.locked = true; },
  },
  unlock: {
    action: 'Unlocked',
    rights: () => [['journal-vouchers:unlock', 'unlock vouchers']],
    reason: true,
    work(session, request, books, voucher) { voucher.locked = false; },
  },
};

async function runAction(request, name, { id: voucherId, version }, reason, isBatch) {
  const { action, rights, from, reason: reasonNeeded, work } = ACTIONS[name];
  if (reasonNeeded) needsReason(reason);
  return inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const voucher = await loadVoucher(session, request, voucherId, version);
    for (const [right, what] of rights(voucher, isBatch)) mustHave(request, right, what);
    if (voucher.locked && name !== 'unlock') throw new AppError(409, `${voucher.number} is locked. Unlock it first.`);
    if (from && voucher.state !== from) throw new AppError(409, from === 'draft' ? `${voucher.number} is already posted.` : `${voucher.number} is not posted.`);
    const saved = await changeVoucher(session, request, voucher, { action, reason }, () => work(session, request, books, voucher, reason));
    await closeBooks(session, books);
    const late = saved.find((entry) => entry.reverses && entry.date !== voucher.adjustmentDate);
    return {
      number: voucher.number,
      warnings: [
        ...(late ? [`${voucher.number} is cancelled from ${dateText(late.date)}, so that earlier reports stay as they were.`] : []),
        ...(name === 'post' ? await budgetWarnings(session, books, voucher) : []),
      ],
    };
  });
}

const actionName = z.enum(Object.keys(ACTIONS));
const item = { id: id('Voucher'), version: z.number() };

// Each voucher is handled alone, so one that fails does not stop the others.
voucherRoutes.post('/batch/:action', async (request, response) => {
  const { action, items, reason } = check(z.object({
    action: actionName,
    items: z.array(z.object({ ...item, number: optionalText('Voucher no.') })).min(1, 'Tick at least one voucher.').max(100, 'Choose at most 100 vouchers at a time.'),
    reason: optionalText('Reason'),
  }), { ...request.body, action: request.params.action });
  if (ACTIONS[action].reason) needsReason(reason);
  const results = [];
  for (const one of items) {
    try {
      const { warnings } = await runAction(request, action, one, reason, true);
      results.push({ number: one.number, done: true, message: warnings.join(' ') });
    } catch (error) {
      if (!(error instanceof AppError)) console.error(`Batch ${action} of voucher ${one.id}`, error);
      results.push({ number: one.number, done: false, message: error instanceof AppError ? error.message : 'Something went wrong on our side. Try this one again.' });
    }
  }
  response.json(results);
});

voucherRoutes.post('/:id/:action', async (request, response) => {
  const { action, reason, ...one } = check(z.object({ ...item, action: actionName, reason: optionalText('Reason') }), { ...request.body, ...request.params });
  response.json(await runAction(request, action, one, reason, false));
});
