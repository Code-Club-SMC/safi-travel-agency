import mongoose from 'mongoose';

// One side of an allocation: the document in one branch, and the company amount that this part of it is worth.
const side = new mongoose.Schema({
  document: { type: mongoose.ObjectId, required: true },
  branch: { type: mongoose.ObjectId, ref: 'Branch', required: true },
  number: { type: String, required: true },
  amount: { type: Number, required: true },
}, { _id: false });

// Settles part of something a party owes (the debit) with something they can use (the credit). A released one is kept.
// It never changes what the party owes in total. It posts only when the two are in different branches or have different rates.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  account: { type: mongoose.ObjectId, ref: 'Account', required: true },
  debit: { type: side, required: true },
  credit: { type: side, required: true },
  amount: { type: Number, required: true }, // in the currency of the account
  adjustment: { type: Number, default: 0 }, // the part of it that is a discount or tax on the receipt, and not money
  date: { type: String, required: true }, // it counts from this day, until the day it was released
  numbers: [String], // of the entries it posted, such as BT-000001
  user: { type: String, required: true },
  released: { type: new mongoose.Schema({ date: String, user: String, reason: String, at: { type: Date, default: Date.now } }, { _id: false }), default: null },
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ account: 1, date: 1 });
schema.index({ 'debit.document': 1 });
schema.index({ 'credit.document': 1 });

export const Allocation = mongoose.model('Allocation', schema);
