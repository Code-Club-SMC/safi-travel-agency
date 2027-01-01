// The reports about sales. Every figure comes from the posted bookings, so each one agrees with the ledger.
import { z } from 'zod';
import { groupBy, total } from '../ledger/partyReports.js';
import { inGroups } from '../ledger/positions.js';
import { bookingsByEntry, chargesOf, digitsOfCurrencies, inTotals, shownIn, soldBookings, summed, taxNames, totalRow, unsoldSeats } from '../ledger/sales.js';
import { invoicePayments } from '../ledger/statements.js';
import { fieldError } from '../lib/errors.js';
import { id, optionalDay, optionalId, optionalText, text } from '../lib/validate.js';
import { ownParties } from '../middleware/access.js';
import { DOCUMENT_TYPES } from '../models/bookingChoices.js';
import { ChargeField, CityTax } from '../models/charges.js';
import { Invoice } from '../models/Invoice.js';
import { Party } from '../models/Party.js';
import { PnrBlock } from '../models/PnrBlock.js';
import { SERVICES } from '../models/sharedLists.js';
import { beginningRow, currency, ledger, oneOf, report, tick, withDates } from './financeReports.js';
import { dateType, findCustomers, findParty } from './partyReports.js';
import { paging } from './reports.js';

// ---------- What the sales reports share ----------
export const invoiceType = oneOf('Sale', 'Refund');
export const needsInvoiceType = z.enum(['Sale', 'Refund'], 'Invoice type is required.');
export const documentType = oneOf('', ...DOCUMENT_TYPES);
export const branchCodes = (request) => new Map(request.assignedBranches.map((branch) => [String(branch._id), branch.code]));
export const sold = (books, input, request, options) => soldBookings(books, { ...input, codes: branchCodes(request), allowed: { customer: ownParties(request, 'customer')._id, supplier: ownParties(request, 'supplier')._id } }, options);
export const footerOf = (rows, name = 'Total') => (rows.length ? [totalRow(name, rows)] : []);
export const supplierName = (row) => `${row.supplier} (${row.supplierCode})`;
// Each row keeps its own number, which leaves out the headings and totals.
export function inSoldGroups(rows, nameOf, last) {
  let no = 0;
  return inGroups(rows, nameOf, [], last, inTotals).map((row) => (row.heading || row.bold ? row : { ...row, no: no += 1 }));
}

// CF dates: the total of an earlier period, which is added to the final total.
export const carriedDates = { cfFrom: optionalDay, cfTo: optionalDay };
export async function withCarried(rows, input, read) {
  const { cfFrom, cfTo } = input;
  if (!cfFrom && !cfTo) return footerOf(rows);
  if (!cfFrom) throw fieldError('cfFrom', 'Enter the CF From date, or empty the CF To date.');
  if (!cfTo) throw fieldError('cfTo', 'Enter the CF To date, or empty the CF From date.');
  if (cfFrom > cfTo) throw fieldError('cfTo', 'The CF To date must be the same as or after the CF From date.');
  if (cfTo >= input.from && cfFrom <= input.to) throw fieldError('cfTo', 'The CF dates overlap the main dates, so a booking would count twice. Choose an earlier period.');
  const before = await read({ ...input, from: cfFrom, to: cfTo });
  return [totalRow('Current total', rows), totalRow('CF total', before), totalRow('Final total', [...rows, ...before])];
}

// Seats of a group that were written off are a cost without a ticket, so they get rows of their own below the total.
const NARROW = ['customer', 'supplier', 'visitType', 'staff', 'invoiceNumber', 'airline', 'documentType', 'stockType', 'category', 'iataNumber', 'officer', 'invoiceType'];
const PAYABLE_TICKETS = 'payable Ticket'; // the column of tickets in the daily sales
async function unsoldRows(books, input, request) {
  const isLimited = ['customer', 'supplier'].some((kind) => ownParties(request, kind)._id);
  if (isLimited || NARROW.some((name) => input[name] && input[name] !== 'Sale')) return [];
  const periods = [['Seats not sold', input], ...(input.cfFrom ? [['Seats not sold, CF dates', { ...input, from: input.cfFrom, to: input.cfTo }]] : [])];
  const costs = await Promise.all(periods.map(([, period]) => unsoldSeats(books, period)));
  return periods.map(([name], index) => ({ _id: name, isUnsold: true, name, money: { payable: costs[index], [PAYABLE_TICKETS]: costs[index], otherPart: costs[index], costOther: costs[index], income: -costs[index] } })).filter((row) => row.money.payable);
}
export async function withUnsold(footer, books, input, request) {
  const unsold = await unsoldRows(books, input, request);
  return unsold.length ? [...footer, ...unsold, totalRow('Total with seats not sold', [...footer.slice(-1), ...unsold])] : footer;
}
// For a report that has no place for them.
export const unsoldNote = async (books, input, request) => ((await unsoldRows(books, input, request)).length ? 'The cost of group seats that nobody bought is not in this report. Daily sales shows it.' : '');

// ---------- One invoice ----------
report('sale-invoice-query', z.object({ ...paging, invoiceNumber: text('Invoice number', 50), branch: id('Branch') }), async (books, input, request) => {
  const invoice = await Invoice.findOne({ company: books.company, branch: input.branch, state: 'posted', number: input.invoiceNumber.toUpperCase() }).lean();
  const customer = invoice && await Party.findOne({ $and: [{ _id: invoice.customer }, ownParties(request, 'customer')] }).lean();
  if (!customer) throw fieldError('invoiceNumber', `There is no posted invoice ${input.invoiceNumber} in this branch. Check the number and the branch.`);
  return invoicePayments(books, await Party.populate(customer, { path: 'city', select: 'name' }), { ...input, invoiceNumber: invoice.number });
});

// ---------- Daily sales ----------
const sideKey = (side, service) => `${side} ${service}`;
// The money of one booking in the column of its service, on both sides.
export const byService = ({ service, money }) => ({
  [sideKey('receivable', service)]: money.receivable, [sideKey('payable', service)]: money.payable, receivable: money.receivable, payable: money.payable, otherPayable: money.otherPayable, income: money.income,
});
export const hasMoney = (money) => Object.values(money).some(Boolean);
// An invoice that moved to another customer in a later month has a row for each of them.
export const invoicesOf = (rows, textOf) => summed(rows, (row) => `${row.document} ${row.customerId}`, textOf);
const namesOf = (list, key) => [...new Set(list.map((row) => row[key]).filter(Boolean))].join(', ');
const peopleOf = (list) => [...new Set(list.flatMap((row) => row.names))];
export const invoiceText = ({ kind, type, document, number, documentDate, customer, invoiceType: isSale }) => ({ kind, type, document, number, date: documentDate, customer, invoiceType: isSale });

report('daily-sales', withDates({
  invoiceType: needsInvoiceType, invoiceNumber: optionalText('Invoice number', 50), customer: optionalId, visitType: optionalId, staff: optionalId, currency, showZero: tick(false), ...Object.fromEntries(SERVICES.map((service) => [`with${service}`, tick(false)])),
}), async (books, input, request) => {
  const services = SERVICES.filter((service) => input[`with${service}`]);
  const found = (await sold(books, input, request)).filter((row) => services.includes(row.service)).map((row) => ({ ...row, money: byService(row) }));
  const rows = invoicesOf(found, (row, list) => ({ ...invoiceText(row), staff: row.staff, pax: peopleOf(list).join(', ') })).filter(({ money }) => input.showZero || hasMoney(money));
  const footer = await (services.length === SERVICES.length ? withUnsold(footerOf(rows), books, input, request) : footerOf(rows));
  const own = footerOf(rows)[0]?.money ?? {};
  const money = { receivable: 0, payable: 0, otherPayable: 0, income: 0, ...footer.at(-1)?.money };
  const unsold = footer.find((row) => row.isUnsold);
  const line = (name, receivable = 0, payable = 0, more) => ({ _id: name, name, money: { receivable, payable, income: receivable - payable }, ...more });
  return {
    services, note: services.length === SERVICES.length ? '' : 'Only the services that are ticked are listed and counted.',
    sections: [
      { key: 'sales', title: '', table: 'sales', rows, footer },
      ...(rows.length || unsold ? [{
        key: 'summary', title: 'Summary', table: 'summary', rows: [
          ...services.map((service) => line(service, own[sideKey('receivable', service)], own[sideKey('payable', service)])), ...(unsold ? [line('Seats not sold', 0, unsold.money.payable)] : []), ...(money.otherPayable ? [line('Owed to others', 0, money.otherPayable)] : []),
        ], footer: [{ _id: 'total', bold: true, name: 'Total', money: { receivable: money.receivable, payable: money.payable + money.otherPayable, income: money.income } }],
      }] : []),
    ],
  };
});

report('daily-sales-ii', withDates({ invoiceType, customer: optionalId, supplier: optionalId, currency }), async (books, input, request) => {
  const rows = await sold(books, input, request);
  return { rows, footer: footerOf(rows), note: await unsoldNote(books, input, request) };
});

// Only what the customer pays. The amount is in the currency of the customer, and the last column in ours.
report('daily-sales-by-customer', withDates({ invoiceType: needsInvoiceType, customer: optionalId }), async (books, input, request) => {
  const digits = await digitsOfCurrencies();
  const found = await sold(books, input, request, { extra: (posting) => ({ rate: posting.customerRate ?? 1_000_000, currency: posting.customer.account.currency, foreign: posting.sign * posting.turn * posting.totals.customer.net }) });
  const rows = summed(found, (row) => `${row.document} ${row.customerId} ${row.rate}`, (row, list) => {
    const people = peopleOf(list);
    return { ...invoiceText(row), pnr: namesOf(list, 'pnr'), pax: people.length > 1 ? `${people[0]} x ${people.length}` : people[0] ?? '', rate: row.rate, currency: row.currency, precision: digits.get(row.currency) ?? 2, amount: total(list, (one) => one.foreign) };
  }).map(({ money, ...row }) => ({ ...row, money: { receivable: money.receivable } }));
  return { rows, footer: footerOf(rows) };
});

// ---------- Daily ticket sales ----------
const TICKET = { service: 'Ticket' };
const airlineOf = (row) => ({ name: row.airline, code: row.airlineCode });
const customerOf = (row) => ({ name: row.customer, code: row.customerCode });
const supplierOf = (row) => ({ name: row.supplier, code: row.supplierCode });
const summary = (key, title, rows, keyOf, textOf) => ({ key, title, table: 'summary', rows: summed(rows, keyOf, textOf).sort((a, b) => a.name.localeCompare(b.name)), footer: footerOf(rows) });
const byAirline = (rows) => summary('airlines', 'Summary by airline', rows, (row) => row.airline, airlineOf);
const byCustomer = (rows) => summary('customers', 'Summary by client', rows, (row) => row.customerId, customerOf);
const bySupplier = (rows) => summary('suppliers', 'Summary by supplier', rows, (row) => row.supplierId, supplierOf);
const ALL_SUMMARIES = [byAirline, byCustomer, bySupplier];
const withInvoiceTotals = (rows) => [...groupBy(rows, (row) => row.number)].flatMap(([number, list]) => [...list, totalRow(`Total: ${number}`, list)]);

async function ticketSales(books, input, request, summaries) {
  const rows = await sold(books, { ...input, ...TICKET }, request);
  if (!rows.length) return { sections: [{ key: 'tickets', title: '', table: 'tickets', rows, footer: await withUnsold([], books, input, request) }] };
  const footer = await withUnsold(footerOf(rows, 'Grand total'), books, input, request);
  return {
    taxes: await taxNames(books, rows), note: footer.some((row) => row.isUnsold) ? 'The summaries leave out the cost of group seats that nobody bought.' : '',
    sections: [{ key: 'tickets', title: 'Tickets', table: 'tickets', rows: withInvoiceTotals(rows), footer }, ...summaries.map((make) => make(rows))],
  };
}
report('daily-ticket-sales', withDates({ customer: optionalId, supplier: optionalId, currency }), (books, input, request) => ticketSales(books, { ...input, invoiceType: 'Sale' }, request, ALL_SUMMARIES));
report('daily-ticket-refunds', withDates({ customer: optionalId, supplier: optionalId, currency }), (books, input, request) => ticketSales(books, { ...input, invoiceType: 'Refund' }, request, ALL_SUMMARIES));
const ticketFilters = { invoiceType, customer: optionalId, supplier: optionalId, visitType: optionalId, documentType, category: optionalId, airline: optionalId, iataNumber: optionalId };
report('daily-ticket-sales-excel', withDates({ ...ticketFilters, invoiceNumber: optionalText('Invoice number', 50) }), (books, input, request) => ticketSales(books, input, request, [byAirline, byCustomer]));
report('daily-ticket-sales-excel-3', withDates(ticketFilters), async (books, input, request) => {
  const rows = await sold(books, { ...input, ...TICKET }, request);
  return { taxes: await taxNames(books, rows), rows, footer: footerOf(rows), note: await unsoldNote(books, input, request) };
});

// Every charge field on both sides, whether it was used or not. What takes away is a minus.
report('daily-ticket-sales-excel-2', withDates({ customer: optionalId, supplier: optionalId, visitType: optionalId, category: optionalId, airline: optionalId }), async (books, input, request) => {
  const signed = (posting, side) => Object.fromEntries(Object.entries(chargesOf(posting, side)).map(([name, amount]) => [`${side} ${name}`, amount]));
  const rows = await sold(books, { ...input, ...TICKET, invoiceType: 'Sale' }, request, { extra: (posting, row) => ({ money: { ...row.money, ...signed(posting, 'customer'), ...signed(posting, 'supplier') } }) });
  const fields = await ChargeField.find({ company: books.company, ...TICKET, refundOnly: false }).sort('_id').select('name customer supplier active').lean();
  const used = new Set(rows.flatMap((row) => Object.keys(row.money)));
  const names = (side) => {
    const known = fields.filter((field) => field[side] && (field.active || used.has(`${side} ${field.name}`))).map((field) => field.name);
    return [...known, ...[...used].filter((key) => key.startsWith(`${side} `)).map((key) => key.slice(side.length + 1)).filter((name) => !known.includes(name))]; // city taxes, and fields that were renamed since
  };
  return {
    charges: { customer: names('customer'), supplier: names('supplier') }, note: await unsoldNote(books, input, request),
    sections: [
      { key: 'tickets', title: 'Tickets', table: 'tickets', rows, footer: footerOf(rows) },
      ...(rows.length ? [byAirline(rows), byCustomer(rows), bySupplier(rows), summary('branches', 'Summary by branch', rows, (row) => row.branchCode, (row) => ({ name: row.branchCode, code: row.branchCode }))] : []),
    ],
  };
});

// ---------- Daily sales tax total ----------
const taxTotal = (fields) => [withDates({ ...carriedDates, invoiceType: needsInvoiceType, customer: optionalId, documentType, airline: optionalId, currency, ...fields }), async (books, input, request) => {
  const read = (one) => sold(books, one, request);
  const rows = await read(input);
  return { rows: inSoldGroups(rows, supplierName), footer: await withUnsold(await withCarried(rows, input, read), books, input, request) };
}];
report('daily-sales-tax', ...taxTotal({}));
report('daily-sales-tax-by-supplier', ...taxTotal({ officer: optionalId, supplier: optionalId, stockType: optionalId }));

// ---------- GST and SST ----------
// The charge fields that are marked for the report, with the base that their percentage used. A typed amount has no rate and no base.
const salesTax = (kind, fields) => [withDates({ invoiceType, rate: optionalText('Rate', 10), currency, showZero: tick(false), showSummary: tick(false), ...fields }), async (books, input, request) => {
  const marked = await ChargeField.find({ company: books.company, salesTax: kind }).select('name').lean();
  if (!marked.length) return { rows: [], footer: [], note: `No charge field is set up for ${kind} yet. Choose ${kind} as its sales tax report on the Charge fields page.` };
  if (input.rate && !(Number(input.rate) >= 0)) throw fieldError('rate', 'Enter a percentage like 16 or 7.5.');
  const isMarked = (charge) => marked.some((field) => field._id.equals(charge.field));
  const found = await sold(books, input, request, {
    extra(posting, row) {
      const show = shownIn(posting, input.currency);
      const onSide = (side) => posting.charges.filter((charge) => charge.side === side && charge.effect && isMarked(charge));
      const taxes = (onSide('customer').length ? onSide('customer') : onSide('supplier')).map((charge) => {
        const isPercent = charge.formula === 'PERCENTAGE' && !['amount', 'rate'].includes(charge.typedAs);
        const fare = posting.charges.find((one) => one.side === charge.side && one.role === 'main');
        return { name: charge.name, rate: isPercent ? charge.value ?? 0 : null, money: { base: isPercent ? show(fare?.companyAmount ?? 0) : 0, tax: show(charge.companyAmount), psf: row.money.psf, sp: row.money.sp, discount: row.money.discount } };
      });
      return { taxes, district: posting.customer.city?.name ?? posting.customer.state ?? '', buyerType: posting.customer.ntn || posting.customer.salesTaxNumber ? 'Registered' : 'Unregistered' };
    },
  });
  const listed = found.flatMap(({ taxes, ...row }) => taxes.map((tax) => ({ ...row, ...tax, posting: row._id, _id: `${row._id} ${tax.name}`, description: [tax.name, row.ticket].filter(Boolean).join(', ') })))
    .filter((row) => (input.showZero || row.money.tax) && (!input.rate || row.rate === Math.round(Number(input.rate) * 100)));
  // A ticket with two sales taxes has two rows, but its value and its other amounts count once.
  const [counted, valued] = [new Set(), new Set()];
  const rows = listed.map(({ count, money: { tax, base, ...others }, ...row }) => {
    const [isFirst, isValue] = [!counted.has(row.posting), Boolean(base) && !valued.has(row.posting)];
    counted.add(row.posting);
    if (isValue) valued.add(row.posting);
    return { ...row, count: isFirst ? count : undefined, money: { tax, base: isValue ? base : 0, ...(isFirst && others) } };
  });
  const shown = input.showSummary ? summed(rows, (row) => String(row.rate), (row) => ({ rate: row.rate, description: row.rate === null ? 'Typed amounts, without a rate' : `Rate ${row.rate / 100}%` })) : rows;
  return { rows: shown, footer: footerOf(rows), note: `${counted.size < rows.length ? 'A ticket with more than one sales tax shows its value and quantity once. ' : ''}The tax is the amount for the customer, or for the supplier when the charge has only that side. The HS code, the province of the supplier and the tax withheld are not recorded in this system, so they stay empty.` };
}];
report('sales-tax-gst', ...salesTax('GST', {}));
report('sales-tax-sst', ...salesTax('SST', { documentType, stockType: optionalId, iataNumber: optionalId }));

// ---------- One charge ----------
async function findCharge(books, chargeId) {
  const field = await ChargeField.findOne({ _id: chargeId, company: books.company }).lean();
  if (!field) throw fieldError('chargeField', 'Choose a charge field from the list.');
  return field;
}
const amountOf = (posting, side, currencyType, isWanted) => total(posting.charges.filter((charge) => charge.side === side && isWanted(charge)), (charge) => shownIn(posting, currencyType)(charge.companyAmount));
report('customer-tax-collection', withDates({ chargeField: id('Charge field'), customer: id('Customer'), cityTax: optionalId, currency }), async (books, input, request) => {
  const customer = await findParty(books, request, 'customer', input.customer);
  const field = await findCharge(books, input.chargeField);
  const cityTax = input.cityTax && await CityTax.findOne({ _id: input.cityTax, company: books.company }).lean();
  const found = await sold(books, input, request, {
    extra: (posting, row) => ({ money: { fare: row.money.fare, charge: amountOf(posting, 'customer', input.currency, (one) => field._id.equals(one.field)), cityTax: cityTax ? amountOf(posting, 'customer', input.currency, (one) => cityTax._id.equals(one.tax)) : 0 } }),
  });
  const rows = found.filter(({ money }) => money.charge || money.cityTax);
  return { subtitle: `${customer.name} (${customer.code})`, chargeName: field.name, cityTaxName: cityTax?.name ?? '', rows, footer: footerOf(rows) };
});
report('airline-tax-collection', withDates({ chargeField: id('Charge field'), invoiceType, supplier: optionalId, documentType, stockType: optionalId, category: optionalId, airline: optionalId, currency }), async (books, input, request) => {
  const field = await findCharge(books, input.chargeField);
  const isField = (one) => field._id.equals(one.field);
  const found = await sold(books, input, request, { extra: (posting, row) => ({ money: { fare: row.money.fare, customer: amountOf(posting, 'customer', input.currency, isField), supplier: amountOf(posting, 'supplier', input.currency, isField) } }) });
  const rows = found.filter(({ money }) => money.customer || money.supplier);
  return { subtitle: field.name, rows, footer: footerOf(rows) };
});

// ---------- Ledgers with the bookings ----------
async function ledgerOfBookings(books, input, request) {
  const { rows, change, ending, beginning, subtitle, datedDifferently } = await ledger(books, { ...input, includeOpening: true }, request);
  const bookings = await bookingsByEntry(rows.map((row) => row.entry));
  const blocks = new Map((await PnrBlock.find({ _id: { $in: rows.filter((row) => row.type === 'PNR block').map((row) => row.document) } }).select('pnr').lean()).map((block) => [String(block._id), block]));
  return {
    subtitle,
    rows: [{ ...beginningRow({ includeOpening: true }, beginning), description: 'Balance B/F' }, ...rows.map((row) => {
      const booking = bookings.get(row.entry);
      return { ...row, pnr: booking?.pnr ?? blocks.get(String(row.document))?.pnr ?? '', ticketNumber: booking?.ticket ?? row.ticketNumber, passenger: booking?.pax };
    })],
    footer: [
      ...(datedDifferently ? [{ _id: 'different', description: 'Dated differently: in the period by one date but not the other', balance: datedDifferently }] : []),
      { _id: 'total', bold: true, description: 'Total', ...change, balance: ending },
    ],
  };
}
report('ledger-by-passenger', withDates({ dateType, customer: id('Customer') }), async (books, input, request) => {
  const customer = await findParty(books, request, 'customer', input.customer);
  const { rows, ...rest } = await ledgerOfBookings(books, { ...input, dateType: input.dateType === 'Invoice date' ? 'Document date' : input.dateType, account: String(customer.account) }, request);
  return { ...rest, rows: rows.map(({ passenger, ...row }) => ({ ...row, description: passenger ? `${row.reverses ? 'Reversed. ' : ''}${passenger}` : row.description })) };
});
report('general-ledger-by-booking', withDates({ account: id('Account') }), ledgerOfBookings);

// ---------- Customer performance ----------
report('customer-performance', withDates({ customer: optionalId, customerType: optionalId, stockType: optionalId, currency, showZero: tick(false), onlyZero: tick(false), sortByEarning: tick(false) }), async (books, input, request) => {
  const found = (await sold(books, input, request)).map((row) => ({ ...row, money: byService(row) }));
  const sales = new Map(summed(found, (row) => row.customerId, () => ({})).map((row) => [row._id, row.money]));
  const wanted = (money) => (hasMoney(money) ? !input.onlyZero : input.showZero || input.onlyZero);
  const order = input.sortByEarning ? 'income' : 'receivable';
  const rows = (await findCustomers(books, request, input)).map(({ _id, kind, name }) => ({ _id, name, party: { kind, _id }, money: sales.get(String(_id)) ?? { receivable: 0, payable: 0, income: 0 } }))
    .filter(({ money }) => wanted(money)).sort((a, b) => b.money[order] - a.money[order] || a.name.localeCompare(b.name));
  return { rows, footer: footerOf(rows, 'Grand total'), note: input.stockType ? 'Only tickets of the chosen stock type are counted.' : '' };
});
// Net = commission - discount + service charge + KB + other income, and that is the income of the daily sales.
report('customer-performance-by-category', withDates({ customer: optionalId, customerType: optionalId, showZero: tick(false) }), async (books, input, request) => {
  const found = await sold(books, input, request);
  const sales = new Map(summed(found, (row) => row.customerId, () => ({})).map((row) => [row._id, row.money]));
  const rows = (await findCustomers(books, request, input)).filter(({ _id }) => input.showZero || sales.has(String(_id))).map(({ _id, kind, code, name }) => {
    const { fare = 0, commission = 0, discount = 0, psf = 0, kbReceived = 0, kbPaid = 0, income = 0 } = sales.get(String(_id)) ?? {};
    const kb = kbReceived - kbPaid;
    return { _id, code, name, party: { kind, _id }, money: { fare, commission, discount, psf, kb, other: income - commission + discount - psf - kb, income } };
  });
  return { rows, footer: footerOf(rows, 'Grand total') };
});

// ---------- Receivables and payables ----------
// Opening balances have no cost, so they never belong here.
report('receivables-payables', withDates({
  dateType, invoiceType, customer: optionalId, supplier: optionalId, customerType: optionalId, documentType, airline: optionalId, iataNumber: optionalId, currency, showSummary: tick(false),
}), async (books, input, request) => {
  const rows = await sold(books, input, request, { dates: input.dateType === 'Invoice date' ? 'documentDate' : 'date' });
  const shown = input.showSummary ? summed(rows, (row) => row.customerId, (row) => ({ customer: row.customer })).sort((a, b) => a.customer.localeCompare(b.customer)) : rows;
  return { rows: shown, footer: footerOf(rows), note: [
    input.showSummary && 'One row for each customer.', input.dateType === 'Invoice date' && 'Listed by invoice date, so it may differ from the ledger, which follows the adjustment dates.', await unsoldNote(books, input, request),
  ].filter(Boolean).join(' ') };
});
