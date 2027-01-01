import mongoose from 'mongoose';

export const CHEQUE_STATUSES = ['Cleared', 'Processing', 'In transit'];

const line = new mongoose.Schema({
  branch: { type: mongoose.ObjectId, ref: 'Branch', required: true }, // the voucher's own branch, or the other one on a branch settlement
  account: { type: mongoose.ObjectId, ref: 'Account', required: true },
  invoiceNumber: { type: String, default: '' },
  description: { type: String, default: '' },
  debit: { type: Number, default: 0 },
  credit: { type: Number, default: 0 },
  foreignAmount: { type: Number, default: null },
  rate: { type: Number, default: null },
}, { _id: false });

// A journal voucher. It is never removed: a deleted one keeps its number and its history.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  branch: { type: mongoose.ObjectId, ref: 'Branch', required: true },
  type: { type: mongoose.ObjectId, ref: 'VoucherType', required: true },
  number: { type: String, required: true },
  date: { type: String, required: true },
  adjustmentDate: { type: String, required: true },
  reference: { type: String, default: '' },
  ticketNumber: { type: String, default: '' },
  chequeNumber: { type: String, default: '' },
  chequeStatus: { type: String, enum: ['', ...CHEQUE_STATUSES], default: '' },
  remarks: { type: String, default: '' },
  branchRate: { type: Number, required: true },
  groupRate: { type: Number, required: true },
  lines: [line],
  total: { type: Number, required: true },
  closing: { type: Boolean, default: false }, // clears Opening balance equity
  state: { type: String, enum: ['draft', 'posted', 'deleted'], default: 'draft' },
  locked: { type: Boolean, default: false },
  postings: { type: Number, default: 0 }, // the version number of its last posting
  preparedBy: { type: String, required: true },
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ company: 1, number: 1 }, { unique: true });
schema.index({ branch: 1, date: -1 });

export const Voucher = mongoose.model('Voucher', schema);
