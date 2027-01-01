import mongoose from 'mongoose';
import { chargeRow } from './charges.js';
import { address, contact } from './contactDetails.js';

const words = { type: String, default: '' };
const refTo = (ref) => ({ type: mongoose.ObjectId, ref, default: null });

export const PARTY_KINDS = ['customer', 'supplier', 'officer', 'staff'];

// Someone the agency owes, or who owes the agency. Each one has its own ledger account, which also holds
// its currency and branches. A travel agent is a customer of that type.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  kind: { type: String, enum: PARTY_KINDS, required: true },
  code: { type: String, required: true },
  name: { type: String, required: true }, // for an officer: the first and the last name
  account: { type: mongoose.ObjectId, ref: 'Account', required: true },
  shortName: words,
  details: words,
  ...address,
  contacts: [contact],
  charges: [chargeRow],
  // Officers only
  firstName: words,
  lastName: words,
  commission: { type: Number, default: null }, // hundredths of a percent of the customer's fare, earned when a booking posts
  // Customers only
  customerType: refTo('CustomerType'),
  creditLimit: { type: Number, default: null }, // empty: no limit. Zero: no credit at all
  creditTerm: refTo('CreditTerm'),
  ntn: words,
  salesTaxNumber: words,
  officer: refTo('Party'),
  supplier: refTo('Party'), // the same business as a supplier, with an account of its own
  dynamicFields: [{ _id: false, field: { type: mongoose.ObjectId, ref: 'DynamicField', required: true }, mandatory: { type: Boolean, default: false } }],
  openingChanges: { type: Number, default: 0 }, // counts the changes of its opening items, so that the version of the party changes too
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ company: 1, kind: 1, code: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
schema.index({ account: 1 }, { unique: true });
schema.index({ supplier: 1 }, { unique: true, partialFilterExpression: { supplier: { $type: 'objectId' } } });

export const Party = mongoose.model('Party', schema);
