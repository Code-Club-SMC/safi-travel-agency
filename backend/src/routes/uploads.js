// Invoices from files: tickets in an Excel sheet, and the MIR files that Galileo writes for each ticket. Both make drafts only, so somebody checks them before they post.
import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { pricing } from '../ledger/bookings.js';
import { companyOf, openBooks } from '../ledger/books.js';
import { bookingsOf } from '../ledger/invoices.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { rateOn } from '../ledger/posting.js';
import { today } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import { moneyText, parseAmount, RATE_OF_ONE } from '../lib/money.js';
import { parseMir } from '../lib/mir.js';
import { check, optionalText, readDate } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { DOCUMENT_TYPES, INVOICE_MODES, PAX_TYPES, TICKET_SECTORS } from '../models/bookingChoices.js';
import { Books } from '../models/Books.js';
import { CityTax } from '../models/charges.js';
import { CompanyGroup } from '../models/CompanyGroup.js';
import { EdiMapping } from '../models/EdiMapping.js';
import { Party } from '../models/Party.js';
import { BookingCategory, Gds, TicketType, VisitType } from '../models/sharedLists.js';
import { Vendor } from '../models/Vendor.js';
import { createInvoice, formatTicket, invoiceSchema } from './invoices.js';

export const uploadRoutes = Router();
const UNDO = new Error('The upload is not saved');
const MAX_ROWS = 200;
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const messagesOf = (error) => (error.fields ? Object.values(error.fields) : [error.message]);
const paxId = (index) => (index + 1).toString(16).padStart(24, '0');

async function lists(session, request, books) {
  const { company } = books;
  const all = (model, filter = {}) => model.find(filter).session(session).lean();
  return {
    customers: await all(Party, { company, kind: 'customer' }), suppliers: await all(Party, { company, kind: 'supplier' }), officers: await all(Party, { company, kind: 'officer' }), vendors: await all(Vendor, { company, service: 'Ticket' }),
    visitTypes: await all(VisitType, { company }), categories: await all(BookingCategory, { service: 'Ticket' }), ticketTypes: await all(TicketType), gds: await all(Gds),
    fields: (await pricing(session, books, request.branch.company.currency).settingsOf('Ticket')).fields.filter((field) => field.active && !field.refundOnly),
    defaults: books.defaults ?? {},
  };
}
// The branch and group rate of a day, as on the invoice form.
async function ratesOf(session, request, date) {
  const { currency } = request.branch.company;
  const group = await CompanyGroup.findOne().session(session);
  return { branchRate: await rateOn(session, request.branch.currency, currency, date) ?? RATE_OF_ONE, groupRate: await rateOn(session, group.currency, currency, date) ?? RATE_OF_ONE };
}

// ---------- Excel ----------
// { key: [heading, required, example] }. An empty cell of a list takes what the Booking defaults page says.
const COLUMNS = {
  invoice: ['Invoice', true, '1'], date: ['Invoice date', true, '15/04/2027'], customer: ['Customer code', true, 'EX-1'], printName: ['Print name', false, ''], visitType: ['Visit type', false, ''], mode: ['Payment mode', false, 'Credit'], officer: ['SPO code', false, ''],
  pax: ['Pax', true, 'Example/Passenger'], paxType: ['Pax type', false, 'Adult'], passport: ['Passport no.', false, ''], passportExpiry: ['Passport expiry date', false, ''],
  number: ['Ticket number', true, '999-1234-567-890'], pnr: ['PNR', false, 'ABC123'], vendor: ['Airline code', true, 'EX'], supplier: ['Supplier code', false, 'EX-2'], ticketType: ['Ticket type', false, 'International'], category: ['Category', false, ''],
  documentType: ['Document type', false, 'BSP'], sector: ['Sector', false, 'Single'], gds: ['GDS', false, ''], issueDate: ['Issue date', false, ''], route: ['Route', false, 'LHE-DXB'], departure: ['Departure date', false, ''],
  customerRate: ['Customer exchange rate', false, ''], supplierRate: ['Supplier exchange rate', false, ''], remarks: ['Remarks', false, ''],
  customerTotal: ['Customer total', true, '57,000'], supplierTotal: ['Supplier total', true, '54,000'],
};
// Two columns for each charge that has both sides, and one for the others.
const chargeColumns = (fields) => fields.flatMap((field) => ['customer', 'supplier'].filter((side) => field[side]).map((side) => ({ key: `${field._id} ${side}`, label: `${field.name} ${side}`, required: false, sample: field.role === 'main' ? (side === 'customer' ? '50,000' : '47,000') : '' })));

uploadRoutes.get('/invoices', requireRight('upload-invoices:view'), async (request, response) => {
  const books = await Books.findOne({ company: companyOf(request) });
  const { fields } = await lists(null, request, books);
  response.json({ columns: [...Object.entries(COLUMNS).map(([key, [label, required, sample]]) => ({ key, label, required, sample })), ...chargeColumns(fields)], maxRows: MAX_ROWS });
});

const excelSchema = z.object({
  rows: z.array(z.record(z.string(), z.string().trim().max(500, 'A cell can hold at most 500 characters.'))).min(1, 'The file has no rows below the headings.').max(MAX_ROWS, `A file can have at most ${MAX_ROWS} rows. Split it into smaller files.`),
  fileName: optionalText('File name'), save: z.boolean(),
});

// One ticket of the sheet as the invoice form would send it. `problem` collects what is wrong.
function readTicket(row, found, precision, problem) {
  const { defaults } = found;
  const from = (key, list, label, fallback) => {
    if (!row[key]) { if (!fallback) problem(`${label} is empty, and the Booking defaults page has none.`); return fallback ? String(fallback) : ''; }
    const one = list.find((item) => same(item.code, row[key]) || same(item.characterCode, row[key]) || same(item.name, row[key]));
    if (!one) problem(`${label} "${row[key]}" is not in the list.`);
    return one ? String(one._id) : '';
  };
  const choice = (key, options, label, fallback) => {
    const one = options.find((option) => same(option, row[key] || fallback));
    const wanted = row[key] || fallback;
    if (!one) problem(wanted ? `${label} "${wanted}" must be one of: ${options.join(', ')}.` : `${label} is empty, and the Booking defaults page has none.`);
    return one;
  };
  const date = (key, label) => { const day = readDate(row[key] ?? ''); if (row[key] && !day) problem(`${label} "${row[key]}" is not a date. Write it like 15/04/2027.`); return day; };
  const supplier = from('supplier', found.suppliers, 'Supplier code', defaults.ticketSupplier);
  const amounts = [];
  for (const field of found.fields) {
    const typed = {};
    for (const side of ['customer', 'supplier'].filter((one) => field[one])) {
      const text = row[`${field._id} ${side}`];
      if (!text) { typed[side] = 0; continue; } // the file says everything that was charged, so nothing is added by a formula
      typed[side] = parseAmount(text, precision(side === 'customer' ? row.customer : supplier, side));
      if (typed[side] === null) problem(`${field.name} ${side} "${text}" is not an amount. Enter it without a minus: the charge itself says whether it adds or takes away.`);
    }
    amounts.push({ field: String(field._id), ...typed });
  }
  const rate = (key, label) => { if (!row[key]) return null; const value = parseAmount(row[key], 6); if (!value) problem(`${label} "${row[key]}" is not a rate.`); return value || null; };
  const places = (row.route ?? '').toUpperCase().split(/[\s,/]+/).filter(Boolean).map((leg) => leg.split('-'));
  if (places.some((leg) => leg.length !== 2 || leg.some((place) => !/^[A-Z]{3}$/.test(place)))) problem(`Route "${row.route}" must be like LHE-DXB, with a space between two flights.`);
  const departure = date('departure', 'Departure date');
  return {
    service: 'Ticket', number: row.number, pnr: row.pnr ?? '', vendor: from('vendor', found.vendors, 'Airline code'), supplier, ticketType: from('ticketType', found.ticketTypes, 'Ticket type', defaults.ticketType), category: from('category', found.categories, 'Category', defaults.ticketCategory),
    documentType: choice('documentType', DOCUMENT_TYPES, 'Document type', defaults.documentType), sector: choice('sector', TICKET_SECTORS, 'Sector', defaults.sector), gds: from('gds', found.gds, 'GDS', defaults.gds), issueDate: date('issueDate', 'Issue date'), remarks: row.remarks ?? '',
    supplierRate: rate('supplierRate', 'Supplier exchange rate'), routes: places.map(([start, end], index) => ({ from: start, to: end, airline: '', flight: '', flightClass: '', date: index ? '' : departure, departure: '', arrival: '', fareBasis: '' })), amounts, officerAmount: null,
    noCost: parseAmount(row.supplierTotal ?? '') === 0,
  };
}

async function readSheet(session, request, books, rows, fail) {
  const found = await lists(session, request, books);
  const prices = pricing(session, books, request.branch.company.currency);
  const partyOf = new Map();
  for (const party of [...found.customers, ...found.suppliers]) partyOf.set(String(party._id), await prices.party(party._id));
  const precision = (key, side) => (side === 'customer' ? partyOf.get(String(found.customers.find((one) => same(one.code, key))?._id)) : partyOf.get(key))?.precision ?? 2;
  const groups = new Map();
  rows.forEach((row, index) => {
    for (const [key, [label, required]] of Object.entries(COLUMNS)) if (required && !row[key]) fail(index, `${label} is empty.`);
    const key = (row.invoice ?? '').toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), index]);
  });
  const made = [];
  for (const [key, indexes] of groups) {
    if (!key) continue;
    const [first] = indexes;
    const head = rows[first];
    for (const index of indexes) for (const field of ['date', 'customer', 'visitType', 'mode', 'officer', 'customerRate']) if ((rows[index][field] ?? '') !== (head[field] ?? '')) fail(index, `${COLUMNS[field][0]} differs from row ${first + 2} of the same invoice.`);
    const customer = found.customers.find((one) => same(one.code, head.customer));
    if (!customer) fail(first, `There is no customer with the code "${head.customer}".`);
    const date = readDate(head.date ?? '');
    if (!date) fail(first, `Invoice date "${head.date}" is not a date. Write it like 15/04/2027.`);
    const visitType = head.visitType ? found.visitTypes.find((one) => same(one.name, head.visitType))?._id : found.defaults.visitType;
    if (!visitType) fail(first, head.visitType ? `Visit type "${head.visitType}" is not in the list.` : 'Visit type is empty, and the Booking defaults page has none.');
    const officer = head.officer ? found.officers.find((one) => same(one.code, head.officer))?._id : null;
    if (head.officer && !officer) fail(first, `There is no sales officer with the code "${head.officer}".`);
    const mode = INVOICE_MODES.find((one) => same(one, head.mode || found.defaults.mode || 'Credit'));
    if (!mode) fail(first, `Payment mode "${head.mode}" must be one of: ${INVOICE_MODES.join(', ')}.`);
    const passengers = [];
    const bookings = indexes.map((index) => {
      const row = rows[index];
      let pax = passengers.find((one) => same(one.name, row.pax) && one.passport === (row.passport ?? '').toUpperCase());
      if (!pax) {
        const type = PAX_TYPES.find((one) => same(one, row.paxType || 'Adult'));
        if (!type) fail(index, `Pax type "${row.paxType}" must be one of: ${PAX_TYPES.join(', ')}.`);
        const expiry = readDate(row.passportExpiry ?? '');
        if (row.passportExpiry && !expiry) fail(index, `Passport expiry date "${row.passportExpiry}" is not a date.`);
        passengers.push(pax = { _id: paxId(passengers.length), name: row.pax, type, passport: (row.passport ?? '').toUpperCase(), passportExpiry: expiry });
      }
      return { ...readTicket(row, found, precision, (message) => fail(index, message)), pax: pax._id };
    });
    const customerRate = head.customerRate ? parseAmount(head.customerRate, 6) : null;
    if (head.customerRate && !customerRate) fail(first, `Customer exchange rate "${head.customerRate}" is not a rate.`);
    made.push({ indexes, body: { type: 'Booking', mode, date, adjustmentDate: date, customer: String(customer?._id ?? ''), visitType: String(visitType ?? ''), printName: head.printName || customer?.name, officer: officer && String(officer), customerRate, ...await ratesOf(session, request, date || today()), passengers, bookings } });
  }
  return { made, precision: (side, booking, customer) => partyOf.get(String(side === 'customer' ? customer : booking.supplier)).precision };
}

uploadRoutes.post('/invoices', requireRight('upload-invoices:create'), async (request, response) => {
  const { rows, fileName, save } = check(excelSchema, request.body);
  const reason = `Uploaded from ${fileName || 'an Excel file'}`;
  let result;
  try {
    await inTransaction(async (session) => {
      const books = await openBooks(session, request);
      const errors = [];
      const fail = (index, message) => errors.push({ row: index + 2, message });
      const { made, precision } = await readSheet(session, request, books, rows, fail);
      const wrong = new Set(errors.map((error) => error.row - 2));
      const [invoices, warnings] = [[], []];
      for (const { indexes, body } of made) {
        if (indexes.some((index) => wrong.has(index))) continue;
        try {
          const { invoice, warnings: own } = await createInvoice(session, request, books, check(invoiceSchema, { ...body, reason }));
          const bookings = await bookingsOf(session, invoice);
          bookings.forEach((booking, place) => {
            const index = indexes[place];
            for (const side of ['customer', 'supplier']) {
              const digits = precision(side, booking, invoice.customer);
              const [wanted, total] = [parseAmount(rows[index][`${side}Total`], digits), booking.totals[side].net];
              if (wanted !== total) fail(index, `The charges add up to a ${side} total of ${moneyText(total, digits)}, and the file says ${rows[index][`${side}Total`]}. Correct the amounts.`);
            }
          });
          warnings.push(...own);
          invoices.push({ _id: invoice._id, number: invoice.number, name: body.printName, tickets: bookings.length, total: invoice.total, payable: invoice.payable });
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          const place = /^bookings\.(\d+)/.exec(Object.keys(error.fields ?? {})[0] ?? '')?.[1];
          messagesOf(error).forEach((message) => fail(indexes[place ?? 0], message));
        }
      }
      await closeBooks(session, books);
      result = { rows: rows.length, errors: errors.sort((a, b) => a.row - b.row), warnings: [...new Set(warnings)], invoices, saved: save && !errors.length };
      if (!result.saved) throw UNDO;
    });
  } catch (error) {
    if (error !== UNDO) throw error;
  }
  response.json(result);
});

// ---------- MIR ----------
const mirSchema = z.object({ files: z.array(z.object({ name: optionalText('File name'), text: z.string().max(100_000, 'This file is too large to be a MIR file.') })).min(1, 'Choose at least one file.').max(50, 'Choose at most 50 files at a time.') });

async function addMir(session, request, books, { name, text }) {
  const refuse = (message) => { throw new AppError(422, message); };
  const mir = parseMir(text);
  const found = await lists(session, request, books);
  const { defaults } = found;
  // The file does not say who bought the ticket, or where the agency books it.
  const needed = { customer: 'customer', visitType: 'visit type', ticketSupplier: 'supplier', ticketCategory: 'booking category', ticketType: 'ticket type', sector: 'sector', documentType: 'document type' };
  const missing = Object.entries(needed).filter(([key]) => !defaults[key]).map(([, label]) => label);
  if (missing.length) refuse(`A MIR file does not say the ${missing.join(', ')}. Choose them on the Booking defaults page first.`);
  const vendor = found.vendors.find((one) => one.digitCode === mir.airline.digits) ?? refuse(`There is no airline with the digit code ${mir.airline.digits} (${mir.airline.name}). Add it on the Airline vendors page first.`);
  const { currency } = request.branch.company;
  const gds = found.gds.find((one) => same(one.code, mir.gds))?._id ?? defaults.gds ?? refuse(`There is no GDS with the code ${mir.gds}. Add it on the GDS page first.`);
  const mappings = await EdiMapping.find({ company: books.company }).session(session).lean();
  const taxIds = new Set((await CityTax.find({ company: books.company }).session(session).lean()).map((tax) => String(tax._id)));
  const fare = found.fields.find((field) => field.role === 'main');

  const bookings = mir.passengers.map((passenger, index) => {
    const price = mir.fares.get(passenger.fare) ?? refuse(`The file has no fare for ${passenger.name}.`);
    if (price.currency !== currency) refuse(`The fare is in ${price.currency}, and the file has no amount in ${currency}. Enter this ticket by hand.`);
    const read = (value, what) => parseAmount(value) ?? refuse(`${what} "${value}" is not an amount.`);
    const total = read(price.total, 'The total');
    const byField = new Map([[String(fare._id), read(price.fare, 'The fare')]]);
    const cityTaxes = new Map();
    const unknown = [];
    for (const { code, amount } of price.taxes) {
      const mapping = mappings.find((one) => same(one.code, code));
      const field = mapping?.field ?? found.fields.find((one) => same(one.name, code))?._id;
      const add = (map, key) => map.set(String(key), (map.get(String(key)) ?? 0) + read(amount, `The tax ${code}`));
      if (field) add(byField, field);
      else if (mapping && taxIds.has(String(mapping.tax))) add(cityTaxes, mapping.tax);
      else unknown.push(code);
    }
    if (unknown.length) refuse(`The app does not know the tax ${unknown.length === 1 ? 'code' : 'codes'} ${unknown.join(', ')}. Add ${unknown.length === 1 ? 'it' : 'them'} on the EDI field mapping page.`);
    const sum = [...byField.values(), ...cityTaxes.values()].reduce((a, b) => a + b, 0);
    if (sum !== total) refuse(`The fare and taxes of ${passenger.name} add up to ${moneyText(sum)}, and the file says ${moneyText(total)}.`);
    return {
      service: 'Ticket', pax: paxId(index), supplier: String(defaults.ticketSupplier), vendor: String(vendor._id), ticketType: String(defaults.ticketType), category: String(defaults.ticketCategory), documentType: defaults.documentType, sector: defaults.sector, gds: String(gds),
      number: formatTicket(`${mir.airline.digits}${passenger.ticket}`), pnr: mir.pnr, issueDate: mir.date, routes: mir.routes, amounts: [...byField].map(([field, amount]) => ({ field, customer: amount, supplier: amount })), cityTaxes: [...cityTaxes].map(([tax, amount]) => ({ tax, customer: amount, supplier: amount })),
    };
  });
  const customer = found.customers.find((one) => same(one._id, defaults.customer)) ?? refuse('The customer on the Booking defaults page no longer exists. Choose another one there.');
  const { invoice, warnings } = await createInvoice(session, request, books, check(invoiceSchema, {
    reason: `Uploaded from ${name || 'a MIR file'}`, type: 'Booking', mode: defaults.mode || 'Credit', date: mir.date, adjustmentDate: mir.date, customer: String(customer._id), visitType: String(defaults.visitType), printName: customer.name, officer: customer.officer && String(customer.officer),
    ...await ratesOf(session, request, mir.date), passengers: mir.passengers.map(({ name: pax, type }, index) => ({ _id: paxId(index), name: pax, type })), bookings,
  }));
  return { _id: invoice._id, number: invoice.number, message: [`${bookings.length} ${bookings.length === 1 ? 'ticket' : 'tickets'}, ${moneyText(invoice.total)}.`, ...warnings].join(' ') };
}

// Each file is read alone, so one that fails does not stop the others.
uploadRoutes.post('/mir', requireRight('upload-mir:create'), async (request, response) => {
  const { files } = check(mirSchema, request.body);
  const results = [];
  for (const file of files) {
    try {
      const made = await inTransaction(async (session) => {
        const books = await openBooks(session, request);
        const one = await addMir(session, request, books, file);
        await closeBooks(session, books);
        return one;
      });
      results.push({ name: file.name, done: true, ...made });
    } catch (error) {
      if (!(error instanceof AppError)) console.error(`MIR file ${file.name}`, error);
      results.push({ name: file.name, done: false, message: error instanceof AppError ? messagesOf(error).join(' ') : 'Something went wrong on our side. Try this one again.' });
    }
  }
  response.json(results);
});
