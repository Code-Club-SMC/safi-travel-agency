import mongoose from 'mongoose';
import { INVOICE_MODES, INVOICE_TYPES, PAX_TYPES } from './bookingChoices.js';

const words = { type: String, default: '' };
const refTo = (ref) => ({ type: mongoose.ObjectId, ref, default: null });

export const passenger = new mongoose.Schema({
  name: { type: String, required: true },
  type: { type: String, enum: PAX_TYPES, required: true },
  passport: words,
  passportExpiry: words,
  cnic: words,
  email: words,
  phone: words,
  ntn: words,
  nationality: refTo('Country'),
  poi: words,
});
const tourDocument = new mongoose.Schema({ document: { type: mongoose.ObjectId, ref: 'TourDocument', required: true }, reference: words, status: words, count: { type: Number, default: 0 } }, { _id: false });

// A sale to one customer. Its bookings are records of their own, and only they hold money. What is paid and due is never kept here:
// it comes from the ledger. It is never removed: a deleted one keeps its number and its history.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  branch: { type: mongoose.ObjectId, ref: 'Branch', required: true },
  type: { type: String, enum: INVOICE_TYPES, required: true }, // a quotation never posts
  number: { type: String, required: true },
  mode: { type: String, enum: INVOICE_MODES, required: true },
  date: { type: String, required: true },
  adjustmentDate: { type: String, required: true }, // of the bookings that have no date of their own
  customer: { type: mongoose.ObjectId, ref: 'Party', required: true },
  visitType: { type: mongoose.ObjectId, ref: 'VisitType', required: true },
  printName: { type: String, required: true },
  officer: refTo('Party'),
  staff: refTo('Party'),
  clientXo: words,
  remarks: words,
  iataNumber: refTo('IataNumber'),
  customerRate: { type: Number, default: null }, // what new bookings start with, for a customer in another currency
  branchRate: { type: Number, required: true },
  groupRate: { type: Number, required: true },
  passengers: [passenger],
  documents: [tourDocument],
  total: { type: Number, default: 0 }, // company currency, for lists: the sum of its bookings
  payable: { type: Number, default: 0 },
  quotation: refTo('Invoice'), // the quotation that it was made from
  state: { type: String, enum: ['draft', 'posted', 'deleted'], default: 'draft' },
  locked: { type: Boolean, default: false },
  // One named user may correct a locked invoice once.
  permission: { type: new mongoose.Schema({ user: { type: mongoose.ObjectId, ref: 'User' }, reason: String, by: String, at: Date }, { _id: false }), default: null },
  postings: { type: Number, default: 0 }, // the version number of its last posting
  preparedBy: { type: String, required: true },
  voucherKey: { type: String, select: false }, // the secret part of the link in the QR code of its vouchers
  voucherOff: { type: Boolean, default: false },
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ company: 1, number: 1 }, { unique: true });
schema.index({ branch: 1, date: -1 });
schema.index({ customer: 1 });
schema.index({ voucherKey: 1 }, { unique: true, partialFilterExpression: { voucherKey: { $type: 'string' } } });

export const Invoice = mongoose.model('Invoice', schema);
