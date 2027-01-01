import mongoose from 'mongoose';
import { price, route } from './Booking.js';
import { BOOKING_STATUSES, DOCUMENT_TYPES, REFUND_TYPES, TICKET_SECTORS } from './bookingChoices.js';
import { passenger } from './Invoice.js';
import { SERVICES } from './sharedLists.js';

const words = { type: String, default: '' };
const refTo = (ref) => ({ type: mongoose.ObjectId, ref, default: null });
const need = (ref) => ({ type: mongoose.ObjectId, ref, required: true });

// The ticket of an opening refund. It was sold before go-live, so there is no booking to read it from.
const ticket = new mongoose.Schema({
  xo: words, pnr: words, documentType: { type: String, enum: ['', ...DOCUMENT_TYPES], default: '' }, sector: { type: String, enum: ['', ...TICKET_SECTORS], default: '' }, gds: refTo('Gds'), tourCode: words, issueDate: words, status: { type: String, enum: ['', ...BOOKING_STATUSES], default: '' }, category: refTo('BookingCategory'),
  routes: [route], conjunctions: [{ _id: false, number: { type: String, required: true }, routes: [route] }], block: refTo('PnrBlock'), // the group is information only: its seat never was in our books
}, { _id: false });

// What is given back of one booking. Its amounts are above zero, and its accounts are those of the sale turned round.
const row = new mongoose.Schema({
  booking: refTo('Booking'), // empty on an opening refund
  service: { type: String, enum: SERVICES, required: true },
  number: words, // the ticket number on the refund, which can be that of the refund notice
  people: [passenger], // who gets their money back
  ownDate: words, // its own adjustment date after a correction, or empty for that of the refund
  remarks: words,
  seatFree: { type: Boolean, default: false }, // a seat of a group that can be sold again
  removed: { type: Boolean, default: false }, // taken off a posted refund. It stays for the reports of the days that it counted
  ticket: { type: ticket, default: null },
  ...price,
});

// Money given back for a sale invoice, or for one ticket that was sold before go-live. What is paid out and what is
// still free comes from the ledger. It is never removed: a deleted one keeps its number and its history.
const schema = new mongoose.Schema({
  company: need('Company'),
  branch: need('Branch'),
  opening: { type: Boolean, default: false },
  number: { type: String, required: true },
  type: { type: String, enum: REFUND_TYPES, required: true }, // a label only: the state decides what posts
  invoice: refTo('Invoice'),
  oldInvoice: words, // the invoice number of an opening refund, as typed
  date: { type: String, required: true },
  adjustmentDate: { type: String, required: true },
  customer: need('Party'),
  remarks: words,
  branchRate: { type: Number, required: true },
  groupRate: { type: Number, required: true },
  rows: [row],
  total: { type: Number, default: 0 }, // company currency, for lists: the sum of its rows
  payable: { type: Number, default: 0 },
  state: { type: String, enum: ['draft', 'posted', 'deleted'], default: 'draft' },
  locked: { type: Boolean, default: false },
  postings: { type: Number, default: 0 },
  preparedBy: { type: String, required: true },
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ company: 1, number: 1 }, { unique: true });
schema.index({ branch: 1, date: -1 });
schema.index({ invoice: 1 });
schema.index({ 'rows.booking': 1 });

export const Refund = mongoose.model('Refund', schema);
export const rowsOf = (refund) => refund.rows.filter((one) => !one.removed);
