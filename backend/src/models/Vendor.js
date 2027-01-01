import mongoose from 'mongoose';
import { chargeRow } from './charges.js';
import { address, contact } from './contactDetails.js';
import { SERVICES } from './sharedLists.js';

const need = { type: String, required: true };
const words = { type: String, default: '' };

// An airline, a hotel or another company whose service the agency sells. Money is owed to a supplier, never to a vendor.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  service: { type: String, enum: SERVICES, required: true }, // an airline is a Ticket vendor
  code: need,
  name: need,
  shortName: words,
  details: words,
  ...address,
  // Airlines only
  characterCode: words,
  digitCode: words, // the first three digits of its ticket numbers
  iataAirline: { type: Boolean, default: false },
  autoTicket: { type: Boolean, default: false },
  nextTicket: words, // 13 digits, given to the next ticket when autoTicket is on
  // Hotels only
  rank: words,
  distance: words,
  rateBasis: words,
  contacts: [contact],
  charges: [chargeRow],
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ company: 1, service: 1, code: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

export const Vendor = mongoose.model('Vendor', schema);
