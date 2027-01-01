import mongoose from 'mongoose';

export const ACCOUNT_TYPES = ['Assets', 'Liability', 'Capital', 'Income', 'Expense']; // also the first digit of the code: 1 to 5

// One opening balance for each branch that uses the account.
const opening = new mongoose.Schema({
  branch: { type: mongoose.ObjectId, ref: 'Branch', required: true },
  number: { type: String, required: true },
  side: { type: String, enum: ['debit', 'credit'], required: true },
  amount: { type: Number, required: true }, // company currency
  foreignAmount: { type: Number, default: null },
  rate: { type: Number, default: null },
  date: { type: String, required: true }, // the date it counts from: the day before go-live, or later when that date was closed
}, { _id: false });

// Control accounts group the tree and take no postings. Subsidiary accounts take them.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  code: { type: String, required: true },
  title: { type: String, required: true },
  isControl: { type: Boolean, required: true },
  type: { type: String, enum: ACCOUNT_TYPES, required: true },
  parent: { type: mongoose.ObjectId, ref: 'Account', default: null },
  path: [{ type: mongoose.ObjectId, ref: 'Account' }], // every control account above this one, top first
  currency: { type: String, required: true },
  active: { type: Boolean, default: true },
  personal: { type: Boolean, default: false }, // belongs to a person or business, such as a borrower or a landlord, so charges cannot use it
  branches: [{ type: mongoose.ObjectId, ref: 'Branch' }],
  postingFrom: { type: String, default: '' },
  postingTo: { type: String, default: '' },
  budgets: [{ _id: false, period: { type: mongoose.ObjectId, ref: 'BudgetPeriod' }, amount: Number }],
  openings: [opening],
  openingVersion: { type: Number, default: 0 }, // counts the postings of the opening balances
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ company: 1, code: 1 }, { unique: true });

export const Account = mongoose.model('Account', schema);
