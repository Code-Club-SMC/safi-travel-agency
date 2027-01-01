import mongoose from 'mongoose';

// The lists that bookings and vendors choose from. Every company shares them, except visit types and
// dynamic fields: those have a number prefix, or name a charge, and both belong to one company.
const need = { type: String, required: true };
const words = { type: String, default: '' };
const company = { type: mongoose.ObjectId, ref: 'Company', required: true };
const refTo = (ref) => ({ type: mongoose.ObjectId, ref, required: true });

// `unique` names the fields that no two records may share. "Economy" and "ECONOMY" count as the same.
function list(model, fields, unique = ['name']) {
  const schema = new mongoose.Schema(fields, { timestamps: true, optimisticConcurrency: true });
  for (const field of unique) {
    schema.index({ ...(fields.company && { company: 1 }), [field]: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
  }
  return mongoose.model(model, schema);
}

export const Country = list('Country', { name: need, code: need }, ['name', 'code']);
export const City = list('City', { name: need, code: need, country: refTo('Country') }, ['code']);
export const TERM_UNITS = ['Day', 'Week', 'Month'];
export const CreditTerm = list('CreditTerm', { name: need, term: { type: Number, required: true }, unit: { type: String, enum: TERM_UNITS, required: true }, description: words });
export const CustomerType = list('CustomerType', { name: need, description: words });
export const VisitType = list('VisitType', { company, name: need, description: words, salePrefix: need, refundPrefix: need, block: { type: Boolean, default: false } });
// The services the agency sells. Bookings, vendors, charges and dynamic fields all use these.
export const SERVICES = ['Ticket', 'Hotel', 'Transport', 'Visa', 'Insurance', 'General'];
export const BookingCategory = list('BookingCategory', { name: need, description: words, service: { type: String, enum: SERVICES, required: true } });
// `standard` keeps the two types that the standard accounts are for, whatever they are renamed to.
export const TicketType = list('TicketType', { name: need, standard: words });
export const FlightClassCategory = list('FlightClassCategory', { name: need });
export const FlightClass = list('FlightClass', { name: need, category: refTo('FlightClassCategory'), description: words });
export const Gds = list('Gds', { code: need, name: need, description: words }, ['code', 'name']);
export const IataNumber = list('IataNumber', { name: need, description: words });
export const Room = list('Room', { name: need, description: words });
export const RoomView = list('RoomView', { name: need, description: words });
export const Vehicle = list('Vehicle', { name: need, make: words, vehicleModel: words, registration: need, description: words }, ['registration']);
export const TransportSector = list('TransportSector', { name: need, description: words });
export const VisaType = list('VisaType', { name: need, description: words });
export const TourDocument = list('TourDocument', { name: need, description: words });
export const WorkingShift = list('WorkingShift', { name: need, description: words });
export const FIELD_TYPES = ['Numeric', 'Combo', 'Text'];
export const DynamicField = list('DynamicField', {
  company, name: need, type: { type: String, enum: FIELD_TYPES, required: true }, code: need,
  value: words, // the choices of a Combo, or else what the field starts with on a booking
  chargeField: { type: mongoose.ObjectId, ref: 'ChargeField', default: null },
  services: [{ type: String, enum: SERVICES }],
  locked: { type: Boolean, default: false }, // staff cannot change the value on a booking
}, ['code']);
