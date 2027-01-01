import mongoose from 'mongoose';

const words = { type: String, default: '' };
export const OPENING_CHEQUE_STATUSES = ['Processing', 'In transit', 'Cleared', 'Bounced'];

// A cheque from before go-live that the bank had not cleared yet. The opening balance of the bank already counts it, so it posts
// nothing. It is listed for the bank reconciliation, and because it can still bounce.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  branch: { type: mongoose.ObjectId, ref: 'Branch', required: true },
  account: { type: mongoose.ObjectId, ref: 'Account', required: true }, // our bank
  party: { type: mongoose.ObjectId, ref: 'Party', required: true },
  out: { type: Boolean, required: true }, // we wrote it
  number: { type: String, required: true },
  date: { type: String, required: true },
  amount: { type: Number, required: true }, // in the currency of the bank account
  status: { type: String, enum: OPENING_CHEQUE_STATUSES, default: 'Processing' },
  statusDate: words, // the day it was cleared or bounced
  description: words,
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ account: 1, number: 1, out: 1 }, { unique: true });

export const OpeningCheque = mongoose.model('OpeningCheque', schema);
