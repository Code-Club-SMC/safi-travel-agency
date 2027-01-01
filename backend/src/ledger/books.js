import mongoose from 'mongoose';
import { inTransaction } from '../database.js';
import { accountingYear, today } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import { Account, ACCOUNT_TYPES } from '../models/Account.js';
import { Books } from '../models/Books.js';
import { Branch } from '../models/Branch.js';
import { Company } from '../models/Company.js';
import { CalendarPeriod, Currency, VoucherType } from '../models/lists.js';
import { isControlCode, parentCode, prefixOf, STANDARD_CHART } from './chart.js';
import { createMessages } from '../starterLists.js';
import { createCharges } from './standardCharges.js';

const VOUCHER_TYPES = [
  { title: 'Journal voucher', prefix: 'JV', kind: 'Journal' },
  { title: 'Branch settlement', prefix: 'BT', kind: 'Journal' },
  { title: 'Credit note', prefix: 'CN', kind: 'Credit note' },
  { title: 'Debit note', prefix: 'DN', kind: 'Debit note' },
  { title: 'Cash receipt', prefix: 'CRV', kind: 'Receipt' },
  { title: 'Cash payment', prefix: 'CPV', kind: 'Payment' },
  { title: 'Bank receipt', prefix: 'BR', kind: 'Receipt', bank: true },
  { title: 'Bank payment', prefix: 'BP', kind: 'Payment', bank: true },
  { title: 'Expense', prefix: 'EXP', kind: 'Payment' },
  { title: 'Fund transfer', prefix: 'FT', kind: 'Payment', bank: true },
];

// Starts the books of a company: the standard accounts, the current year, the voucher types and the settings.
export async function createBooks(session, company) {
  const branches = await Branch.find({ company: company._id }).session(session);
  const controls = STANDARD_CHART.map(([code]) => code).filter(isControlCode);
  const byCode = new Map();
  const accounts = {};
  for (const [code, title, key] of STANDARD_CHART) {
    const parent = byCode.get(parentCode(code, controls));
    const isControl = isControlCode(code);
    byCode.set(code, {
      _id: new mongoose.Types.ObjectId(),
      company: company._id,
      code,
      title,
      isControl,
      type: ACCOUNT_TYPES[code[0] - 1],
      parent: parent?._id ?? null,
      path: parent ? [...parent.path, parent._id] : [],
      currency: company.currency,
      branches: isControl ? [] : branches.map((branch) => branch._id),
    });
    if (key) accounts[key] = byCode.get(code)._id;
  }
  await Account.insertMany([...byCode.values()], { session });
  await Books.create([{ company: company._id, accounts }], { session });
  await CalendarPeriod.create([{ company: company._id, ...accountingYear(today()) }], { session });
  await VoucherType.insertMany(VOUCHER_TYPES.map((type) => ({ ...type, standard: type.prefix, company: company._id })), { session });
  for (const branch of branches) await addSettlementAccount(session, branch);
  await createCharges(session, company);
  await createMessages(session, company._id);
}

// Each branch has one settlement account: what the other branches owe it, in their books.
async function addSettlementAccount(session, branch) {
  const books = await Books.findOne({ company: branch.company }).session(session);
  const parent = await Account.findById(books.accounts.branchSettlement).session(session);
  const siblings = await Branch.find({ company: branch.company }).select('_id').session(session);
  const [account] = await Account.create([{
    company: branch.company,
    code: await nextCode(session, parent),
    title: `Settlement ${branch.name}`,
    isControl: false,
    type: parent.type,
    parent: parent._id,
    path: [...parent.path, parent._id],
    currency: parent.currency,
    branches: siblings.map((item) => item._id),
  }], { session });
  branch.settlementAccount = account._id;
  await branch.save({ session });
}

// A new branch can use every account that all the other branches already use.
export async function addBranchToBooks(session, branch) {
  const others = await Branch.find({ company: branch.company, _id: { $ne: branch._id } }).select('_id').session(session);
  const shared = others.length ? { branches: { $all: others.map((item) => item._id) } } : {};
  await Account.updateMany({ company: branch.company, isControl: false, ...shared }, { $addToSet: { branches: branch._id } }, { session });
  await addSettlementAccount(session, branch);
}

// The first free code under a control account.
export async function nextCode(session, parent) {
  const last = await Account.findOne({ parent: parent._id, isControl: false }).sort('-code').session(session);
  const code = String(Number(last?.code ?? parent.code) + 1);
  if (!code.startsWith(prefixOf(parent.code)) || isControlCode(code)) throw new AppError(422, `${parent.code} ${parent.title} has no free codes left. Choose another parent account.`);
  return code;
}

// Companies made before a voucher type was added get it here. One that already has the prefix keeps its own title.
async function addMissingVoucherTypes(company) {
  const types = await VoucherType.find({ company });
  for (const type of VOUCHER_TYPES.filter(({ prefix }) => !types.some(({ standard }) => standard === prefix))) {
    const own = types.find(({ prefix, kind, standard }) => prefix === type.prefix && kind === type.kind && !standard);
    if (own) await own.set({ standard: type.prefix, bank: Boolean(type.bank) }).save();
    else await VoucherType.create({ ...type, prefix: types.some(({ prefix }) => prefix === type.prefix) ? `${type.prefix}X` : type.prefix, standard: type.prefix, company });
  }
}

// For companies made before the ledger existed, and the list of world currencies. It changes nothing the second time.
export async function createMissingBooks() {
  if (!await Currency.exists({})) await Currency.insertMany(worldCurrencies());
  const done = await Books.distinct('company');
  for (const company of await Company.find({ _id: { $nin: done } })) {
    await inTransaction((session) => createBooks(session, company));
  }
  for (const company of done) await addMissingVoucherTypes(company);
}

function worldCurrencies() {
  const names = new Intl.DisplayNames('en', { type: 'currency' });
  return Intl.supportedValuesOf('currency').map((code) => {
    const format = new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' });
    return {
      code,
      name: names.of(code),
      symbol: format.formatToParts(0).find((part) => part.type === 'currency').value,
      precision: Math.min(2, format.resolvedOptions().maximumFractionDigits),
      decimalSeparator: '.',
      thousandSeparator: ',',
      effectiveDate: today(),
      active: code === 'PKR',
    };
  });
}

// Every transaction that posts, or changes what may be posted, starts here. The update makes a second one wait its turn.
export async function openBooks(session, request) {
  return Books.findOneAndUpdate({ company: companyOf(request) }, { $inc: { turn: 1 } }, { session, returnDocument: 'after' });
}

export const companyOf = (request) => request.branch.company._id;

// The next number of a document, such as JV-000498. A number is never used twice.
export function nextNumber(books, scheme, prefix, date) {
  const day = date.replaceAll('-', '');
  const period = { Serial: '', 'Date wise': day, 'Month wise': day.slice(0, 6) }[scheme];
  const count = (books.counters.get(prefix + period) ?? 0) + 1;
  books.counters.set(prefix + period, count);
  return [prefix, period, String(count).padStart(period ? 4 : 6, '0')].filter(Boolean).join('-');
}
