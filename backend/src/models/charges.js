import mongoose from 'mongoose';
import { SERVICES } from './sharedLists.js';

const company = { type: mongoose.ObjectId, ref: 'Company', required: true };
const service = { type: String, enum: SERVICES, required: true };
const words = { type: String, default: '' };
const account = { type: mongoose.ObjectId, ref: 'Account', default: null };

export const FORMULAS = ['', 'PERCENTAGE', 'WHT AIRLINE'];

// The accounts of one side of a charge. An empty account means the party itself: the customer on the
// customer side ($CUSTOMER) and the supplier on the supplier side ($SUPPLIER).
const side = new mongoose.Schema({
  active: { type: Boolean, default: false },
  exclude: { type: Boolean, default: false }, // no party on this side, so it is in no party's total
  debit: account,
  credit: account,
  value: { type: Number, default: null }, // paisa, or hundredths of a percent when the row has a formula
}, { _id: false });

// Which accounts a charge posts to. Service templates, vendors, customers, suppliers and sales officers use the same rows.
export const chargeRow = new mongoose.Schema({
  field: { type: mongoose.ObjectId, ref: 'ChargeField', required: true },
  vendor: { type: mongoose.ObjectId, ref: 'Vendor', default: null }, // on a customer, supplier or officer: only for this vendor
  ticketType: { type: mongoose.ObjectId, ref: 'TicketType', default: null }, // tickets only
  refund: { type: Boolean, default: false }, // a vendor has separate rows for refunds
  formula: { type: String, enum: FORMULAS, default: '' },
  customer: { type: side, default: () => ({}) },
  supplier: { type: side, default: () => ({}) },
}, { _id: false });

// The part that a charge plays in the system, whatever the agency calls it.
export const ROLES = ['main', 'commission', 'extraBed', 'keptBack'];
export const SALES_TAXES = ['GST', 'SST'];
const effect = { type: String, enum: ['', 'adds', 'less'], default: '' }; // empty when the side is not used

const chargeField = new mongoose.Schema({
  company,
  service,
  name: { type: String, required: true }, // the short name in forms and reports, such as FARE
  description: words,
  customer: effect,
  supplier: effect,
  refundOnly: { type: Boolean, default: false },
  role: { type: String, enum: ['', ...ROLES], default: '' },
  payable: account, // the liability account that is owed instead of the supplier
  salesTax: { type: String, enum: ['', ...SALES_TAXES], default: '' }, // the sales tax report that lists this charge
  active: { type: Boolean, default: true },
}, { timestamps: true, optimisticConcurrency: true });
chargeField.index({ company: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
export const ChargeField = mongoose.model('ChargeField', chargeField);

// What the booking form of a service shows, in this order, and the accounts used when nothing else is set.
const template = new mongoose.Schema({
  company,
  service,
  fields: [{ _id: false, field: { type: mongoose.ObjectId, ref: 'ChargeField' }, shown: Boolean }],
  charges: [chargeRow],
}, { timestamps: true, optimisticConcurrency: true });
template.index({ company: 1, service: 1 }, { unique: true });
export const ServiceTemplate = mongoose.model('ServiceTemplate', template);

const cityTax = new mongoose.Schema({
  company,
  code: { type: String, required: true },
  name: { type: String, required: true },
  amount: { type: Number, required: true },
  customerCredit: account, // empty: the same account as the fare
  supplierDebit: account,
}, { timestamps: true, optimisticConcurrency: true });
cityTax.index({ company: 1, code: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
export const CityTax = mongoose.model('CityTax', cityTax);
