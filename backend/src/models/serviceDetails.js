// What a booking of each service says besides its price. The form, the checks and the history all follow this list.
// Each detail is [label, kind, isRequired]: a 'day', a 'time', words with their longest length, a whole number as [least, most],
// a list of choices, or the record that it is chosen from.
import { BOOKING_STATUSES, COSTING_OPTIONS } from './bookingChoices.js';
import { Country, Room, RoomView, TransportSector, Vehicle, VisaType } from './sharedLists.js';

const number = (isRequired) => ({ number: ['Booking number', 50, isRequired] });
const reference = { reference: ['Reference no.', 50] };
export const SERVICE_DETAILS = {
  Hotel: {
    vendor: 'Hotel', checkIn: ['Check-in', 'day', true], checkOut: ['Check-out', 'day', true], room: ['Room', Room, true], roomView: ['Room view', RoomView, true], packages: ['Packages', 100], ...number(true), voucherNumber: ['Hotel voucher no.', 50],
    costing: ['Costing option', COSTING_OPTIONS, true], rooms: ['Room qty', [1, 999], true], extraBeds: ['Extra bed qty', [0, 999]], status: ['Booking status', BOOKING_STATUSES, true], bookingName: ['Booking name', 100, true],
  },
  Transport: {
    vendor: 'Car rental', vehicle: ['Vehicle', Vehicle, true], transportSector: ['Sector', TransportSector], ...number(true), ...reference, bookingName: ['Booking name', 100],
    pickupDate: ['Pickup date', 'day'], pickupTime: ['Pickup time', 'time'], flight: ['Flight no.', 20], vehicles: ['Vehicle qty', [0, 999]],
  },
  Visa: { vendor: 'Visa agency', visaType: ['Visa type', VisaType, true], ...number(true), ...reference, applyDate: ['Visa apply date', 'day'], expiryDate: ['Expiry date', 'day'], visaPackage: ['Visa package', 100] },
  Insurance: {
    vendor: 'Insurance vendor', bookingDate: ['Booking date', 'day'], policy: ['Policy no.', 50], departureDate: ['Departure date', 'day'], country: ['Travel country', Country], ...number(), ...reference,
    beneficiary: ['Beneficiary name', 100], relation: ['Beneficiary relation', 50], coverage: ['Coverage', 100],
  },
  General: { vendor: 'Vendor', serviceDate: ['Date', 'day', true], ...number(), ...reference, stockItem: ['Stock item no.', 50] },
};
// The name of a booking of each service, in messages and on the pages.
export const SERVICE_NAMES = { Ticket: 'Ticket', Hotel: 'Hotel', Transport: 'Transport', Visa: 'Visa', Insurance: 'Insurance', General: 'Other service' };
// These services are for some or all passengers of the invoice. The others are for one.
export const FOR_SEVERAL = ['Hotel', 'Transport', 'Visa'];
export const detailsOf = (service) => { const { vendor: _vendor, ...details } = SERVICE_DETAILS[service] ?? {}; return details; };
export const vendorName = (service) => SERVICE_DETAILS[service]?.vendor ?? 'Airline';
export const isRecord = (kind) => typeof kind === 'function';
