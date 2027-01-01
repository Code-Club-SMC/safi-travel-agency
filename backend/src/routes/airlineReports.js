// The reports about airlines. They go by the issue date of a ticket, and show the supplier's side: what the tickets cost us.
import { z } from 'zod';
import { groupBy } from '../ledger/partyReports.js';
import { summed } from '../ledger/sales.js';
import { fieldError } from '../lib/errors.js';
import { id, optionalId } from '../lib/validate.js';
import { DOCUMENT_TYPES } from '../models/bookingChoices.js';
import { FlightClass } from '../models/sharedLists.js';
import { currency, report, tick, withDates } from './financeReports.js';
import { documentType, footerOf, inSoldGroups, needsInvoiceType, sold, supplierName } from './salesReports.js';

const NOTE = 'By the issue date of each ticket, or the invoice date when it has none.';
const issued = (books, input, request) => sold(books, { ...input, service: 'Ticket' }, request, { dates: 'issueDate' });
const airlineName = (row) => `${row.airline} (${row.airlineCode})`;
const bySector = (rows) => [...groupBy(rows, airlineName)].flatMap(([airline, list]) => summed(list, (row) => row.sector, (row) => ({ _id: `${airline} ${row.sector}`, airline, sector: row.sector || 'No sector' })).sort((a, b) => a.sector.localeCompare(b.sector)));

// A ticket counts once, under its whole route.
report('airline-sectors', withDates({ invoiceType: needsInvoiceType, supplier: optionalId, airline: optionalId, currency }), async (books, input, request) => {
  const rows = bySector(await issued(books, input, request));
  return { rows: inSoldGroups(rows, (row) => row.airline), footer: footerOf(rows, 'Grand total'), note: NOTE };
});
report('airline-sector-summary', withDates({
  invoiceType: needsInvoiceType, customer: optionalId, supplier: optionalId, documentType: z.enum(DOCUMENT_TYPES, 'Document type is required.'), stockType: id('Stock type'), airline: id('Airline'), currency,
}), async (books, input, request) => {
  const rows = bySector(await issued(books, input, request));
  return { rows: inSoldGroups(rows, (row) => row.airline), footer: footerOf(rows, 'Grand total'), note: NOTE };
});

// Net = fare - KB - commission + tax held back + service fee and the rest. Net and taxes together are the total of the supplier.
report('airline-sales-summary', withDates({ supplier: optionalId, documentType, currency }), async (books, input, request) => {
  const tickets = (await issued(books, input, request)).map((row) => {
    const { costFare, costTaxes, kbReceived, commission, payable } = row.money;
    return { ...row, money: { fare: costFare, kb: kbReceived, commission, other: payable - costTaxes - costFare + kbReceived + commission, net: payable - costTaxes, taxes: costTaxes, payable } };
  });
  const rows = [...groupBy(tickets, airlineName)].sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([airline, list]) => summed(list, (row) => row.supplierId, (row) => ({ _id: `${airline} ${row.supplierId}`, airline, name: supplierName(row) })).sort((a, b) => a.name.localeCompare(b.name)));
  return { rows: inSoldGroups(rows, (row) => row.airline), footer: footerOf(rows, 'Grand total'), note: NOTE };
});

report('pnrs-by-airline', withDates({ invoiceType: needsInvoiceType, supplier: id('Supplier'), documentType, stockType: optionalId, airline: optionalId }), async (books, input, request) => {
  const rows = (await issued(books, input, request)).map((row) => ({ ...row, money: { fare: row.money.costFare, taxes: row.money.costTaxes, total: row.money.costFare + row.money.costTaxes } }));
  return { rows: inSoldGroups(rows, airlineName), footer: footerOf(rows, 'Grand total'), note: `${NOTE} The total is the fare and the taxes only, so it is not what we owe the supplier.` };
});

report('pnr-wise', withDates({ category: optionalId, airline: optionalId, currency, onlyPnr: tick(false) }), async (books, input, request) => {
  const rows = (await issued(books, input, request)).filter((row) => row.pnr || !input.onlyPnr).sort((a, b) => a.pnr.localeCompare(b.pnr) || a.issueDate.localeCompare(b.issueDate));
  return { rows, footer: footerOf(rows), note: NOTE };
});

report('tickets-by-class', withDates({ invoiceType: needsInvoiceType, supplier: optionalId, documentType, stockType: optionalId, flightClass: id('Flight class'), airline: id('Airline'), currency }), async (books, input, request) => {
  const flightClass = await FlightClass.findById(input.flightClass).lean();
  if (!flightClass) throw fieldError('flightClass', 'Choose a flight class from the list.');
  const rows = (await issued(books, input, request)).filter((row) => row.flightClassId === input.flightClass);
  return { rows, footer: footerOf(rows), note: `${NOTE} The class is that of the first flight.` };
});
