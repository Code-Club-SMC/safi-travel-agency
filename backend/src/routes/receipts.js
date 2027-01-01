// Receipts and payments: every page that moves money. The five pages share one record, and the purpose tells them apart.
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { openItems } from '../ledger/allocations.js';
import { companyOf, nextNumber, openBooks } from '../ledger/books.js';
import { checkChequeNumber } from '../ledger/cheques.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { isUnder, liveEntries, moneyControls } from '../ledger/posting.js';
import { accountsFor, PURPOSES, supplierDiscountAccounts } from '../ledger/purposes.js';
import { changeReceipt, correctReceipt, firstDayAt, postedContent, postReceipt, reverseReceipt, rowsOf } from '../ledger/receipts.js';
import { budgetWarnings } from '../ledger/vouchers.js';
import { dateText, today } from '../lib/dates.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { escapeRegex, listPage } from '../lib/list.js';
import { convert, MAX_AMOUNT, MAX_RATE, moneyText, RATE_OF_ONE } from '../lib/money.js';
import { amount, check, day, id, optionalDay, optionalId, optionalText } from '../lib/validate.js';
import { mayUseType, ownParties, requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { AuditLog } from '../models/AuditLog.js';
import { Books } from '../models/Books.js';
import { CompanyGroup } from '../models/CompanyGroup.js';
import { CostCentre, Currency, VoucherType } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { ADJUSTMENTS, CHEQUE_STEPS, isClearedByHand, PAYMENT_MODES, Receipt } from '../models/Receipt.js';
import { BookingCategory } from '../models/sharedLists.js';
import { RECEIPT_RIGHTS } from '../resources.js';

export const receiptRoutes = Router();

const PAGES = [...new Set(Object.values(PURPOSES).map((purpose) => purpose.page))];
const [POST, UNPOST] = ['receipt-posting:update', 'receipt-unposting:update'];
const BATCH_VIEW = ['receipt-posting:view', 'receipt-unposting:view', 'receipt-delete:view'];
const SETTLES = ['customer', 'supplier', 'officer', 'staff']; // the parties whose documents a receipt can settle

function mustHave(request, right, what) {
  if (!request.rights.includes(right)) throw new AppError(403, `You do not have the right to ${what}. Ask your administrator if you need it.`);
}
const needsReason = (reason) => { if (!reason) throw fieldError('reason', 'Write the reason. It is kept in the history.'); };

// ---------- The form ----------
const rate = z.number().int().min(1, 'The rate must be above zero.').max(MAX_RATE, 'This rate is too large.');
const mode = z.enum([...PAYMENT_MODES, 'Multi', 'Credit'], 'Payment mode is required.');
const chequeFields = { chequeNumber: optionalText('Cheque number', 50), chequeStatus: z.enum(['', ...CHEQUE_STEPS]).default(''), reference: optionalText('Reference no.', 100) };
const paid = amount('Amount').min(1, 'Enter an amount above zero.');
const schema = z.object({
  version: z.number().optional(),
  reason: optionalText('Reason'),
  post: z.boolean(),
  purpose: z.enum(Object.keys(PURPOSES), 'Purpose is required.'),
  type: id('Voucher type'),
  date: day('Date'),
  adjustmentDate: optionalDay,
  mode,
  account: optionalId,
  amount: amount('Amount'), // in the foreign currency when one of the two accounts has one
  ...chequeFields,
  parts: z.array(z.object({ mode: z.enum(PAYMENT_MODES, 'Payment mode is required.'), account: id('Account'), amount: paid, ...chequeFields })).max(10).default([]),
  party: optionalId,
  target: optionalId,
  targetBranch: optionalId,
  rate: rate.nullable(),
  printName: optionalText('Print name', 100),
  bookingCategory: optionalId,
  costCentre: optionalId,
  remarks: optionalText('Remarks', 500),
  branchRate: rate,
  groupRate: rate,
  // Null when the user did not touch them.
  rows: z.array(z.object({
    document: id('Invoice'), branch: id('Branch'), amount: amount('Receipt'), adjustment: amount('D/T'), adjustmentKind: z.enum(['', ...ADJUSTMENTS]).default(''), credit: amount('Credit'),
  })).max(500, 'Choose at most 500 invoices.').nullable(),
  discountAccount: optionalId,
}).superRefine((input, context) => {
  const add = (path, message) => context.addIssue({ code: 'custom', path: [path], message });
  if (input.mode === 'Credit') add('mode', 'Credit means that no money moved. Choose how it was paid, or leave this receipt out.');
  if (input.mode === 'Multi') {
    if (input.parts.length < 2) add('parts', 'Add at least two parts, or choose one payment mode.');
  } else {
    if (!input.account) add('account', 'Account is required.');
    if (!input.amount) add('amount', 'Enter an amount above zero.');
  }
});

// The clean values of the form. Amounts in company currency are worked out here, never taken from the browser.
async function readForm(session, request, books, branch, input, before = null) {
  const { company } = branch;
  const purpose = PURPOSES[input.purpose];
  const [accounts, money] = [await accountsFor(session, books), await moneyControls(session, books)];
  const find = (list, value) => list.find((one) => one._id.equals(value));
  const same = (field) => before && String(before[field]) === String(input[field]); // an account that was switched off stays on an old receipt
  const load = async (value) => Account.findOne({ _id: value, company: books.company }).session(session).lean();

  const account = await load(input.account);
  if (!account || !money.some((control) => isUnder(account, control)) || (!account.active && !same('account'))) throw fieldError('account', 'Choose a cash or bank account from the list.');
  const isBank = isUnder(account, books.accounts.bank);

  let party = null;
  let target;
  if (purpose.party) {
    party = await Party.findOne({ $and: [{ _id: input.party, company: books.company, kind: purpose.party }, ownParties(request, purpose.party)] }).session(session);
    if (!party) throw fieldError('party', 'Choose from the list who this money is from or for.');
    target = await load(party.account);
  } else {
    target = find(accounts[input.purpose], input.target) ?? (same('target') && await load(input.target));
    if (!target) throw fieldError('target', `Choose an account from the list. ${input.purpose === 'expense' ? 'Salaries, suppliers and staff have purposes of their own.' : 'Another kind of account needs another purpose.'}`);
  }
  let targetBranch = null;
  if (input.purpose === 'transfer') {
    if (target._id.equals(account._id)) throw fieldError('target', 'Choose another account than the one the money comes from.');
    targetBranch = request.branches.find((one) => one._id.equals(input.targetBranch) && one.company._id.equals(company._id));
    if (!targetBranch) throw fieldError('targetBranch', 'Choose the branch that receives the money.');
  }

  const type = await VoucherType.findOne({ _id: input.type, company: books.company }).session(session);
  if (!type) throw fieldError('type', 'Choose a voucher type from the list.');
  if (!mayUseType(request, type._id)) throw fieldError('type', `${type.title} is not assigned to you. Choose another type.`);
  checkType(type, input.purpose, purpose, isBank);

  const foreign = [...new Set([account.currency, target.currency])].filter((code) => code !== company.currency);
  if (foreign.length > 1) throw fieldError('account', `This account is in ${account.currency}, and the other one is in ${target.currency}. Move the money to a ${company.currency} account first.`);
  const [code = ''] = foreign;
  const isSwap = input.purpose === 'transfer' && account.currency === target.currency; // the money keeps its value, so there is no rate
  if (code && !input.rate && !isSwap) throw fieldError('rate', `Enter what one ${code} is worth in ${company.currency}.`);
  const { precision } = await Currency.findOne({ code: code || company.currency }).session(session);
  const worth = code ? (isSwap ? 0 : convert(input.amount, input.rate, precision)) : input.amount;
  if (!isSwap && !worth) throw fieldError('amount', `This is less than the smallest ${company.currency} amount.`);
  if (worth > MAX_AMOUNT) throw fieldError('amount', 'Amount is too large.');

  if (input.chequeNumber && !isBank) throw fieldError('chequeNumber', 'A cheque needs a bank account. Choose one, or remove the cheque number.');
  if (input.chequeNumber && purpose.out && !same('chequeNumber')) await checkChequeNumber(session, account, input.chequeNumber, before?._id);
  if (input.chequeNumber && purpose.out && same('chequeNumber') && !same('account')) await checkChequeNumber(session, account, input.chequeNumber, before._id);

  const rows = input.rows && await readRows(session, books, input, purpose, { limit: target.currency === company.currency ? worth : input.amount, isSettled: Boolean(party) });
  const withSupplierDiscount = purpose.party === 'supplier' && (input.rows ?? before?.rows ?? []).some((row) => row.adjustment);
  const discountAccount = withSupplierDiscount ? input.discountAccount : null;
  if (withSupplierDiscount && !find(await supplierDiscountAccounts(session, books), discountAccount)) throw fieldError('discountAccount', 'Choose the account that this discount goes to.');
  if (input.costCentre && !await CostCentre.exists({ _id: input.costCentre, company: books.company }).session(session)) throw fieldError('costCentre', 'Choose a cost centre from the list.');
  if (input.bookingCategory && !await BookingCategory.exists({ _id: input.bookingCategory }).session(session)) throw fieldError('bookingCategory', 'Choose a booking category from the list.');
  if (party && !input.printName) throw fieldError('printName', 'Print name is required.');

  const group = await CompanyGroup.findOne().session(session);
  return {
    type: { _id: type._id, prefix: type.prefix },
    rows,
    values: {
      purpose: input.purpose, out: purpose.out, type: type._id, date: input.date, adjustmentDate: input.adjustmentDate || input.date, mode: input.mode,
      account: account._id, party: party?._id ?? null, target: target._id, targetBranch: targetBranch?._id ?? null,
      currency: code, foreignAmount: code ? input.amount : null, rate: code && !isSwap ? input.rate : null, amount: worth,
      chequeNumber: input.chequeNumber, printName: input.printName, reference: input.reference, remarks: input.remarks, costCentre: input.costCentre,
      bookingCategory: input.purpose === 'customer-receipt' ? input.bookingCategory : null, discountAccount,
      branchRate: branch.currency === company.currency ? RATE_OF_ONE : input.branchRate, groupRate: group.currency === company.currency ? RATE_OF_ONE : input.groupRate,
    },
  };
}

// The voucher type gives the number, so it must tell the truth about the money: cash or bank, in or out.
function checkType(type, name, { out, title }, isBank) {
  if (['EXP', 'FT'].includes(type.standard)) {
    const only = { EXP: 'expense', FT: 'transfer' }[type.standard];
    if (name !== only) throw fieldError('type', `${type.title} is only for "${PURPOSES[only].title}". Choose another voucher type.`);
    return;
  }
  if (name === 'transfer') throw fieldError('type', 'A transfer uses the voucher type Fund transfer.');
  if (type.kind !== (out ? 'Payment' : 'Receipt')) throw fieldError('type', `${title} needs a voucher type of the kind ${out ? 'Payment' : 'Receipt'}.`);
  if (type.bank !== isBank) throw fieldError('type', isBank ? `${type.title} is for cash. Choose a bank voucher type, or a cash account.` : `${type.title} is for bank accounts. Choose a cash voucher type, or a bank account.`);
}

async function readRows(session, books, { rows, purpose: name }, purpose, { limit, isSettled }) {
  const fail = (message) => { throw fieldError('rows', message); };
  const used = rows.filter((row) => row.amount || row.adjustment || row.credit);
  if (used.length && !(isSettled && SETTLES.includes(purpose.party))) fail('Only money from or for a customer, supplier, sales officer or staff member can settle documents.');
  if (new Set(used.map((row) => `${row.document} ${row.branch}`)).size < used.length) fail('An invoice is in the list twice. Reload the page and choose again.');
  for (const row of used) {
    if (row.credit && !purpose.credits) fail('Older credits can only be used on a customer receipt or a supplier payment.');
    if (!row.adjustment) { row.adjustmentKind = ''; continue; }
    if (!['customer-receipt', 'customer-payment', 'supplier-payment'].includes(name)) fail('A discount or tax is only possible on a customer receipt, customer payment or supplier payment.');
    if (!row.adjustmentKind) fail('Choose for each D/T amount whether it is a discount or tax held back.');
    if (row.adjustmentKind === 'Tax held back' && name !== 'customer-receipt') fail('Tax held back is only possible on a customer receipt. Choose Discount.');
  }
  const applied = used.reduce((sum, row) => sum + row.amount, 0);
  if (applied > limit) fail(`You applied ${moneyText(applied)}, which is more than the amount of ${moneyText(limit)}. Lower the amounts in the table.`);
  return used;
}

// One payment in several parts: each part takes the invoices in order until it is used up. A discount, tax or older credit goes to
// the first part that pays the invoice.
function divideRows(rows, parts) {
  const left = rows.map((row) => ({ ...row }));
  return parts.map((part) => {
    let money = part.amount;
    const own = [];
    for (const row of left) {
      const taken = Math.min(money, row.amount);
      if (!taken && (row.amount || !(row.adjustment || row.credit))) continue;
      own.push({ ...row, amount: taken });
      money -= taken;
      Object.assign(row, { amount: row.amount - taken, adjustment: 0, credit: 0, adjustmentKind: '' });
    }
    return own;
  });
}

// ---------- What the pages read ----------
const rightsOfPages = PAGES.map((page) => `${page}:view`);
function pagesOf(request) {
  const all = BATCH_VIEW.some((right) => request.rights.includes(right));
  return PAGES.filter((page) => all || request.rights.includes(`${page}:view`));
}
const purposesOf = (pages) => Object.keys(PURPOSES).filter((purpose) => pages.includes(PURPOSES[purpose].page));

receiptRoutes.get('/', requireRight(...rightsOfPages, ...BATCH_VIEW), async (request, response) => {
  const { kind, purpose, state, locked, from, to, party, number } = request.query;
  const pages = pagesOf(request).filter((page) => !kind || page === kind);
  const search = String(request.query.search ?? '').trim();
  const pattern = new RegExp(escapeRegex(search), 'i');
  const company = companyOf(request);
  const [accounts, parties, hidden] = await Promise.all([
    search ? Account.find({ company, title: pattern }).distinct('_id') : [],
    search ? Party.find({ company, name: pattern }).distinct('_id') : [],
    hiddenParties(request),
  ]);
  const purposes = purposesOf(pages);
  const list = await listPage(Receipt, { ...request.query, search: '' }, {
    filter: {
      company,
      branch: { $in: request.reportingBranches.map((branch) => branch._id) },
      purpose: { $in: purposes.includes(purpose) ? [purpose] : purposes },
      state: ['draft', 'posted', 'bounced', 'deleted'].includes(state) ? state : { $ne: 'deleted' },
      ...(locked === 'no' && { locked: false }),
      ...((from || to) && { date: { ...(from && { $gte: String(from) }), ...(to && { $lte: String(to) }) } }),
      ...(number && { number: new RegExp(escapeRegex(String(number).trim()), 'i') }),
      party: party ? check(z.object({ party: id('Party') }), { party }).party : { $nin: hidden },
      ...(search && { $or: [...['number', 'reference', 'remarks', 'chequeNumber', 'printName'].map((field) => ({ [field]: pattern })), { party: { $in: parties } }, { target: { $in: accounts } }] }),
    },
    searchIn: [],
    sort: { date: -1, _id: -1 },
    select: 'purpose number date adjustmentDate amount currency foreignAmount state locked chequeStatus chequeNumber party target account branch __v',
  });
  await Receipt.populate(list.rows, [{ path: 'party', select: 'name' }, { path: 'target', select: 'title' }, { path: 'account', select: 'title' }]);
  response.json({ total: list.total, rows: list.rows.map((row) => ({ ...row, postDated: row.adjustmentDate > today() })) });
});
// The customers and suppliers that a user who is limited to certain ones may not see.
export async function hiddenParties(request) {
  const hidden = [];
  for (const kind of ['customer', 'supplier']) {
    const own = ownParties(request, kind);
    if (own._id) hidden.push(...await Party.find({ kind, _id: { $nin: own._id.$in } }).distinct('_id'));
  }
  return hidden;
}

// What the form chooses from, besides the accounts and the voucher types.
receiptRoutes.get('/options', requireRight(...RECEIPT_RIGHTS), async (request, response) => {
  const company = companyOf(request);
  const books = await Books.findOne({ company });
  const pages = pagesOf(request);
  const parties = async (kind) => Party.find({ company, kind, ...ownParties(request, kind) }).sort('name').select('kind code name account').lean();
  const [accounts, discountAccounts, costCentres, bookingCategories, ...lists] = await Promise.all([
    accountsFor(null, books), supplierDiscountAccounts(null, books), CostCentre.find({ company }).sort('code').select('code title').lean(), BookingCategory.find().sort('name').select('name').lean(),
    ...SETTLES.map(parties),
  ]);
  const ids = (list) => list.map((account) => account._id);
  response.json({
    purposes: purposesOf(pages).map((purpose) => ({ value: purpose, ...PURPOSES[purpose], accounts: ids(accounts[purpose] ?? []) })),
    parties: Object.fromEntries(SETTLES.map((kind, index) => [kind, lists[index]])),
    discountAccounts: ids(discountAccounts), costCentres, bookingCategories,
    branches: request.branches.filter((branch) => branch.company._id.equals(company)).map(({ _id, name }) => ({ _id, name })),
  });
});

receiptRoutes.get('/batch-parties', requireRight(...BATCH_VIEW), async (request, response) => {
  const list = (kind) => Party.find({ company: companyOf(request), kind, ...ownParties(request, kind) }).sort('name').select('code name').lean();
  const [customer, supplier] = await Promise.all([list('customer'), list('supplier')]);
  response.json({ customer, supplier });
});

// The documents that a receipt can settle, and the older credits of the party. Those of the receipt itself count as open.
receiptRoutes.get('/items', requireRight(...RECEIPT_RIGHTS), async (request, response) => {
  const input = check(z.object({ party: id('Party'), receipt: optionalId }), request.query);
  const { party, account } = await loadParty(request, input.party);
  const items = await openItems({ accounts: [party.account], branches: request.branches.map((branch) => branch._id), settled: true });
  const receipt = input.receipt && await Receipt.findOne({ _id: input.receipt, party: party._id });
  const rows = receipt ? await rowsOf(null, receipt) : [];
  const own = receipt?.state === 'posted' ? rows : [];
  response.json({
    currency: account.currency,
    items: items.filter((item) => !item.document.equals(receipt?._id)).map((item) => {
      const mine = own.find((row) => String(row.document) === String(item.document) && String(row.branch) === String(item.branch));
      return { ...item, open: item.open + (mine ? mine.amount + mine.adjustment : 0) };
    }).filter((item) => item.open),
    rows,
  });
});
async function loadParty(request, partyId) {
  const party = await Party.findOne({ _id: partyId, company: companyOf(request) }).lean();
  if (!party || !await Party.exists({ $and: [{ _id: partyId }, ownParties(request, party.kind)] })) throw notFound('party');
  return { party, account: await Account.findById(party.account).select('currency').lean() };
}

// The user sees a receipt of an assigned branch, on a page they have, while working in the company it belongs to.
async function mustSee(request, receipt) {
  const has = receipt && request.assignedBranches.some((branch) => branch._id.equals(receipt.branch?._id ?? receipt.branch));
  if (!has || !pagesOf(request).includes(PURPOSES[receipt.purpose].page)) throw notFound('receipt');
  if (!receipt.company.equals(companyOf(request))) throw new AppError(409, `${receipt.number} belongs to another company. Switch to one of its branches first.`);
  if ((await hiddenParties(request)).some((one) => one.equals(receipt.party?._id ?? receipt.party))) throw notFound('receipt');
}

receiptRoutes.get('/:id', requireRight(...rightsOfPages, ...BATCH_VIEW), async (request, response) => {
  const found = await Receipt.findById(request.params.id);
  await mustSee(request, found);
  const rows = await rowsOf(null, found);
  const receipt = await Receipt.findById(found._id)
    .populate('account target discountAccount', 'code title currency').populate('type', 'title prefix kind bank standard').populate('party', 'code name kind address1').populate('targetBranch branch', 'name code').populate('costCentre', 'code title').populate('bookingCategory', 'name').lean();
  const [history, items, parts] = await Promise.all([
    AuditLog.find({ document: receipt._id }).sort('at _id').lean(),
    receipt.party ? openItems({ accounts: [receipt.target._id], branches: request.assignedBranches.map((branch) => branch._id), settled: true }) : [],
    receipt.group ? Receipt.find({ group: receipt.group, _id: { $ne: receipt._id } }).select('number').lean() : [],
  ]);
  const side = receipt.out ? 'credit' : 'debit';
  const lines = await linesOf(receipt);
  const itemOf = (row) => items.find((item) => String(item.document) === String(row.document) && String(item.branch) === String(row.branch));
  response.json({
    ...receipt,
    postDated: receipt.adjustmentDate > today(),
    rows: rows.map((row) => { const item = itemOf(row); const plain = row.toObject?.() ?? row; return { ...plain, number: item?.number ?? row.number, invoiceNumber: item?.invoiceNumber, description: item?.description, date: item?.documentDate, original: item?.original, due: item?.open }; }),
    // What is still open on the other documents of the party, for the print-out.
    remaining: items.filter((item) => item.side === side && item.open).map(({ number, invoiceNumber, open }) => ({ number, invoiceNumber, open })),
    lines,
    parts,
    history,
  });
});

// The debits and credits for the print-out: those in the ledger, or for anything that is not posted, those it would have.
export async function linesOf({ _id, state, out, account, target, amount: total, remarks }) {
  if (state === 'posted') {
    const lines = (await liveEntries(null, _id)).flatMap((entry) => entry.lines.map((line) => ({ ...line.toObject(), branch: entry.branch })));
    const accounts = await Account.find({ _id: { $in: lines.map((line) => line.account) } }).select('code title currency').lean();
    return lines.map((line) => ({ ...line, account: accounts.find((one) => one._id.equals(line.account)) }));
  }
  const line = (one, debit) => ({ account: one, description: remarks, debit: debit ? total : 0, credit: debit ? 0 : total });
  return [line(target, out), line(account, !out)];
}

// ---------- Saving ----------
const pageOf = (purpose) => PURPOSES[purpose].page;
const saveWarnings = async (session, books, receipts) => {
  const warnings = await closeBooks(session, books);
  for (const receipt of receipts) if (receipt.state === 'posted') warnings.push(...await budgetWarnings(session, books, { lines: [{ account: receipt.target }], adjustmentDate: receipt.adjustmentDate }));
  return warnings;
};

receiptRoutes.post('/', async (request, response) => {
  const { version, reason, post, parts, ...form } = check(schema, request.body);
  mustHave(request, `${pageOf(form.purpose)}:create`, 'add this kind of receipt');
  if (post) mustHave(request, POST, 'post receipts');
  const answer = await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const receipts = await createReceipts(session, request, books, { reason, post, parts, ...form });
    return { _id: receipts[0]._id, number: receipts.map((receipt) => receipt.number).join(', '), numbers: receipts.map(({ _id, number }) => ({ _id, number })), warnings: await saveWarnings(session, books, receipts) };
  });
  response.status(201).json(answer);
});

// Money that is taken on the sale screen, as a normal receipt that knows its invoice. Without the right to post it stays a draft.
export async function takeMoney(session, request, books, invoice, body) {
  mustHave(request, 'customer-receipts:create', 'take money from a customer');
  const input = check(schema, {
    purpose: 'customer-receipt', date: invoice.date, adjustmentDate: invoice.date, party: String(invoice.customer), printName: invoice.printName, rate: invoice.customerRate, branchRate: invoice.branchRate, groupRate: invoice.groupRate,
    reference: '', remarks: '', rows: null, mode: invoice.mode, ...body, post: request.rights.includes(POST),
  });
  return createReceipts(session, request, books, input, invoice._id);
}

// One receipt, or one for each part of a payment in several modes.
async function createReceipts(session, request, books, { reason, post, parts, version: _version, ...form }, invoice = null) {
  const isMulti = form.mode === 'Multi';
  const list = isMulti ? parts : [form];
  if (isMulti && form.rows) {
    const [applied, all] = [form.rows.reduce((sum, row) => sum + row.amount, 0), parts.reduce((sum, part) => sum + part.amount, 0)];
    if (applied > all) throw fieldError('rows', `You applied ${moneyText(applied)}, which is more than the ${moneyText(all)} of all parts. Lower the amounts in the table.`);
  }
  const rows = isMulti ? divideRows(form.rows ?? [], parts) : [form.rows ?? []];
  const group = isMulti ? new mongoose.Types.ObjectId() : null;
  const receipts = [];
  for (const [index, part] of list.entries()) {
    const input = { ...form, ...part, rows: rows[index] };
    if (isMulti) input.type = await typeOfPart(session, books, form, part);
    const { values, type, rows: own } = await readForm(session, request, books, request.branch, input);
    const receipt = new Receipt({
      ...values, rows: own, chequeStatus: input.chequeStatus, statusByHand: Boolean(input.chequeStatus), group, invoice,
      company: books.company, branch: request.branch._id, number: nextNumber(books, books.numbering.voucherScheme, type.prefix, form.date), preparedBy: request.user.displayName,
    });
    await changeReceipt(session, request, receipt, { reason }, () => post && postReceipt(session, request, books, receipt, reason));
    receipts.push(receipt);
  }
  return receipts;
}
// The parts of one payment can be cash and bank, so each finds its own voucher type. The chosen one is used where it fits.
async function typeOfPart(session, books, form, part) {
  const chosen = await VoucherType.findOne({ _id: form.type, company: books.company }).session(session);
  const account = await Account.findOne({ _id: part.account, company: books.company }).session(session);
  if (!chosen || !account || chosen.standard === 'EXP' || chosen.bank === isUnder(account, books.accounts.bank)) return form.type;
  return (await VoucherType.findOne({ company: books.company, kind: chosen.kind, bank: !chosen.bank, standard: { $in: ['CRV', 'CPV', 'BR', 'BP'] } }).session(session))._id;
}

async function loadReceipt(session, request, receiptId, version) {
  const receipt = await loadForEdit(session, Receipt, receiptId, version, 'receipt');
  await mustSee(request, receipt);
  if (![receipt.branch, receipt.targetBranch ?? receipt.branch].every((one) => request.branches.some((branch) => branch._id.equals(one)))) {
    throw new AppError(403, `${receipt.number} is in a branch that is not assigned to you, or is switched off. Ask your administrator if you need to change it.`);
  }
  if (!mayUseType(request, receipt.type)) throw new AppError(403, `${receipt.number} is of a voucher type that is not assigned to you. Ask your administrator if you need it.`);
  if (receipt.state === 'deleted') throw new AppError(409, `${receipt.number} was deleted, so it can only be viewed.`);
  return receipt;
}
const mustBeOpen = (receipt) => {
  if (receipt.locked) throw new AppError(409, `${receipt.number} is locked. Unlock it first.`);
  if (receipt.state === 'bounced') throw new AppError(409, `${receipt.number} bounced, so it cannot change. If that was a mistake, undo the bounce first.`);
};
// A status that staff chose stays until they choose another one, or another bank account. An empty one is left to the system.
function statusOf(receipt, values, status) {
  if (isClearedByHand(receipt)) return {};
  const [isNewAccount, isNewTarget] = ['account', 'target'].map((key) => String(values[key]) !== String(receipt[key]));
  return {
    ...(status !== receipt.chequeStatus ? { chequeStatus: status, statusByHand: Boolean(status), clearedOn: '' } : isNewAccount && { statusByHand: false, clearedOn: '' }),
    ...(isNewTarget && { targetStatusByHand: false, targetClearedOn: '' }),
  };
}
const CLEARED = ' was marked as cleared by the bank. Set its cheque status back first.';

receiptRoutes.put('/:id', async (request, response) => {
  const { version, reason, post, parts, ...form } = check(schema, request.body);
  if (form.mode === 'Multi') throw fieldError('mode', 'Several payment modes are only possible on a new receipt. Choose one of the modes.');
  const answer = await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const receipt = await loadReceipt(session, request, request.params.id, version);
    mustHave(request, `${pageOf(receipt.purpose)}:update`, 'change this kind of receipt');
    mustBeOpen(receipt);
    if (form.purpose !== receipt.purpose) throw fieldError('purpose', 'The purpose cannot change after saving. Delete this receipt and add a new one.');
    if (!receipt.type.equals(form.type)) throw fieldError('type', 'The voucher type cannot change after saving.');
    const wasPosted = receipt.state === 'posted';
    if (wasPosted) needsReason(reason);
    if (wasPosted || post) mustHave(request, POST, 'post receipts');
    const own = request.branches.find((branch) => branch._id.equals(receipt.branch));
    const { values, rows } = await readForm(session, request, books, own, form, receipt);
    const fixed = (one) => [one.date, one.adjustmentDate, one.account, one.target, one.targetBranch, one.amount, one.foreignAmount, one.chequeNumber].map(String).join();
    if (isClearedByHand(receipt) && fixed(values) !== fixed(receipt)) throw new AppError(409, `${receipt.number}${CLEARED}`);

    const before = postedContent(receipt);
    const oldDate = values.adjustmentDate;
    const swapped = receipt.amount;
    await changeReceipt(session, request, receipt, { action: wasPosted ? 'Corrected' : post ? 'Posted' : 'Modified', reason }, () => {
      receipt.set({ ...values, ...(rows && { rows }), ...statusOf(receipt, values, form.chequeStatus) });
      if (receipt.currency && !receipt.rate) receipt.amount = swapped; // worked out when it posts
      if (wasPosted) return correctReceipt(session, request, books, receipt, { reason, rows, isChanged: postedContent(receipt) !== before });
      return post && postReceipt(session, request, books, receipt, reason);
    });
    const moved = wasPosted && receipt.adjustmentDate !== oldDate;
    return {
      _id: receipt._id, number: receipt.number,
      warnings: [...(moved ? [`The correction counts from ${dateText(receipt.adjustmentDate)}, so that earlier reports stay as they were.`] : []), ...await saveWarnings(session, books, [receipt])],
    };
  });
  response.json(answer);
});

// ---------- What can be done without opening the form. The batch pages use some of these too ----------
const ACTIONS = {
  post: { action: 'Posted', rights: () => [[POST, 'post receipts']], from: 'draft', batch: true, work: postReceipt },
  unpost: {
    action: 'Unposted', rights: () => [[UNPOST, 'unpost receipts']], from: 'posted', reason: true, batch: true,
    async work(session, request, books, receipt, reason) {
      const saved = await reverseReceipt(session, request, books, receipt, reason);
      receipt.state = 'draft';
      return saved;
    },
  },
  delete: {
    action: 'Deleted', reason: true, batch: true,
    rights: (receipt, isBatch) => [
      isBatch ? ['receipt-delete:delete', 'delete receipts in batches'] : [`${pageOf(receipt.purpose)}:delete`, 'delete this kind of receipt'],
      ...(receipt.state === 'posted' ? [[UNPOST, 'unpost receipts, which deleting a posted one needs']] : []),
    ],
    // A deleted receipt keeps its number, its entries and its history.
    async work(session, request, books, receipt, reason) {
      const saved = receipt.state === 'posted' ? await reverseReceipt(session, request, books, receipt, reason) : [];
      receipt.state = 'deleted';
      return saved;
    },
  },
  lock: { action: 'Locked', rights: (receipt) => [[`${pageOf(receipt.purpose)}:lock`, 'lock this kind of receipt']], from: 'posted', work(session, request, books, receipt) { receipt.locked = true; } },
  unlock: { action: 'Unlocked', rights: (receipt) => [[`${pageOf(receipt.purpose)}:unlock`, 'unlock this kind of receipt']], reason: true, work(session, request, books, receipt) { receipt.locked = false; } },
  // Seen on the bank statement, or on its way. It posts nothing.
  clear: {
    action: 'Cheque status', rights: (receipt) => [[`${pageOf(receipt.purpose)}:update`, 'change this kind of receipt']], from: 'posted', evenLocked: true,
    async work(session, request, books, receipt, reason, { status, date, second }) {
      const isBank = async (account) => isUnder(await Account.findById(account).session(session), books.accounts.bank);
      if (!await isBank(second ? receipt.target : receipt.account)) throw new AppError(422, 'Only money through a bank account has a cheque status.');
      if (!status) throw fieldError('status', 'Cheque status is required.');
      const day = status === 'Cleared' ? date : '';
      const first = await firstDayAt(session, receipt, second ? receipt.target : receipt.account);
      if (status === 'Cleared' && (!day || day < first || day > today())) throw fieldError('date', `Enter the day it is on the bank statement, from ${dateText(first)} to today.`);
      if (status !== 'Cleared' && (second ? receipt.targetStatusByHand && receipt.targetClearedOn : receipt.statusByHand && receipt.clearedOn)) needsReason(reason);
      Object.assign(receipt, second ? { targetClearedOn: day, targetStatusByHand: true } : { chequeStatus: status, clearedOn: day, statusByHand: true });
    },
  },
  // The bank returned the cheque: everything the receipt did is taken back, from that day on.
  bounce: {
    action: 'Bounced', rights: (receipt) => [[`${pageOf(receipt.purpose)}:update`, 'change this kind of receipt'], [UNPOST, 'unpost receipts, which a bounce needs']], from: 'posted', reason: true, evenLocked: true,
    async work(session, request, books, receipt, reason, { date }) {
      if (!receipt.chequeNumber) throw new AppError(422, `${receipt.number} has no cheque number, so it cannot bounce. Unpost it if it was a mistake.`);
      if (!date || date < receipt.adjustmentDate || date > today()) throw fieldError('date', `Enter the day the bank returned the cheque, from ${dateText(receipt.adjustmentDate)} to today.`);
      const saved = await reverseReceipt(session, request, books, receipt, reason, date);
      Object.assign(receipt, { state: 'bounced', bouncedOn: date });
      return saved;
    },
  },
  'undo-bounce': {
    action: 'Bounce undone', rights: (receipt) => [[`${pageOf(receipt.purpose)}:update`, 'change this kind of receipt'], [UNPOST, 'unpost receipts']], from: 'bounced', reason: true, evenLocked: true,
    work(session, request, books, receipt) { Object.assign(receipt, { state: 'draft', bouncedOn: '', locked: false }); },
  },
};

async function runAction(request, name, { id: receiptId, version, ...details }, reason, isBatch) {
  const { action, rights, from, reason: reasonNeeded, work, evenLocked } = ACTIONS[name];
  if (reasonNeeded) needsReason(reason);
  return inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const receipt = await loadReceipt(session, request, receiptId, version);
    for (const [right, what] of rights(receipt, isBatch)) mustHave(request, right, what);
    if (receipt.locked && !evenLocked && name !== 'unlock') throw new AppError(409, `${receipt.number} is locked. Unlock it first.`);
    if (receipt.state === 'bounced' && ['delete', 'unpost'].includes(name)) mustBeOpen({ ...receipt.toObject(), locked: false });
    if (isClearedByHand(receipt) && ['delete', 'unpost', 'bounce'].includes(name)) throw new AppError(409, `${receipt.number}${CLEARED}`);
    if (from && receipt.state !== from) throw new AppError(409, { draft: `${receipt.number} is already posted.`, posted: `${receipt.number} is not posted.`, bounced: `${receipt.number} did not bounce.` }[from]);
    const saved = await changeReceipt(session, request, receipt, { action, reason }, () => work(session, request, books, receipt, reason, details));
    const late = name !== 'bounce' && saved.find((entry) => entry.reverses && entry.date !== receipt.adjustmentDate);
    return {
      number: receipt.number,
      warnings: [
        ...(late ? [`${receipt.number} is cancelled from ${dateText(late.date)}, so that earlier reports stay as they were.`] : []),
        ...await saveWarnings(session, books, name === 'post' ? [receipt] : []),
      ],
    };
  });
}

const item = { id: id('Receipt'), version: z.number() };
const BATCH = Object.keys(ACTIONS).filter((name) => ACTIONS[name].batch);

// Each receipt is handled alone, so one that fails does not stop the others.
receiptRoutes.post('/batch/:action', async (request, response) => {
  const { action, items, reason } = check(z.object({
    action: z.enum(BATCH),
    items: z.array(z.object({ ...item, number: optionalText('Voucher no.') })).min(1, 'Tick at least one receipt.').max(100, 'Choose at most 100 receipts at a time.'),
    reason: optionalText('Reason'),
  }), { ...request.body, action: request.params.action });
  if (ACTIONS[action].reason) needsReason(reason);
  const results = [];
  for (const one of items) {
    try {
      const { warnings } = await runAction(request, action, one, reason, true);
      results.push({ number: one.number, done: true, message: warnings.join(' ') });
    } catch (error) {
      if (!(error instanceof AppError)) console.error(`Batch ${action} of receipt ${one.id}`, error);
      results.push({ number: one.number, done: false, message: error instanceof AppError ? error.message : 'Something went wrong on our side. Try this one again.' });
    }
  }
  response.json(results);
});

receiptRoutes.post('/:id/:action', async (request, response) => {
  const { action, reason, ...one } = check(z.object({
    ...item, action: z.enum(Object.keys(ACTIONS)), reason: optionalText('Reason'), date: optionalDay, status: z.enum(['', ...CHEQUE_STEPS]).default(''), second: z.boolean().default(false),
  }), { ...request.body, ...request.params });
  response.json(await runAction(request, action, one, reason, false));
});
