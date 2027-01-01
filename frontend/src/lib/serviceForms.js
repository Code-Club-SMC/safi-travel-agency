// The forms of the services besides tickets, in the order of their fields. The server checks the same fields again.
// A field is { name, label, type, list, required, max }. `list` names what it chooses from in the options of the invoice form.
import { formatDate } from '@/lib/format';

const field = (name, label, more) => ({ name, label, type: 'text', max: 50, ...more });
const chosen = (name, label, list, required) => field(name, label, { type: 'search', list, required });
const day = (name, label, more) => field(name, label, { type: 'date', ...more });
const need = { required: true };

const supplier = chosen('supplier', 'Supplier', 'suppliers', true);
const category = chosen('category', 'Category', 'categories');
const reference = field('reference', 'Reference no.');
const ownDate = day('ownDate', 'Adjustment date', { hint: 'Leave empty to use the date of the invoice.' });
const remarks = field('remarks', 'Remarks', { max: 500 });
const pax = field('pax', 'Pax', { type: 'pax', required: true });
const vendorOf = (label) => chosen('vendor', label, 'vendors', true);

export const SERVICE_FORMS = {
  Hotel: {
    title: 'Hotels', name: 'hotel', prefix: 'hotel', isForSeveral: true, rates: { room: 'Room charge', bed: 'Extra bed charge' },
    fields: [
      day('checkIn', 'Check-in', need), day('checkOut', 'Check-out', need), supplier, vendorOf('Hotel'), chosen('room', 'Room', 'rooms', true), chosen('roomView', 'Room view', 'roomViews', true), field('packages', 'Packages', { max: 100, hint: 'The meal type on the hotel voucher.' }), field('number', 'Booking number', need), field('voucherNumber', 'Hotel voucher no.'),
      field('nights', 'Nights', { type: 'nights' }), field('costing', 'Costing option', { type: 'choice', list: 'costings', required: true }), field('rooms', 'Room qty', { type: 'whole', least: 1, required: true }), field('extraBeds', 'Extra bed qty', { type: 'whole' }), field('status', 'Booking status', { type: 'choice', list: 'statuses', required: true }), category, field('bookingName', 'Booking name', { max: 100, required: true }), ownDate, remarks,
    ],
  },
  Transport: {
    title: 'Transport', name: 'transport', prefix: 'transport', isForSeveral: true,
    fields: [
      supplier, vendorOf('Car rental'), chosen('vehicle', 'Vehicle', 'vehicles', true), chosen('transportSector', 'Sector', 'transportSectors'), field('number', 'Booking number', need), reference, category, field('bookingName', 'Booking name', { max: 100 }), ownDate,
      day('pickupDate', 'Pickup date'), field('pickupTime', 'Pickup time', { type: 'time' }), field('flight', 'Flight no.', { max: 20 }), field('vehicles', 'Vehicle qty', { type: 'whole' }), remarks, // the voucher prints these four, and the images have no field for them
    ],
  },
  Visa: {
    title: 'Visas', name: 'visa', prefix: 'visa', isForSeveral: true, rates: { adult: 'Adult', child: 'Child', infant: 'Infant' },
    fields: [
      supplier, vendorOf('Visa agency'), chosen('visaType', 'Visa type', 'visaTypes', true), field('number', 'Booking number', need), reference, day('applyDate', 'Visa apply date'), day('expiryDate', 'Expiry date', { after: 'applyDate', hint: 'Choose the visa apply date first.' }),
      field('visaPackage', 'Visa package', { max: 100 }), ownDate, category, remarks,
    ],
  },
  Insurance: {
    title: 'Insurance', name: 'insurance', prefix: 'insurance',
    fields: [
      supplier, vendorOf('Insurance vendor'), pax, day('bookingDate', 'Booking date'), field('policy', 'Policy no.'), day('departureDate', 'Departure date'), chosen('country', 'Travel country', 'countries'), field('number', 'Booking number'), reference, field('beneficiary', 'Beneficiary name', { max: 100 }),
      field('relation', 'Beneficiary relation'), field('coverage', 'Coverage', { max: 100 }), category, ownDate, remarks,
    ],
  },
  General: { title: 'Other services', name: 'other service', prefix: 'general', fields: [supplier, vendorOf('Vendor'), pax, day('serviceDate', 'Date', need), field('number', 'Booking number'), reference, category, field('stockItem', 'Stock item no.'), ownDate, remarks] },
};
export const SERVICE_NAMES = { Ticket: 'Ticket', Hotel: 'Hotel', Transport: 'Transport', Visa: 'Visa', Insurance: 'Insurance', General: 'Other service' };
export const nightsOf = ({ checkIn, checkOut }) => (checkIn && checkOut ? Math.max(0, (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000) : 0);

// The passengers of a booking: one on a ticket, insurance or other service, and any number on the others.
export const paxOf = (booking, passengers) => passengers.filter((pax) => pax._id === booking.pax || booking.paxes?.includes(pax._id));
export const paxNames = (booking, passengers) => paxOf(booking, passengers).map((pax) => pax.name).join(', ');

// A message for each field of a service that is empty or wrong.
export function checkService(booking) {
  const { fields, isForSeveral } = SERVICE_FORMS[booking.service];
  const problems = {};
  for (const { name, label, type, required, least = 0 } of fields) {
    const value = String(booking[name] ?? '').trim();
    if (type === 'nights') continue;
    if (required && !value) problems[name] = `${label} is required.`;
    else if (type === 'whole' && value && !(/^\d{1,3}$/.test(value) && Number(value) >= least)) problems[name] = `Enter a whole number from ${least} to 999.`;
  }
  if (booking.checkIn && booking.checkOut && booking.checkOut <= booking.checkIn) problems.checkOut = 'Check-out must be after check-in.';
  if (booking.applyDate && booking.expiryDate && booking.expiryDate < booking.applyDate) problems.expiryDate = 'The expiry date must be the same as or after the apply date.';
  if (isForSeveral && !booking.paxes.length && (booking.service === 'Visa' || (booking.service === 'Hotel' && booking.costing !== 'Room'))) problems.paxes = booking.service === 'Visa' ? 'Add the passengers. The visa rates are for each of them.' : `Add the passengers. The costing option ${booking.costing} multiplies by them.`;
  return problems;
}
// One line about a booking, for the invoice page and its print-outs. A ticket has its sectors instead.
export function describeService(booking) {
  const nights = nightsOf(booking);
  const parts = {
    Hotel: () => [booking.vendor.name, `${formatDate(booking.checkIn)} to ${formatDate(booking.checkOut)}`, `${nights} ${nights === 1 ? 'night' : 'nights'}`, booking.room && `${booking.rooms} x ${booking.room.name}`],
    Transport: () => [booking.transportSector?.name, booking.vehicle?.name, formatDate(booking.pickupDate)],
    Visa: () => [booking.visaType?.name, booking.visaPackage],
    Insurance: () => [booking.country?.name, booking.policy && `Policy ${booking.policy}`, booking.coverage],
    General: () => [booking.vendor.name, formatDate(booking.serviceDate)],
  }[booking.service]();
  return parts.filter(Boolean).join(', ');
}
// The details of a booking with their labels, as the invoice page lists them.
export const serviceFacts = (booking) => Object.fromEntries(SERVICE_FORMS[booking.service].fields.filter(({ type }) => type !== 'pax').map(({ name, label, type }) => {
  const value = booking[name];
  const shown = { date: () => formatDate(value), nights: () => String(nightsOf(booking)), search: () => value?.name, whole: () => String(value ?? '') }[type];
  return [label, shown ? shown() : value];
}));
