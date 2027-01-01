import mongoose from 'mongoose';

const words = { type: String, default: '' };
const refTo = (ref) => ({ type: mongoose.ObjectId, ref, default: null });
const need = (ref) => ({ type: mongoose.ObjectId, ref, required: true });

export const SEAT_STATES = ['free', 'sold', 'returned', 'expired'];
const seat = new mongoose.Schema({
  number: { type: Number, required: true },
  cost: { type: Number, required: true }, // company currency. All seats together are the cost of the block
  state: { type: String, enum: SEAT_STATES, default: 'free' },
  allocation: refTo('SeatAllocation'), // the customer it is kept for
  booking: refTo('Booking'),
  freeFrom: words, // the day on which a refund or a void gave it back: until then it was sold
  movement: refTo('PnrBlock'), // the one of `movements` that returned or wrote it off
}, { _id: false });
// Seats that went back to the supplier, or that nobody bought before the flight.
const movement = new mongoose.Schema({
  kind: { type: String, enum: ['returned', 'expired'], required: true },
  date: { type: String, required: true },
  account: refTo('Account'), // where the cost of unsold seats goes
  amount: { type: Number, required: true },
  foreignAmount: { type: Number, default: null },
  count: { type: Number, required: true },
  reason: words,
  undone: { type: Boolean, default: false },
});

// Seats of one flight that the agency bought as a group. They are an asset until each is sold, returned or written off.
const schema = new mongoose.Schema({
  company: need('Company'),
  branch: need('Branch'),
  number: { type: String, required: true },
  title: { type: String, required: true },
  startDate: { type: String, required: true },
  endDate: { type: String, required: true },
  vendor: need('Vendor'),
  count: { type: Number, required: true },
  cost: { type: Number, required: true }, // of the whole block, in the currency of the supplier
  rate: { type: Number, default: null },
  companyCost: { type: Number, required: true },
  purchaseDate: { type: String, required: true },
  pnr: { type: String, required: true },
  supplier: need('Party'),
  mother: refTo('PnrBlock'),
  sector: { type: String, required: true },
  remarks: words,
  beforeGoLive: { type: Boolean, default: false }, // the opening balance of Seat blocks holds its cost, so it posts nothing
  seats: [seat],
  movements: [movement],
  state: { type: String, enum: ['posted', 'deleted'], default: 'posted' },
  postings: { type: Number, default: 0 },
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ company: 1, number: 1 }, { unique: true });
export const PnrBlock = mongoose.model('PnrBlock', schema);

// Seats of a block that are kept for one customer. It posts nothing: a seat is sold on an invoice.
const allocation = new mongoose.Schema({
  company: need('Company'),
  branch: need('Branch'),
  customer: need('Party'),
  block: need('PnrBlock'),
  date: { type: String, required: true },
  count: { type: Number, required: true },
  price: { type: Number, required: true }, // for each seat, in the currency of the customer
  remarks: words,
  state: { type: String, enum: ['Allocated', 'Unallocated'], default: 'Allocated' },
}, { timestamps: true, optimisticConcurrency: true });
allocation.index({ company: 1, block: 1 });
export const SeatAllocation = mongoose.model('SeatAllocation', allocation);
