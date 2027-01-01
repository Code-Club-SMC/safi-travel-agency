import mongoose from 'mongoose';

const words = { type: String, default: '' };

// One opening item of a customer or supplier. Each is a document with its own number and ledger entry, so that
// receipts and refunds can settle it later. A deleted one stays, and its number is never used again.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  party: { type: mongoose.ObjectId, ref: 'Party', required: true },
  branch: { type: mongoose.ObjectId, ref: 'Branch', required: true },
  number: { type: String, required: true },
  form: { type: String, enum: ['amount', 'invoice', 'unlisted'], required: true }, // one amount, an invoice of the list, or what the list lacks
  type: { type: String, enum: ['Invoice', 'Refund'], required: true }, // WizPK calls an invoice "Sale"
  invoiceDate: words, // invoices only: ageing counts from it
  invoiceNumber: words,
  description: words,
  bookingCategory: { type: mongoose.ObjectId, ref: 'BookingCategory', default: null }, // customers only
  amount: { type: Number, required: true }, // company currency
  foreignAmount: { type: Number, default: null },
  rate: { type: Number, default: null },
  date: words, // the date it counts from: the day before go-live, or later when that date was closed
  posting: { type: Number, default: 0 }, // counts its postings
  locked: { type: Boolean, default: false },
  deleted: { type: Boolean, default: false },
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ party: 1 });
schema.index({ company: 1, number: 1 }, { unique: true });

export const PartyOpening = mongoose.model('PartyOpening', schema);
