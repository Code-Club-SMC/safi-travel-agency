import mongoose from 'mongoose';

// The small lists that the ledger uses. Each belongs to a company, except currencies and their rates.
const company = { type: mongoose.ObjectId, ref: 'Company', required: true };
const words = { type: String, default: '' };
const options = { timestamps: true, optimisticConcurrency: true };
const uniqueIn = (schema, ...fields) => {
  schema.index(Object.fromEntries(fields.map((field) => [field, 1])), { unique: true });
  return schema;
};

export const CalendarPeriod = mongoose.model('CalendarPeriod', uniqueIn(new mongoose.Schema({
  company, name: String, description: words, startDate: String, endDate: String, closed: { type: Boolean, default: false },
  // The figures of the whole company when it was closed, for the nightly check, and the warnings that were accepted.
  closing: { type: new mongoose.Schema({ profit: Number, assets: Number, liabilities: Number, capital: Number, warnings: [String] }, { _id: false }), default: null },
}, options), 'company', 'name'));

export const PeriodClosing = mongoose.model('PeriodClosing', new mongoose.Schema({
  company, account: { type: mongoose.ObjectId, ref: 'Account' }, title: String, startDate: String, endDate: String,
}, options));

export const BudgetPeriod = mongoose.model('BudgetPeriod', uniqueIn(new mongoose.Schema({
  company, name: String, startDate: String, endDate: String, fiscalYear: { type: Boolean, default: false },
}, options), 'company', 'name'));

export const CostCentre = mongoose.model('CostCentre', uniqueIn(new mongoose.Schema({
  company, code: String, title: String, description: words,
}, options), 'company', 'code'));

export const VOUCHER_KINDS = ['Credit note', 'Debit note', 'Journal', 'Payment', 'Receipt'];
export const VoucherType = mongoose.model('VoucherType', uniqueIn(new mongoose.Schema({
  company, title: String, prefix: String, kind: { type: String, enum: VOUCHER_KINDS }, ticket: { type: Boolean, default: false },
  bank: { type: Boolean, default: false }, // payments and receipts only: it goes through a bank account, and not cash
  standard: words, // the first prefix, such as JV, of the types the system itself uses, which cannot be deleted
}, options), 'company', 'prefix'));

export const Currency = mongoose.model('Currency', uniqueIn(new mongoose.Schema({
  name: String, code: String, symbol: String, precision: Number, decimalSeparator: words, thousandSeparator: words,
  effectiveDate: String, active: { type: Boolean, default: false }, description: words,
}, options), 'code'));

export const ExchangeRate = mongoose.model('ExchangeRate', uniqueIn(new mongoose.Schema({
  from: String, to: String, rate: Number, startDate: String,
}, options), 'startDate', 'from', 'to'));
