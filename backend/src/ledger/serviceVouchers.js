// The papers that a guest shows to a hotel, a driver or an insurer. They never hold a price.
import { randomBytes } from 'node:crypto';
import { AppError } from '../lib/errors.js';
import { Booking, travellersOf } from '../models/Booking.js';
import { Books } from '../models/Books.js';
import { Invoice } from '../models/Invoice.js';
import { nightsOf } from './rates.js';
import { isAllRefunded, usedOn } from './refunds.js';

// The services on each voucher, by its report.
export const VOUCHERS = { 'umrah-hotel-voucher': ['Hotel', 'Transport'], 'hotel-voucher': ['Hotel'], 'service-voucher': ['Hotel', 'Transport', 'Visa', 'Insurance', 'General'] };

const flightsOf = (bookings) => bookings.flatMap((booking) => (booking.service === 'Ticket'
  ? [booking, ...booking.conjunctions].flatMap((one) => one.routes).map((route) => ({ flight: [route.airline, route.flight].filter(Boolean).join(' '), sector: `${route.from}-${route.to}`, date: route.date, departure: route.departure, arrivalDate: '', arrival: route.arrival }))
  : booking.flights.map(({ flight, sector, date, departure, arrivalDate, arrival }) => ({ flight, sector, date, departure, arrivalDate, arrival }))));

// `invoice` is a posted invoice that the reader may see.
export async function voucherOf(invoice, kind) {
  const [all, books] = [
    await Booking.find({ invoice: invoice._id, removed: false, voided: null }).sort('position').select('-charges -totals -rates -officer -customerRate -supplierRate -supplier')
      .populate({ path: 'vendor', select: 'name city', populate: { path: 'city', select: 'name' } }).populate('room roomView vehicle transportSector visaType category country', 'name').populate('block', 'title').lean(),
    await Books.findOne({ company: invoice.company._id ?? invoice.company }).select('footers').lean(),
  ];
  // A guest does not come for what was refunded as a whole.
  const sold = await Booking.find({ invoice: invoice._id, removed: false }).select('charges officer').lean();
  const used = await usedOn(null, sold);
  const gone = new Set(sold.filter((one) => isAllRefunded(one, used.get(String(one._id)))).map((one) => String(one._id)));
  const bookings = all.filter((one) => !gone.has(String(one._id)));
  const own = bookings.filter((one) => VOUCHERS[kind].includes(one.service));
  if (!own.length) throw new AppError(422, `${invoice.number} has no ${kind === 'hotel-voucher' ? 'hotel' : kind === 'umrah-hotel-voucher' ? 'hotel or transport' : 'hotel, transport, visa, insurance or other service'}, so there is nothing to print.`, { invoiceNumber: 'Choose an invoice with these services.' });
  const people = invoice.passengers.filter((pax) => own.some((one) => travellersOf(one, [pax]).length));
  const guests = kind === 'hotel-voucher' && people.length ? people : invoice.passengers;
  const nameOf = (one) => one?.name ?? '';
  const paxOf = (booking) => travellersOf(booking, invoice.passengers)[0];
  const list = (service, row) => own.filter((one) => one.service === service).map((one) => ({ _id: one._id, ...row(one) }));
  const count = (type) => guests.filter((one) => one.type === type).length;
  return {
    _id: invoice._id, kind, number: invoice.number, date: invoice.date, createdAt: invoice.createdAt, version: invoice.__v, customer: nameOf(invoice.customer), printName: invoice.printName, pnr: [...new Set(bookings.map((one) => one.pnr).filter(Boolean))].join(', '),
    group: [...new Set(bookings.map((one) => one.block?.title).filter(Boolean))].join(', '), packageName: nameOf(invoice.visitType), officer: nameOf(invoice.officer), preparedBy: invoice.preparedBy, branch: invoice.branch._id, terms: books.footers?.umrah ?? '',
    guests: guests.map(({ _id, name, type, passport, nationality }) => ({ _id, name, type, passport, nationality: nameOf(nationality) })), counts: { adult: count('Adult'), child: count('Child'), infant: count('Infant'), total: guests.length },
    flights: flightsOf(bookings),
    hotels: list('Hotel', (one) => ({ name: one.vendor.name, city: nameOf(one.vendor.city), checkIn: one.checkIn, checkOut: one.checkOut, nights: nightsOf(one), room: nameOf(one.room), rooms: one.rooms, view: nameOf(one.roomView), meals: one.packages, voucherNumber: one.voucherNumber })),
    transports: list('Transport', (one) => ({ sector: nameOf(one.transportSector), vehicle: nameOf(one.vehicle), vehicles: one.vehicles, date: one.pickupDate, time: one.pickupTime, flight: one.flight, remarks: one.remarks })),
    visas: list('Visa', (one) => ({ people: travellersOf(one, invoice.passengers).map(({ name, passport }) => ({ name, passport })), number: one.reference, type: nameOf(one.visaType), date: one.applyDate })),
    insurances: list('Insurance', (one) => ({ name: paxOf(one)?.name ?? '', type: paxOf(one)?.type ?? '', vendor: one.vendor.name, policy: one.policy, country: nameOf(one.country), coverage: one.coverage })),
    others: list('General', (one) => ({ date: one.serviceDate, category: nameOf(one.category) || one.vendor.name, reference: one.reference, remarks: one.remarks })),
  };
}
export const withNames = (query) => query.populate('customer visitType officer', 'name').populate('passengers.nationality', 'name').populate({ path: 'branch', populate: { path: 'company' } });

// The long random text in the QR code. It is made the first time that someone prints a voucher of the invoice.
export async function voucherKeyOf(invoiceId) {
  await Invoice.updateOne({ _id: invoiceId, voucherKey: null }, { $set: { voucherKey: randomBytes(24).toString('base64url') } });
  return (await Invoice.findById(invoiceId).select('+voucherKey').lean()).voucherKey;
}
// Only the last letters of a passport number, for the page that needs no login.
export const masked = (passport) => (passport ? `${'•'.repeat(Math.max(3, passport.length - 3))}${passport.slice(-3)}` : '');
