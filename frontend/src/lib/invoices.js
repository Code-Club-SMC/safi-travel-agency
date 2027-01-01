// What the pages of sale invoices share: the values of a new invoice and ticket, and how they go to the server and come back.
import { today } from '@/lib/format';
import { formatAmount, parseAmount, parseRate, rateText } from '@/lib/money';
import { paxOf, SERVICE_FORMS } from '@/lib/serviceForms';

export const PRINTS = {
  report: 'Invoice report', f: 'F-Report', net: 'Invoice net', summary: 'Summary breakup', gross: 'Gross invoice', 'gross-f': 'Gross invoice F', complete: 'Complete breakup',
};
export const INVOICE_IMPORT = { name: 'invoices', title: 'Upload invoices from Excel', what: 'tickets', path: '/uploads/invoices', right: 'upload-invoices' };
export const asChoices = (values) => values.map((value) => ({ value, label: value }));
export const optionsOf = (list) => list.map(({ _id, code, name }) => ({ _id, code, title: name }));

// The server keeps the ids of passengers, so that a ticket can name one before the invoice is saved.
export const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

// 235-7890-876-543 to 235-7890-876-544. Empty when it is not a ticket number.
export function nextTicket(number, step = 1) {
  const digits = number.replace(/\D/g, '');
  if (digits.length !== 13) return '';
  return formatTicket(String(BigInt(digits) + BigInt(step)).padStart(13, '0'));
}
export const formatTicket = (number) => number.replace(/[\s-]/g, '').replace(/^(\d{3})(\d{4})(\d{3})(\d{3})$/, '$1-$2-$3-$4');

const PRICE_KEYS = ['customer', 'supplier', 'customerPercent', 'supplierPercent'];
const EMPTY_ROUTE = { from: '', to: '', airline: '', flight: '', flightClass: '', date: '', departure: '', arrival: '', fareBasis: '' };
export const emptyRoutes = (count = 4) => Array.from({ length: count }, () => ({ ...EMPTY_ROUTE }));
const routesOf = (routes = []) => [...routes.map((route) => ({ ...Object.fromEntries(Object.keys(EMPTY_ROUTE).map((key) => [key, route[key]?._id ?? route[key] ?? ''])) })), ...emptyRoutes(Math.max(0, 4 - routes.length))];

const known = (list, id) => (list.some((one) => one._id === id) ? id : '');
const EMPTY_PRICE = { customerRate: '', supplierRate: '', amounts: {}, cityTaxes: [], dynamicFields: {}, noCost: false, officerPercent: '', officerAmount: '', refresh: false };
export function newTicket({ defaults, suppliers, vendors }, pax = '') {
  return {
    key: newId(), _id: '', service: 'Ticket', pax, ticketType: defaults.ticketType ?? '', supplier: known(suppliers, defaults.ticketSupplier), xo: '', pnr: '', number: '', auto: false, documentType: defaults.documentType ?? '', sector: defaults.sector ?? '',
    gds: defaults.gds ?? '', vendor: known(vendors, defaults.ticketVendor), tourCode: '', issueDate: '', category: defaults.ticketCategory ?? '', block: '', status: defaults.ticketStatus ?? '', remarks: '', ownDate: '',
    routes: emptyRoutes(), conjunctions: [], ...EMPTY_PRICE,
  };
}
const emptyRates = (service) => { const names = Object.fromEntries(Object.keys(SERVICE_FORMS[service].rates ?? {}).map((name) => [name, ''])); return { customer: names, supplier: names }; };
export const emptyFlight = () => ({ key: newId(), sector: '', date: '', departure: '', arrival: '', flight: '', arrivalDate: '' });
// A new hotel, transport, visa, insurance or other service, with the booking defaults.
export function newService(service, { defaults, suppliers, services, rooms, roomViews }, { pax, printName }) {
  const { prefix, isForSeveral, fields } = SERVICE_FORMS[service];
  return {
    ...Object.fromEntries(fields.map(({ name }) => [name, ''])), key: newId(), _id: '', service, block: '', pax: isForSeveral ? '' : pax, paxes: [], flights: [], rates: emptyRates(service), ...EMPTY_PRICE,
    supplier: known(suppliers, defaults[`${prefix}Supplier`]), vendor: known(services[service].vendors, defaults[`${prefix}Vendor`]), category: known(services[service].categories, defaults[`${prefix}Category`]),
    ...(isForSeveral && { number: String(Date.now()) }), ...(['Hotel', 'Transport'].includes(service) && { bookingName: printName }), // the same start as in WizPK
    ...(service === 'Hotel' && { costing: defaults.costing || 'Pax', rooms: '1', extraBeds: '0', room: known(rooms, defaults.room), roomView: known(roomViews, defaults.roomView), status: defaults.hotelStatus || 'Confirm' }),
  };
}

const textOf = (value, precision = 2) => (value === null || value === undefined ? '' : formatAmount(value, 0, precision));
// A saved booking as its form shows it. `digits` is { customer, supplier }, the decimals of the currency of each side.
export function bookingOf(booking, digits) {
  const { input, service } = booking;
  const own = (key) => booking[key] ?? '';
  const shared = {
    key: booking._id, _id: booking._id, service, noCost: booking.noCost, refresh: false, customerRate: rateText(input.customerRate), supplierRate: rateText(input.supplierRate),
    saved: { customer: booking.totals.customer.net, supplier: booking.totals.supplier.net }, // to show the old total beside a new one
    amounts: Object.fromEntries(Object.entries(input.amounts).map(([field, typed]) => [field, Object.fromEntries(Object.entries(typed).map(([key, value]) => [key, textOf(value, digits[key] ?? 2)]))])),
    dynamicFields: Object.fromEntries(booking.dynamicFields.map(({ field, value }) => [field._id ?? field, value])),
    officerPercent: textOf(input.officerPercent), officerAmount: textOf(input.officerAmount),
  };
  if (service !== 'Ticket') {
    const start = emptyRates(service);
    return {
      ...Object.fromEntries(SERVICE_FORMS[service].fields.map(({ name }) => [name, String(booking[name]?._id ?? own(name))])), ...shared, supplier: input.supplier, vendor: input.vendor, block: '', cityTaxes: [], pax: own('pax'), paxes: booking.paxes, flights: booking.flights.map((flight) => ({ ...emptyFlight(), ...flight })),
      rates: Object.fromEntries(Object.entries(start).map(([side, names]) => [side, Object.fromEntries(Object.keys(names).map((name) => [name, textOf(booking.rates?.[side]?.[name], digits[side])]))])),
    };
  }
  return {
    ...shared, pax: booking.pax, ticketType: input.ticketType ?? '', supplier: input.supplier, vendor: input.vendor, category: booking.category?._id ?? '', gds: booking.gds?._id ?? '', block: booking.block?._id ?? '',
    ...Object.fromEntries(['xo', 'pnr', 'number', 'documentType', 'sector', 'tourCode', 'issueDate', 'status', 'remarks', 'ownDate'].map((key) => [key, own(key)])),
    auto: false, routes: routesOf(booking.routes), conjunctions: booking.conjunctions.map((one) => ({ number: one.number, routes: routesOf(one.routes) })),
    cityTaxes: input.cityTaxes.map(({ tax, customer, supplier }) => ({ tax, customer: textOf(customer, digits.customer), supplier: textOf(supplier, digits.supplier) })),
  };
}

const wholeOf = (text) => (/^\d{1,3}$/.test(text) ? Number(text) : null);
// The part of a booking that decides its price, or a message for each amount that cannot be read.
export function priceBody(ticket, digits, problems = {}) {
  const read = (text, precision, name, label) => {
    if (!text) return null;
    const value = parseAmount(text, precision);
    if (value === null) problems[name] = `${label} is not an amount. Enter it like 1,500.50.`;
    return value;
  };
  const rate = (text, name) => {
    if (!text) return null;
    if (!parseRate(text)) problems[name] = 'Enter a number above zero, with at most 6 decimals.';
    return parseRate(text) || null;
  };
  return {
    service: ticket.service,
    ...(ticket.rates && { rates: Object.fromEntries(Object.entries(ticket.rates).map(([side, names]) => [side, Object.fromEntries(Object.entries(names).map(([name, text]) => [name, read(text, digits[side], `rates.${side}.${name}`, `"${text}"`)]))])) }),
    ...(ticket.service === 'Hotel' && { checkIn: ticket.checkIn, checkOut: ticket.checkOut, costing: ticket.costing, rooms: wholeOf(ticket.rooms), extraBeds: wholeOf(ticket.extraBeds) }),
    supplier: ticket.block ? '' : ticket.supplier, vendor: ticket.vendor, ticketType: ticket.ticketType, block: ticket.block, refresh: ticket.refresh,
    customerRate: rate(ticket.customerRate, 'customerRate'), supplierRate: rate(ticket.supplierRate, 'supplierRate'),
    amounts: Object.entries(ticket.amounts).map(([field, typed]) => ({ field, ...Object.fromEntries(PRICE_KEYS.map((key) => [key, read(typed[key], digits[key] ?? 2, `amounts.${field}.${key}`, `"${typed[key]}"`)])) })),
    cityTaxes: ticket.cityTaxes.map(({ tax, customer, supplier }) => ({ tax, customer: read(customer || '0', digits.customer, `cityTaxes.${tax}.customer`, `"${customer}"`), supplier: read(supplier || '0', digits.supplier, `cityTaxes.${tax}.supplier`, `"${supplier}"`) })),
    officerPercent: read(ticket.officerPercent, 2, 'officerPercent', 'This percentage'), officerAmount: read(ticket.officerAmount, 2, 'officerAmount', 'This amount'),
  };
}
export function bookingBody(booking, digits) {
  const { key: _key, saved: _saved, dynamicFields, number, ...rest } = booking;
  const body = { ...rest, ...priceBody(booking, digits), supplier: booking.supplier, dynamicFields: Object.entries(dynamicFields).map(([field, value]) => ({ field, value })) };
  if (booking.service === 'Ticket') return { ...body, number: formatTicket(number), conjunctions: booking.conjunctions.map((one) => ({ ...one, number: formatTicket(one.number) })) };
  return { ...body, number, ...(booking.service === 'Transport' && { vehicles: wholeOf(booking.vehicles) }) };
}
// How many adults, children and infants a booking is for.
export function countsOf(booking, passengers) {
  const types = paxOf(booking, passengers).map((pax) => pax.type);
  return Object.fromEntries(['Adult', 'Child', 'Infant'].map((type) => [type.toLowerCase(), types.filter((one) => one === type).length]));
}

const HEAD = ['type', 'mode', 'date', 'printName', 'clientXo', 'remarks'];
export const headOf = (invoice, { defaults }, me) => ({
  type: defaults.invoiceType || 'Booking', mode: defaults.mode || 'Credit', date: today(), printName: '', clientXo: '', remarks: '',
  ...(invoice && Object.fromEntries(HEAD.map((key) => [key, invoice[key]]))),
  adjustmentDate: invoice && invoice.adjustmentDate !== invoice.date ? invoice.adjustmentDate : '', customer: invoice?.customer._id ?? '', visitType: invoice?.visitType._id ?? defaults.visitType ?? '',
  officer: invoice?.officer?._id ?? '', staff: invoice?.staff?._id ?? '', iataNumber: invoice?.iataNumber?._id ?? '',
  customerRate: rateText(invoice?.customerRate), branchRate: rateText(invoice?.branchRate), groupRate: rateText(invoice?.groupRate), branch: invoice?.branch._id ?? me.branch,
});
export const passengerBody = ({ nationality, ...pax }) => ({ ...pax, nationality: nationality?._id ?? nationality ?? '' });

// LHE-DXB-LHE, from the routes of a ticket and of its conjunction tickets.
export function sectorText(booking) {
  const routes = [booking, ...(booking.conjunctions ?? [])].flatMap((one) => one.routes).filter((route) => route.from || route.to);
  return routes.reduce((text, { from, to }, index) => (index && routes[index - 1].to === from ? `${text}-${to}` : `${text}${index ? ', ' : ''}${from}-${to}`), '');
}
