import mongoose from 'mongoose';

const account = { type: mongoose.ObjectId, ref: 'Account' };
export const SCHEMES = ['Serial', 'Date wise', 'Month wise'];
const scheme = { type: String, enum: SCHEMES, default: 'Serial' };

// The accounting settings and counters of one company. Every transaction that posts, or that changes
// what may be posted, updates this record first. So two of them can never run past each other's checks.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true, unique: true },
  turn: { type: Number, default: 0 },
  settingsVersion: { type: Number, default: 0 }, // so two people cannot overwrite each other's settings
  entries: { type: Number, default: 0 }, // the last journal entry number
  counters: { type: Map, of: Number, default: {} }, // the last document number of each prefix
  accounts: {
    customer: account, supplier: account, voidCharge: account, selfCancellation: account, openingEquity: account, exchangeDifference: account,
    cash: account, bank: account, currentAssets: account, fixedAssets: account, shortTermLiabilities: account,
    longTermLiabilities: account, capital: account, income: account, expense: account,
    branchSettlement: account, profitBroughtForward: account, accumulatedDepreciation: account, advances: account, otherLiabilities: account, seatBlocks: account,
    salaryExpenses: account, discountGiven: account, withholdingTax: account, officerCommission: account,
  },
  goLive: { type: String, default: '' }, // opening balances are dated the day before
  numbering: {
    invoiceScheme: scheme,
    voucherScheme: scheme,
    invoicePrefix: { type: String, default: 'SI' },
    refundPrefix: { type: String, default: 'RI' },
    openingRefundPrefix: { type: String, default: 'OR' },
    decimals: { type: Number, default: 0 },
  },
  // One range of locked dates, and what it locks: `active` is for vouchers, receipts and opening balances.
  voucherLock: { from: { type: String, default: '' }, to: { type: String, default: '' }, active: { type: Boolean, default: false }, invoices: { type: Boolean, default: false }, refunds: { type: Boolean, default: false } },
  defaults: { type: mongoose.Schema.Types.Mixed, default: () => ({}) }, // what a new customer or booking starts with
  rules: { type: Map, of: Boolean, default: {} }, // the rule checkboxes that are switched on
  footers: { invoice: { type: String, default: '' }, showInvoice: { type: Boolean, default: false }, umrah: { type: String, default: '' }, taxLetter: { type: String, default: '' } }, // taxLetter is the text of the withholding tax letter
  statementFooter: { bank: { type: String, default: '' }, title: { type: String, default: '' }, number: { type: String, default: '' }, active: { type: Boolean, default: false } }, // our bank, below a customer's statement
  hiddenHeadings: [String], // top headings switched off on the financial report setup page
}, { timestamps: true });

export const Books = mongoose.model('Books', schema);
