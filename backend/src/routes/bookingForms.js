// How the bookings of an invoice are read from its form: tickets, and the services in models/serviceDetails.js.
import { z } from 'zod';
import { MAX_AMOUNT, MAX_PERCENT, MAX_RATE } from '../lib/money.js';
import { day, id, optionalDay, optionalId, optionalText, text } from '../lib/validate.js';
import { BOOKING_STATUSES, COSTING_OPTIONS, DOCUMENT_TYPES, TICKET_SECTORS } from '../models/bookingChoices.js';
import { detailsOf, FOR_SEVERAL, isRecord, vendorName } from '../models/serviceDetails.js';
import { SERVICES } from '../models/sharedLists.js';

export const rate = z.number().int().min(1, 'The rate must be above zero.').max(MAX_RATE, 'This rate is too large.');
const money = z.number().int().min(0, 'An amount cannot be below zero.').max(MAX_AMOUNT, 'This amount is too large.').nullable().default(null);
const percent = z.number().int().min(0, 'Enter a percentage from 0 to 100.').max(MAX_PERCENT, 'Enter a percentage from 0 to 100.').nullable().default(null);
const time = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/, 'Enter a time like 14:30.').default('');
export const code = (label, max) => optionalText(label, max).transform((value) => value.toUpperCase());
const route = z.object({
  from: code('Origin', 5), to: code('Destination', 5), airline: code('Airline', 5), flight: code('Flight', 10), flightClass: optionalId, date: optionalDay, departure: time, arrival: time, fareBasis: code('Fare basis', 20),
});
const isUsed = (one) => Object.values(one).some(Boolean);
const routes = z.array(route).max(12, 'A ticket can have at most 12 routes.').default([]).transform((list) => list.filter(isUsed));
const ticketNumber = optionalText('Ticket number', 20).transform((value) => value.toUpperCase()).refine((value) => /^[0-9A-Z -]*$/.test(value), 'Use digits, letters and dashes only, like 235-7890-876-543.');
// What decides the price of a booking of any service.
const price = {
  supplier: optionalId,
  customerRate: rate.nullable().default(null), supplierRate: rate.nullable().default(null),
  amounts: z.array(z.object({ field: id('Charge'), customer: money, supplier: money, customerPercent: percent, supplierPercent: percent })).max(100).default([]),
  officerPercent: percent, officerAmount: money,
  refresh: z.boolean().default(false), // use the charge settings of today
};
const ofTicket = {
  vendor: id('Airline'), ticketType: id('Ticket type'), block: optionalId,
  cityTaxes: z.array(z.object({ tax: id('City tax'), customer: money, supplier: money })).max(50).default([]).refine((list) => new Set(list.map((one) => one.tax)).size === list.length, 'Choose each city tax once.'),
};
const always = (value) => z.unknown().optional().transform(() => value);
const ofOthers = (service) => ({ vendor: id(vendorName(service)), ticketType: always(null), block: always(null), cityTaxes: always([]) }); // only tickets have these
const rateNames = z.object({ room: money, bed: money, adult: money, child: money, infant: money }).prefault({});
const rates = z.object({ customer: rateNames, supplier: rateNames }).prefault({});
const count = z.number().int().min(0).max(200).default(0);

// ---------- One booking of the invoice form ----------
const shared = {
  _id: optionalId, ownDate: optionalDay, remarks: optionalText('Remarks', 500), noCost: z.boolean().default(false),
  dynamicFields: z.array(z.object({ field: id('Dynamic field'), value: optionalText('Value', 200) })).max(200).default([]),
};
const ticket = z.object({
  service: z.literal('Ticket'), ...shared, ...price, ...ofTicket, pax: id('Pax'), category: id('Category'), status: z.enum(['', ...BOOKING_STATUSES]).default(''),
  xo: optionalText('XO no.', 50), pnr: code('PNR', 20), number: ticketNumber, auto: z.boolean().default(false), documentType: z.enum(DOCUMENT_TYPES, 'Document type is required.'), sector: z.enum(TICKET_SECTORS, 'Sector is required.'),
  gds: id('GDS'), tourCode: optionalText('Tour code', 50), issueDate: optionalDay, routes,
  conjunctions: z.array(z.object({ number: ticketNumber.refine(Boolean, 'Ticket number is required.'), routes })).max(10).default([]),
});
export const ticketFields = ticket.omit({ service: true, _id: true, ownDate: true, noCost: true, dynamicFields: true, auto: true }); // for a ticket that was sold before go-live
function readerOf([label, kind, isRequired]) {
  if (isRecord(kind)) return isRequired ? id(label) : optionalId;
  if (kind === 'day') return isRequired ? day(label) : optionalDay;
  if (kind === 'time') return time;
  if (typeof kind === 'number') return isRequired ? text(label, kind) : optionalText(label, kind);
  if (typeof kind[0] === 'string') return isRequired ? z.enum(kind, `${label} is required.`) : z.enum(['', ...kind]).default('');
  const [least, most] = kind;
  const whole = z.number(`${label} is required.`).int(`${label} must be a whole number.`).min(least, `${label} must be ${least} or more.`).max(most, `${label} can be at most ${most}.`);
  return isRequired ? whole : whole.nullable().default(null);
}
const flights = z.array(z.object({ sector: code('Sector', 30), date: optionalDay, departure: time, arrival: time, flight: code('Flight no.', 20), arrivalDate: optionalDay })).max(12, 'A hotel can have at most 12 flights.').default([]).transform((list) => list.filter(isUsed));
// Checks between two details: [service, whether they are right, the detail with the message, the message].
const PAIRS = [
  ['Hotel', (one) => one.checkOut > one.checkIn, 'checkOut', 'Check-out must be after check-in.'],
  ['Visa', (one) => !one.applyDate || !one.expiryDate || one.expiryDate >= one.applyDate, 'expiryDate', 'The expiry date must be the same as or after the apply date.'],
];
const serviceSchema = (service) => {
  const details = Object.fromEntries(Object.entries(detailsOf(service)).map(([key, detail]) => [key, readerOf(detail)]));
  const people = FOR_SEVERAL.includes(service)
    ? { pax: always(null), paxes: z.array(id('Pax')).max(200).default([]).transform((list) => [...new Set(list)]) }
    : { pax: id('Pax') };
  const schema = z.object({ service: z.literal(service), ...shared, ...price, ...ofOthers(service), category: optionalId, ...details, ...people, ...(service === 'Hotel' && { flights }), ...(['Hotel', 'Visa'].includes(service) && { rates }) });
  return PAIRS.filter(([name]) => name === service).reduce((all, [, isRight, key, message]) => all.refine(isRight, { path: [key], message }), schema);
};
const OTHERS = SERVICES.filter((service) => service !== 'Ticket');
export const bookingSchema = z.discriminatedUnion('service', [ticket, ...OTHERS.map(serviceSchema)], 'Choose the service of each booking.');

// What the price of a booking needs while staff still type it, so its details can be empty.
const priceOnly = { ...price, _id: optionalId, invoice: optionalId, customer: id('Customer'), officer: optionalId };
export const priceSchema = z.discriminatedUnion('service', [
  z.object({ service: z.literal('Ticket'), ...priceOnly, ...ofTicket }),
  ...OTHERS.map((service) => z.object({
    service: z.literal(service), ...priceOnly, ...ofOthers(service), rates, counts: z.object({ adult: count, child: count, infant: count }).prefault({}),
    checkIn: optionalDay, checkOut: optionalDay, costing: z.enum(['', ...COSTING_OPTIONS]).default(''), rooms: z.number().int().min(0).max(999).nullable().default(null), extraBeds: z.number().int().min(0).max(999).nullable().default(null),
  })),
], 'Choose the service of the booking.');

// Whether each record that the details name still exists.
export async function checkDetails(session, row, fail) {
  for (const [key, [label, kind]] of Object.entries(detailsOf(row.service))) {
    if (isRecord(kind) && row[key] && !await kind.exists({ _id: row[key] }).session(session)) fail(`choose the ${label.toLowerCase()} from the list.`);
  }
}
