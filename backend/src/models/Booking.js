import mongoose from 'mongoose';
import { appendOnly } from './appendOnly.js';
import { BOOKING_STATUSES, DOCUMENT_TYPES, TICKET_SECTORS } from './bookingChoices.js';
import { passenger } from './Invoice.js';
import { detailsOf, isRecord } from './serviceDetails.js';
import { SERVICES } from './sharedLists.js';

const words = { type: String, default: '' };
const whole = { type: Number, default: 0 };
const empty = { type: Number, default: null };
const refTo = (ref) => ({ type: mongoose.ObjectId, ref, default: null });
const need = (ref) => ({ type: mongoose.ObjectId, ref, required: true });

// One side of one charge, with the settings that it used. A later correction works from these, whatever the settings say by then.
const charge = new mongoose.Schema({
  side: { type: String, enum: ['customer', 'supplier'], required: true },
  field: refTo('ChargeField'),
  tax: refTo('CityTax'), // a city tax in place of a charge field
  name: { type: String, required: true },
  role: words,
  effect: words,
  refundOnly: { type: Boolean, default: false },
  shown: { type: Boolean, default: true },
  level: words, // whose settings: customer, supplier, officer, vendor or template
  formula: words,
  value: empty,
  row: { debit: refTo('Account'), credit: refTo('Account'), exclude: { type: Boolean, default: false } }, // as set: an empty account is the party
  owed: refTo('Account'), // the account of an other payable charge
  typedAs: { type: String, enum: ['', 'amount', 'percent', 'rate'], default: '' }, // typed by staff, or worked out from the rates of a hotel or a visa
  amount: whole, // in the currency of the party
  companyAmount: whole,
  debit: refTo('Account'),
  credit: refTo('Account'),
  isParty: { type: Boolean, default: true }, // it is in the total of the customer or supplier
  payable: { type: Boolean, default: false },
}, { _id: false });
const total = { gross: whole, net: whole, companyNet: whole };
const totals = { customer: total, supplier: total, excluded: whole, otherPayable: whole, margin: whole };

// Everything about a booking that is money, or decides it. The booking has the latest, and each posting keeps its own copy.
export const price = {
  supplier: need('Party'),
  vendor: need('Vendor'),
  ticketType: refTo('TicketType'),
  customerRate: empty, // for a party in another currency
  supplierRate: empty,
  charges: [charge],
  officer: { party: refTo('Party'), percent: empty, base: whole, amount: whole, typedAs: { type: String, default: '' }, account: refTo('Account'), expense: refTo('Account') },
  totals,
  block: refTo('PnrBlock'), // the group that the seat is from
  seat: empty,
};

export const route = new mongoose.Schema({ from: words, to: words, airline: words, flight: words, flightClass: refTo('FlightClass'), date: words, departure: words, arrival: words, fareBasis: words }, { _id: false });

// The details of the other services. The booking number and the status are fields that tickets have too.
const details = {};
for (const service of SERVICES) {
  for (const [key, [, kind]] of Object.entries(detailsOf(service))) {
    if (!['number', 'status'].includes(key)) details[key] = isRecord(kind) ? refTo(kind.modelName) : typeof kind[0] === 'number' ? empty : words;
  }
}
const rates = Object.fromEntries(['room', 'bed', 'adult', 'child', 'infant'].map((name) => [name, empty]));

// One ticket, hotel, visa or other service on an invoice. A booking that is taken off a posted invoice stays, marked as removed.
const schema = new mongoose.Schema({
  company: need('Company'),
  branch: need('Branch'),
  invoice: need('Invoice'),
  service: { type: String, enum: SERVICES, required: true },
  position: whole,
  pax: refTo('Passenger'), // one of the passengers of the invoice
  paxes: [mongoose.ObjectId], // or some of them, on a hotel, transport or visa
  ownDate: words, // its own adjustment date, or empty for that of the invoice
  category: refTo('BookingCategory'),
  status: { type: String, enum: ['', ...BOOKING_STATUSES], default: '' },
  remarks: words,
  noCost: { type: Boolean, default: false }, // staff confirmed that the supplier charges nothing
  dynamicFields: [{ _id: false, field: need('DynamicField'), value: words }],
  removed: { type: Boolean, default: false },
  // A ticket that was cancelled on or after its day, with what we charge the customer and the supplier charges us for that. It is view only.
  voided: { type: new mongoose.Schema({ date: { type: String, required: true }, own: { type: Boolean, default: false }, reason: words, user: words, at: Date, charges: [charge], totals }, { _id: false }), default: null },
  ...price,
  // Tickets only
  xo: words,
  pnr: words,
  number: words, // 13 digits, with dashes. On the other services it is the booking number
  numbers: [String], // the digits of its own number and of its conjunction tickets, to find duplicates
  documentType: { type: String, enum: ['', ...DOCUMENT_TYPES], default: '' },
  sector: { type: String, enum: ['', ...TICKET_SECTORS], default: '' },
  gds: refTo('Gds'),
  tourCode: words,
  issueDate: words,
  routes: [route],
  conjunctions: [{ _id: false, number: { type: String, required: true }, routes: [route] }],
  // The other services
  ...details,
  flights: [{ _id: false, sector: words, date: words, departure: words, arrival: words, flight: words, arrivalDate: words }], // of the guests of a hotel
  counts: { adult: whole, child: whole, infant: whole }, // the passengers of the booking by type, as they were when it was saved
  rates: { customer: rates, supplier: rates }, // what staff typed to work out the charges of a hotel or a visa
}, { timestamps: true });
schema.index({ invoice: 1, position: 1 });
schema.index({ company: 1, numbers: 1 });
schema.index({ company: 1, pnr: 1 });
schema.index({ block: 1 });
export const Booking = mongoose.model('Booking', schema);

// The passengers of a booking, from those of its invoice.
export const travellersOf = (booking, passengers) => passengers.filter((one) => [booking.pax, ...(booking.paxes ?? [])].some((id) => id && one._id.equals(id)));

// What a booking was worth in one ledger entry, written with that entry and never changed. Sales reports add these up, so they
// always agree with the ledger, also for a month that closed before a correction. `sign` is -1 when it cancels an earlier one.
const posting = new mongoose.Schema({
  company: need('Company'),
  branch: need('Branch'),
  invoice: refTo('Invoice'), // empty on an opening refund, which has no sale here
  booking: refTo('Booking'),
  refund: refTo('Refund'), // when it is a refund, and which of its rows. The amounts are above zero, and `totals.margin` is what the refund itself earned
  refundRow: { type: mongoose.ObjectId, default: null },
  service: { type: String, enum: SERVICES, required: true },
  entry: need('JournalEntry'),
  entryNumber: { type: Number, required: true },
  date: { type: String, required: true }, // the adjustment date of the entry
  documentDate: { type: String, required: true },
  sign: { type: Number, enum: [1, -1], required: true },
  reverses: refTo('BookingPosting'),
  sameDay: { type: Boolean, default: false }, // it cancels the other one on its own day, so neither ever counted
  customer: need('Party'),
  branchRate: { type: Number, required: true },
  groupRate: { type: Number, required: true },
  people: { type: [passenger], default: undefined }, // who travelled when it posted. Older postings have no list, and neither has their reversal
  ...price,
});
posting.index({ company: 1, date: 1 });
posting.index({ company: 1, documentDate: 1 });
posting.index({ booking: 1 });
posting.index({ refund: 1 });
posting.index({ entry: 1 }, { unique: true });
appendOnly(posting, 'The posted figures of a booking cannot be changed. Reverse them instead.');
export const BookingPosting = mongoose.model('BookingPosting', posting);
export const PRICE_FIELDS = Object.keys(price);
