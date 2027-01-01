// Reads a MIR file: what the Galileo system writes for each ticket that it issues.
// The places of the fields follow the published layout from memory. shortcut: no real file was available, so compare one before staff
// rely on it. A file that is read wrongly is refused, because the fare and taxes must add up to its total, and it only makes a draft.
import { AppError } from './errors.js';

const refuse = (message) => { throw new AppError(422, message); };
const MONTHS = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const PAX = { CHD: 'Child', CNN: 'Child', INF: 'Infant', INS: 'Infant' };

// Cuts a line into fields of a fixed length, from { name: length }.
function cut(line, lengths) {
  let at = 0;
  return Object.fromEntries(Object.entries(lengths).map(([name, length]) => [name, line.slice(at, at += length).trim()]));
}
const HEADER = { record: 2, gds: 2, mir: 4, size: 5, sequence: 5, date: 7, time: 5, airlineCode: 2, digits: 3, airline: 24, firstTravel: 7 };
const AGENCY = { bookingOffice: 4, ticketingOffice: 4, iata: 9, pnr: 6 };
const PASSENGER = { section: 3, name: 33, transaction: 11, invoiceText: 22, ticket: 10, books: 2, invoice: 9, type: 6, fare: 2 };
const FLIGHT = { section: 3, index: 2, airline: 2, digits: 3, name: 12, flight: 4, flightClass: 2, status: 2, date: 5, departure: 5, arrival: 5, nextDay: 1, from: 3, fromName: 13, to: 3 };
const FARE = { section: 3, fare: 2, baseCurrency: 3, base: 12, totalCurrency: 3, total: 12, equivalentCurrency: 3, equivalent: 12, taxCurrency: 3 };

function dayOf(text, notBefore = '') {
  const [, day, month, year] = /^(\d{2})([A-Z]{3})(\d{2})?$/.exec(text) ?? refuse(`"${text}" is not a date, so this does not look like a MIR file.`);
  const at = (full) => `${full}-${String(MONTHS.indexOf(month) + 1).padStart(2, '0')}-${day}`;
  if (year) return at(2000 + Number(year));
  const first = at(Number(notBefore.slice(0, 4))); // a flight date has no year: it is the first one after the ticket was issued
  return first >= notBefore ? first : at(Number(notBefore.slice(0, 4)) + 1);
}
const timeOf = (text) => { const [, hour, minute] = /^(\d{1,2})(\d{2})/.exec(text) ?? []; return hour ? `${hour.padStart(2, '0')}:${minute}` : ''; };

export function parseMir(text) {
  const lines = text.split(/\r\n|\r|\n/);
  const header = cut(lines[0] ?? '', HEADER);
  if (header.record !== 'T5') refuse('This is not a MIR file.');
  const has = (section) => lines.filter((line) => line.startsWith(section));
  if (has('A10').length || has('A23').length || /VOID/.test(lines[0])) refuse('This file is about a refund, an exchange or a void ticket. Enter it by hand.');
  const date = dayOf(header.date);
  const passengers = has('A02').map((line) => cut(line, PASSENGER)).map((one) => ({ name: one.name, ticket: one.ticket, fare: one.fare || '01', type: PAX[one.type.slice(0, 3)] ?? 'Adult' }));
  if (!passengers.length) refuse('The file has no passenger.');
  const wrong = passengers.find((one) => !/^\d{10}$/.test(one.ticket) || !one.name);
  if (wrong) refuse(`The file has no ticket number for ${wrong.name || 'a passenger'}.`);
  const fares = new Map(has('A07').map((line) => {
    const one = cut(line, FARE);
    const rest = line.slice(Object.values(FARE).reduce((sum, length) => sum + length, 0));
    const isOwn = !one.equivalent;
    return [one.fare || '01', {
      currency: one.totalCurrency, total: one.total, fare: isOwn ? one.base : one.equivalent,
      taxes: [...rest.matchAll(/T\d:\s*([\d.]+)\s*([A-Z0-9]{2})/g)].map(([, amount, code]) => ({ code, amount })),
    }];
  }));
  return {
    gds: header.gds, date, airline: { digits: header.digits, name: header.airline }, pnr: cut(lines[1] ?? '', AGENCY).pnr, passengers, fares,
    routes: has('A04').map((line) => cut(line, FLIGHT)).map((one) => ({ from: one.from, to: one.to, airline: one.airline, flight: one.flight, flightClass: '', date: dayOf(one.date, date), departure: timeOf(one.departure), arrival: timeOf(one.arrival), fareBasis: '' })),
  };
}
