import mongoose from 'mongoose';

// A book of cheques of one of our bank accounts. The numbers are kept as printed, with their zeros.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  account: { type: mongoose.ObjectId, ref: 'Account', required: true },
  date: { type: String, default: '' },
  from: { type: String, required: true },
  to: { type: String, required: true },
  current: { type: Boolean, default: false }, // new cheques of the account come from this book
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ account: 1 });

export const ChequeBook = mongoose.model('ChequeBook', schema);
