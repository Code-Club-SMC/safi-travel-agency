import mongoose from 'mongoose';

const words = { type: String, default: '' };
const refTo = (ref) => ({ type: mongoose.ObjectId, ref, default: null });
export const PAYMENT_MODES = ['Bank', 'POS', 'Credit card', 'Cash']; // the form also has Multi, which makes one receipt for each part
export const CHEQUE_STEPS = ['Cleared', 'Processing', 'In transit']; // a cheque can also be Bounced, which is the state of the receipt
export const ADJUSTMENTS = ['Discount', 'Tax held back'];

// What the receipt settles, as it was entered: the document, its branch, and the amounts in the currency of the party.
const row = new mongoose.Schema({
  document: { type: mongoose.ObjectId, required: true },
  branch: { type: mongoose.ObjectId, ref: 'Branch', required: true },
  amount: { type: Number, default: 0 }, // money of this receipt
  adjustment: { type: Number, default: 0 }, // settled by a discount or tax, without money
  adjustmentKind: { type: String, enum: ['', ...ADJUSTMENTS], default: '' },
  credit: { type: Number, default: 0 }, // settled with older credits of the party, when the receipt is posted
}, { _id: false });

// Every movement of money: one party or purpose, one amount, and one cash or bank account. A transfer has two.
// It is never removed: a deleted one keeps its number and its history.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  branch: { type: mongoose.ObjectId, ref: 'Branch', required: true },
  purpose: { type: String, required: true }, // a key of PURPOSES
  out: { type: Boolean, required: true }, // money leaves us
  type: { type: mongoose.ObjectId, ref: 'VoucherType', required: true },
  number: { type: String, required: true },
  date: { type: String, required: true },
  adjustmentDate: { type: String, required: true },
  mode: { type: String, enum: PAYMENT_MODES, required: true },
  account: { type: mongoose.ObjectId, ref: 'Account', required: true }, // our cash or bank account
  party: refTo('Party'),
  target: { type: mongoose.ObjectId, ref: 'Account', required: true }, // the other side: the party's account, an expense, or the account that receives a transfer
  targetBranch: refTo('Branch'), // transfers only
  currency: words, // empty when both accounts are in company currency
  foreignAmount: { type: Number, default: null },
  rate: { type: Number, default: null },
  amount: { type: Number, required: true }, // company currency
  chequeNumber: words,
  chequeStatus: { type: String, enum: ['', ...CHEQUE_STEPS], default: '' }, // money through a bank only
  clearedOn: words, // the day it reached the bank statement
  targetClearedOn: words, // the same for the second account of a transfer
  statusByHand: { type: Boolean, default: false }, // staff chose the status, so the system no longer sets it
  targetStatusByHand: { type: Boolean, default: false },
  printName: words,
  reference: words,
  bookingCategory: refTo('BookingCategory'),
  costCentre: refTo('CostCentre'),
  remarks: words,
  branchRate: { type: Number, required: true },
  groupRate: { type: Number, required: true },
  rows: [row],
  discountAccount: refTo('Account'), // where a discount from a supplier goes
  invoice: refTo('Invoice'), // the sale that this money was taken at
  group: { type: mongoose.ObjectId, default: null }, // the same for all parts of one payment
  state: { type: String, enum: ['draft', 'posted', 'bounced', 'deleted'], default: 'draft' },
  bouncedOn: words,
  locked: { type: Boolean, default: false },
  postings: { type: Number, default: 0 }, // the version number of its last posting
  preparedBy: { type: String, required: true },
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ company: 1, number: 1 }, { unique: true });
schema.index({ branch: 1, purpose: 1, date: -1 });
schema.index({ account: 1, chequeNumber: 1 });
schema.index({ party: 1 });
schema.index({ invoice: 1 });

// Somebody saw it on the bank statement, so its amount, accounts and dates are fixed.
export const isClearedByHand = (receipt) => Boolean((receipt.statusByHand && receipt.clearedOn) || (receipt.targetStatusByHand && receipt.targetClearedOn));

export const Receipt = mongoose.model('Receipt', schema);
