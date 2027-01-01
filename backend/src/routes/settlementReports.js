// The reports for settling with suppliers and airlines. They all show the supplier's side of a ticket: what it cost us, and what
// we get back for a refund. The sales less the refunds are what we owe, as in the ledger. Tickets from a PNR block are left out,
// because the supplier was owed for them when the block was bought.
import { z } from 'zod';
import { openItems } from '../ledger/allocations.js';
import { ledgerLines, net as netOf } from '../ledger/balances.js';
import { groupBy, total } from '../ledger/partyReports.js';
import { chargesOf, soldBookings, summed, totalRow } from '../ledger/sales.js';
import { dateText } from '../lib/dates.js';
import { AppError, fieldError } from '../lib/errors.js';
import { moneyText, parseAmount, showIn, splitByWeight } from '../lib/money.js';
import { id, optionalDay, optionalId } from '../lib/validate.js';
import { ownParties } from '../middleware/access.js';
import { Booking } from '../models/Booking.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { Party } from '../models/Party.js';
import { PnrBlock } from '../models/PnrBlock.js';
import { Vendor } from '../models/Vendor.js';
import { TAX_LETTER } from './bookingSettings.js';
import { currency, report, tick, withDates } from './financeReports.js';
import { findParty } from './partyReports.js';
import { inOrder, period } from './reports.js';
import { branchCodes, carriedDates, documentType, footerOf, inSoldGroups, invoiceType, needsInvoiceType, sold, supplierName, withCarried } from './salesReports.js';

const dateType = z.enum(['Invoice date', 'Adjustment date'], 'Date type is required.').default('Adjustment date');
const datesOf = (input) => (input.dateType === 'Invoice date' ? 'documentDate' : 'date');
const BY_INVOICE = 'Listed by invoice date, so it may differ from the ledger, which follows the adjustment dates.';
const NO_BLOCKS = 'Tickets from a PNR block are not in it, because the block itself is owed to the supplier.';
const TICKET = { service: 'Ticket' };

// ---------- The rows ----------
const plain = (name) => name.replace(/\s/g, '').toUpperCase();
// The supplier's side of one booking. `columns` is { heading: [names of taxes] } for the taxes with a column of their own.
//   net = fare + sp + (columns) + otherTaxes - commission - kb + wht - cc + voids + other
function costOf(posting, row, input, columns) {
  const { money } = row;
  const charges = chargesOf(posting, 'supplier', input.currency);
  const names = Object.entries(charges).map(([name, amount]) => [plain(name), amount]);
  const own = Object.fromEntries(Object.entries(columns).map(([heading, wanted]) => [heading, total(names.filter(([name]) => wanted.includes(name)), ([, amount]) => amount)]));
  const commission = posting.charges.find((charge) => charge.side === 'supplier' && charge.role === 'commission');
  // Only a ticket has parts. The extra beds of a hotel belong to its price.
  const other = money.costOther + money.psfp - money.voidCost;
  const isTicket = row.service === 'Ticket';
  return {
    ...row, percent: commission?.formula === 'PERCENTAGE' && commission.typedAs !== 'amount' ? commission.value : null,
    money: {
      fare: money.costFare + (isTicket ? 0 : other), sold: money.fare, sp: money.costSp, taxes: money.costTaxes, yq: money.costYq, commission: money.commission, kb: money.kbReceived, wht: money.wht, cc: money.ccCharged, voids: money.voidCost, net: money.payable,
      ...own, otherTaxes: money.costTaxes - total(Object.values(own), (amount) => amount), other: isTicket ? other : 0,
    },
  };
}
// Sales and refunds apart, both above zero.
async function settled(books, input, request, columns = {}) {
  const read = async (kind) => (input.invoiceType && input.invoiceType !== kind ? [] : (await sold(books, { ...input, invoiceType: kind }, request, { dates: input.dates ?? datesOf(input), extra: (posting, row) => ({ cost: costOf(posting, row, input, columns) }) }))
    .filter((row) => !row.isFromBlock).map((row) => row.cost));
  return { sales: await read('Sale'), refunds: await read('Refund') };
}
const minus = (row) => ({ ...row, count: 0, money: Object.fromEntries(Object.entries(row.money).map(([key, amount]) => [key, -amount || 0])) });
const sumOf = (rows, key) => total(rows, (row) => row.money[key] ?? 0);
const filters = { supplier: optionalId, documentType, stockType: optionalId, airline: optionalId };
const line = (name, amount, more) => ({ _id: name, name, money: { amount }, ...more });
const notes = (input, ...more) => [input.dateType === 'Invoice date' && BY_INVOICE, NO_BLOCKS, ...more].filter(Boolean).join(' ');
const agentOf = ({ branch: { company, address, iataNumber } }) => [company.name, address || company.address, iataNumber && `IATA number ${iataNumber}`].filter(Boolean).join(', ');

// ---------- Net sales ----------
report('net-sales', withDates({ dateType, invoiceType, customer: optionalId, ...filters, currency }), async (books, input, request) => {
  const { sales, refunds } = await settled(books, { ...input, ...TICKET }, request, { yq: ['YQ'] });
  const shown = (rows) => rows.map((row) => { const { fare, yq, otherTaxes, kb, commission, net } = row.money; return { ...row, money: { fare, yq, otherTaxes, kb, commission, other: net - fare - yq - otherTaxes + kb + commission, net } }; });
  const [mine, back] = [shown(sales), shown(refunds)];
  const summary = (name, rows) => ({ ...totalRow(name, rows), bold: false });
  return {
    subtitle: agentOf(request), note: notes(input),
    sections: [
      { key: 'sales', title: 'Sales', table: 'tickets', rows: mine, footer: footerOf(mine) }, { key: 'refunds', title: 'Refunds', table: 'tickets', rows: back, footer: footerOf(back) },
      { key: 'summary', title: 'Summary', table: 'summary', rows: [summary('Sales', mine), summary('Refunds', back)], footer: [totalRow('Net remittance', [...mine, ...back.map(minus)])] },
    ].filter((section) => section.rows.length && (section.key !== 'summary' || mine.length || back.length)),
  };
});

// ---------- Fortnightly ----------
const PARTS = ['fare', 'taxes', 'commission', 'kb'];
const beforeCc = ({ fare, taxes, commission, kb }) => fare + taxes - commission - kb;
function fortnightRow({ sales, refunds }) {
  const list = [...sales, ...refunds];
  const of = (rows, name) => { const parts = Object.fromEntries(PARTS.map((key) => [key, sumOf(rows, key)])); return { ...Object.fromEntries(PARTS.map((key) => [`${name} ${key}`, parts[key]])), [`${name} net`]: beforeCc(parts) }; };
  const more = { wht: sumOf(sales, 'wht') - sumOf(refunds, 'wht'), cc: sumOf(list, 'cc') + sumOf(list, 'voids'), other: total(sales, ({ money }) => money.other + money.sp) - total(refunds, ({ money }) => money.other + money.sp) };
  return { sold: total(sales, (row) => row.count), refunded: total(refunds, (row) => row.count), money: { ...of(sales, 'sales'), ...of(refunds, 'refund'), ...more, net: sumOf(sales, 'net') - sumOf(refunds, 'net') } };
}
const addUp = (name, rows, more) => ({
  _id: `total ${name}`, bold: true, name, sold: total(rows, (row) => row.sold ?? 0), refunded: total(rows, (row) => row.refunded ?? 0),
  money: { ...Object.fromEntries([...new Set(rows.flatMap((row) => Object.keys(row.money)))].map((key) => [key, sumOf(rows, key)])), ...more },
});

// What settled the listed documents of each supplier. An open item belongs to a document, so when only some of its bookings are listed they get their share.
async function settledOf(books, input, suppliers, listed) {
  const accounts = new Map(suppliers.map((supplier) => [String(supplier.account), String(supplier._id)]));
  const items = await openItems({ accounts: suppliers.map((supplier) => supplier.account), settled: true });
  const sums = new Map();
  for (const item of items) {
    const supplier = accounts.get(String(item.account));
    const worth = listed.get(`${supplier} ${item.document}`);
    if (!worth || !input.branches.some((branch) => branch.equals(item.branch))) continue;
    const used = item.originalCompany - item.openCompany;
    const share = worth === item.originalCompany ? used : splitByWeight(used, [Math.min(worth, item.originalCompany), Math.max(item.originalCompany - worth, 0)])[0];
    sums.set(supplier, (sums.get(supplier) ?? 0) + (item.side === 'credit' ? share : -share));
  }
  return sums;
}
// The blocks of seats that were bought in the period, as one row for each supplier.
async function blocksBought(books, input, suppliers) {
  if (input.documentType || input.stockType || input.iataNumber) return [];
  const lines = await ledgerLines({ company: books.company, branches: input.branches, accounts: suppliers.map((supplier) => supplier.account), kinds: ['invoice'], from: input.from, to: input.to, dates: datesOf(input) });
  const blocks = new Set((await PnrBlock.find({ company: books.company, ...(input.airline && { vendor: input.airline }) }).distinct('_id')).map(String));
  return lines.filter((one) => blocks.has(String(one.document))).map((one) => ({ supplier: suppliers.find((supplier) => supplier.account.equals(one.account)), document: String(one.document), amount: -netOf(one) }));
}

async function fortnightly(books, input, request) {
  const own = ownParties(request, 'supplier');
  const suppliers = await Party.find({ $and: [{ company: books.company, kind: 'supplier', ...(input.supplier && { _id: input.supplier }) }, own] }).sort('name').select('name code account').lean();
  const { sales, refunds } = await settled(books, { ...input, currency: 'Company' }, request);
  const bought = await blocksBought(books, input, suppliers);
  const listed = new Map();
  const add = (supplier, document, amount) => listed.set(`${supplier} ${document}`, (listed.get(`${supplier} ${document}`) ?? 0) + amount);
  for (const row of [...sales, ...refunds]) add(row.supplierId, row.document, row.money.net);
  for (const one of bought) add(String(one.supplier._id), one.document, one.amount);
  const used = input.showAllocation ? await settledOf(books, input, suppliers, listed) : new Map();

  const rows = [];
  const totals = [];
  for (const supplier of suppliers) {
    const key = String(supplier._id);
    const mine = (list) => list.filter((row) => row.supplierId === key);
    const keyOf = (row) => `${row.airline} ${row.service}`;
    const [sold_, back] = [groupBy(mine(sales), keyOf), groupBy(mine(refunds), keyOf)];
    const made = [...new Set([...sold_.keys(), ...back.keys()])].sort().map((name) => {
      const parts = { sales: sold_.get(name) ?? [], refunds: back.get(name) ?? [] };
      const [first] = [...parts.sales, ...parts.refunds];
      return { _id: `${key} ${name}`, name: first.airline, code: first.airlineCode, service: first.service, ...fortnightRow(parts) };
    });
    const seats = total(bought.filter((one) => one.supplier === supplier), (one) => one.amount);
    if (seats) made.push({ _id: `${key} seats`, name: 'Group seats', service: 'Ticket', sold: 0, refunded: 0, money: { other: seats, net: seats } });
    if (!made.length && !input.showZero) continue;
    const allocated = used.get(key) ?? 0;
    const sum = addUp(`Total: ${supplier.name}`, made, {});
    if (input.showAllocation) Object.assign(sum.money, { allocated, payable: (sum.money.net ?? 0) - allocated });
    rows.push({ _id: `heading ${key}`, heading: `${supplier.name} (${supplier.code})` }, ...made, sum);
    totals.push(sum);
  }
  return { rows, footer: totals.length ? [addUp('Grand total', totals)] : [], note: [
    'Net = fare + taxes - commission - KB. The CC column also holds what suppliers charged for voids.', input.showAllocation && 'What was paid belongs to a whole invoice, so Allocated and Payable are on the total of a supplier.', input.dateType === 'Invoice date' && BY_INVOICE,
  ].filter(Boolean).join(' ') };
}
report('airline-fortnightly', withDates({ dateType, ...filters, iataNumber: optionalId, showZero: tick(false), showAllocation: tick(false) }), (books, input, request) => fortnightly(books, { ...input, ...TICKET }, request));
report('overall-fortnightly', withDates({ supplier: optionalId }), (books, input, request) => fortnightly(books, { ...input, showAllocation: true }, request));

// ---------- Withholding tax ----------
const lastDay = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
const fortnightOf = (date) => { const month = date.slice(0, 7); return date.slice(8) <= '15' ? [`${month}-01`, `${month}-15`] : [`${month}-16`, lastDay(month)]; };
report('client-fortnight-wht', withDates({ invoiceType, customer: id('Customer'), documentType, stockType: optionalId, currency, highest: tick(false) }), async (books, input, request) => {
  const customer = await findParty(books, request, 'customer', input.customer);
  const found = await sold(books, { ...input, ...TICKET }, request, { extra: (posting, row) => ({ cost: costOf(posting, row, input, {}) }) });
  const part = (rows, name, turn) => Object.fromEntries([['fare', 'fare'], ['commission', 'commission'], ['wht', 'wht']].map(([key, field]) => [`${name} ${key}`, turn * sumOf(rows, field) || 0]));
  const rows = [...groupBy(found.map((row) => row.cost), (row) => fortnightOf(row.date)[0])].map(([start, list]) => {
    const [first, last] = fortnightOf(start);
    const [sales, refunds] = ['Sale', 'Refund'].map((kind) => list.filter((row) => row.invoiceType === kind));
    // A list with only refunds has them above zero already.
    const turn = input.invoiceType === 'Refund' ? 1 : -1;
    return { _id: start, start: first < input.from ? input.from : first, end: last > input.to ? input.to : last, money: { ...part(sales, 'sale', 1), ...part(refunds, 'refund', turn), ...part(list, 'net', input.invoiceType === 'Refund' ? -1 : 1) } };
  }).sort((a, b) => (input.highest ? b.money['net wht'] - a.money['net wht'] : 0) || a.start.localeCompare(b.start));
  return { subtitle: `${customer.name} (${customer.code})`, rows, footer: footerOf(rows), note: 'By adjustment date. The fare, the commission and the tax are those of the supplier.' };
});

report('wht-letter', withDates({ airline: id('Airline'), currency }), async (books, input, request) => {
  const airline = await Vendor.findOne({ _id: input.airline, company: books.company, service: 'Ticket' }).lean();
  if (!airline) throw fieldError('airline', 'Choose an airline from the list.');
  const amount = total(await sold(books, { ...input, ...TICKET }, request), (row) => row.money.wht);
  if (amount <= 0) throw new AppError(422, `No tax was held back by ${airline.name} in this period. Choose other dates or another airline.`);
  const { company, currency: branchCurrency } = request.branch;
  const code = { Company: company.currency, Branch: branchCurrency, GOC: '' }[input.currency];
  const filled = { from: dateText(input.from), to: dateText(input.to), airline: airline.name, amount: `${code} ${moneyText(amount)}`.trim() };
  const text = (books.footers?.taxLetter || TAX_LETTER).replace(/\{(\w+)\}/g, (place, name) => filled[name] ?? place);
  return { rows: [{ _id: 'letter', amount }], letter: { to: ['The Finance Manager', airline.name], subject: `Withholding tax on commission from ${filled.from} to ${filled.to}`, text, company: company.name } };
});

// ---------- The papers of the airlines ----------
const SINGLE = (...names) => Object.fromEntries(names.map((name) => [name, [name]]));
const PIA = { ...SINGLE('APT', 'FTT', 'CVT', 'CED', 'PB', 'YI', 'YD', 'XZ', 'RN', 'SOTO', 'DADS'), 'PK/YQ': ['PK', 'YQ'] };
report('psa-pia', withDates({ ...carriedDates, dateType, ...filters, currency }), async (books, input, request) => {
  const { sales, refunds } = await settled(books, { ...input, ...TICKET }, request, PIA);
  const summary = (key, title, rows) => (rows.length ? [{ key, title, table: 'tickets', rows: [totalRow(title, rows)], footer: [] }] : []);
  const isDomestic = (wanted) => (row) => row.isDomestic === wanted;
  const all = [...sales, ...refunds.map(minus)];
  const read = async (one) => { const found = await settled(books, { ...one, ...TICKET }, request, PIA); return [...found.sales, ...found.refunds.map(minus)]; };
  return {
    note: notes(input, 'The columns RN, SOTO and DADS take charges with these names.'),
    sections: [
      { key: 'sales', title: 'Sales', table: 'tickets', rows: sales, footer: footerOf(sales, 'Total sales') }, { key: 'refunds', title: 'Refunds', table: 'tickets', rows: refunds, footer: footerOf(refunds, 'Total refunds') },
    ].filter((section) => section.rows.length).concat(
      summary('international', 'International, sales less refunds', all.filter(isDomestic(false))), summary('domestic', 'Domestic, sales less refunds', all.filter(isDomestic(true))),
      all.length || input.cfFrom ? [{ key: 'due', title: 'Due to airline', table: 'due', rows: (await withCarried(all, input, read)).map((row) => (row.name === 'Total' ? { ...row, name: 'Due to airline' } : row)), footer: [] }] : [],
    ),
  };
});

const one = (columns, keys, check = needsInvoiceType) => [withDates({ ...keys, invoiceType: check, currency }), async (books, input, request) => {
  const { sales, refunds } = await settled(books, { ...input, ...TICKET }, request, columns);
  const rows = [...sales, ...refunds];
  return { rows, footer: footerOf(rows), note: notes(input) };
}];
report('psa-etihad', ...one(SINGLE('RG', 'YQ', 'YD', 'XZ'), { supplier: optionalId, airline: optionalId }));
report('psa-gulf', ...one({ ...SINGLE('APT', 'PQ', 'YQ', 'YR'), 'CVT/CED': ['CVT', 'CED'] }, { dateType, ...filters }));
report('psa-qatar', ...one({ ...SINGLE('YR', 'YQ', 'YD', 'XZ'), 'FTT/APT': ['FTT', 'APT'], 'XU/OT': ['XU', 'OT'], 'CVT/CED': ['CVT', 'CED'] }, { dateType, ...filters }));

// What customers paid straight to the supplier: a journal voucher that only takes from customers and gives to this supplier. It has no ticket.
async function creditCardSales(books, input) {
  if (!input.supplier || input.airline || input.documentType || input.stockType) return { amount: 0, numbers: [] };
  const supplier = await Party.findById(input.supplier).lean();
  const customers = new Set((await Party.find({ company: books.company, kind: 'customer' }).distinct('account')).map(String));
  const entries = await JournalEntry.find({ company: books.company, branch: { $in: input.branches }, kind: 'journal', date: { $gte: input.from, $lte: input.to }, 'lines.account': supplier.account }).lean();
  const direct = entries.filter((entry) => entry.lines.every((one) => one.account.equals(supplier.account) || customers.has(String(one.account))));
  const rate = { Branch: 'branchRate', GOC: 'groupRate' }[input.currency];
  const amount = total(direct, (entry) => { const worth = total(entry.lines.filter((one) => one.account.equals(supplier.account)), netOf); return rate ? Math.sign(worth) * showIn(Math.abs(worth), entry[rate]) : worth; });
  return { amount, numbers: [...new Set(direct.map((entry) => entry.documentNumber))] };
}
const cardLine = (cards) => line(`Less: credit card sale${cards.numbers.length ? ` (${cards.numbers.join(', ')})` : ''}`, cards.amount);
const cardNote = (input) => (input.supplier && !input.airline && !input.documentType && !input.stockType ? 'A credit card sale is a journal voucher in which a customer paid this supplier directly.' : 'Credit card sales have no ticket, so they are only counted when a supplier is the only filter.');

report('psa-etihad-summary', withDates({ ...filters, currency }), async (books, input, request) => {
  const { sales, refunds } = await settled(books, { ...input, ...TICKET }, request);
  const cards = await creditCardSales(books, input);
  const both = (name, value) => ({ _id: name, name, money: { sale: total(sales, value), refund: total(refunds, value) } });
  const [cc, netSale, netRefund] = [sumOf(refunds, 'cc'), sumOf(sales, 'net'), sumOf(refunds, 'net') + sumOf(refunds, 'cc')];
  const payable = netSale - netRefund + cc;
  return {
    subtitle: agentOf(request), note: notes(input, cardNote(input)),
    sections: [
      { key: 'form', title: '', table: 'form', rows: [both('Total fare', ({ money }) => money.fare), both('Less: incentive', ({ money }) => money.kb), both('Less: commission', ({ money }) => money.commission), both('Add: taxes', ({ money }) => money.taxes), both('Add: withholding tax', ({ money }) => money.wht), both('Other, with void charges', ({ money }) => money.sp + money.other + money.voids)], footer: [{ ...both('Net', ({ money }) => money.net + money.cc), bold: true }] },
      { key: 'summary', title: 'Summary', table: 'amounts', rows: [line('Net sale', netSale), line('Less: net refund', netRefund), line('Add: CC charges', cc), line('Total payable', payable, { bold: true }), cardLine(cards)], footer: [line('Net remittance', payable - cards.amount, { bold: true })] },
    ],
  };
});

report('psa-gulf-summary', withDates({ invoiceType, supplier: optionalId, airline: optionalId, iataNumber: optionalId, currency }), async (books, input, request) => {
  const { sales, refunds } = await settled(books, { ...input, ...TICKET }, request);
  const [fare, taxes, commission, kb, net] = ['fare', 'taxes', 'commission', 'kb', 'net'].map((key) => sumOf(sales, key));
  const netSales = fare + taxes - commission - kb;
  const back = sumOf(refunds, 'net');
  return { subtitle: agentOf(request), rows: [line('Fare', fare), line('Taxes', taxes), line('Less: commission', commission), line('Less: KB', kb), line('Net sales', netSales, { bold: true }), line('OD', net - netSales), line('Less: refunds', back)], footer: [line('Net payable', net - back, { bold: true })], note: notes(input, 'OD holds the withholding tax, the void charges and everything else that the supplier charged.') };
});

const QATAR = { ...SINGLE('APT', 'FTT', 'CVT', 'YQ') };
report('psa-qatar-summary', withDates({ dateType, ...filters, currency }), async (books, input, request) => {
  const { sales, refunds } = await settled(books, { ...input, ...TICKET }, request, QATAR);
  const block = (key, title, rows) => {
    const [fare, taxes, commission, net] = [sumOf(rows, 'fare'), sumOf(rows, 'taxes'), sumOf(rows, 'commission'), sumOf(rows, 'net') + sumOf(rows, 'cc')];
    return { key, title, table: 'amounts', net, rows: [
      line('Fare', fare), line('Commission', commission), ...Object.keys(QATAR).map((name) => line(name, sumOf(rows, name))), line('Others', sumOf(rows, 'otherTaxes')),
      line('Fare value', fare, { bold: true }), line('Tax value', taxes, { bold: true }), line('Less: commission', commission, { bold: true }), line('Other, with KB, withholding tax and void charges', net - fare - taxes + commission, { bold: true }),
    ], footer: [line('Net', net, { bold: true })] };
  };
  const [first, second] = [block('sales', 'Sale summary', sales), block('refunds', 'Refund summary', refunds)];
  const cc = sumOf(refunds, 'cc');
  return { subtitle: agentOf(request), note: notes(input), sections: [first, second, { key: 'credit', title: 'Credit summary', table: 'amounts', rows: [line('Net sale', first.net), line('Less: net refund', second.net), line('Add: CC charges', cc)], footer: [line('Net total', first.net - second.net + cc, { bold: true })] }] };
});

// ---------- BSP ----------
// The file of BSP is ours to define, because there is no sample yet: headings in the first row, amounts in our currency.
const cell = z.string().trim().max(100, 'A cell of the file is too long.').default('');
const COMPARED = ['fare', 'taxes', 'commission', 'net'];
const digits = (text) => text.replace(/\D/g, '');
const fits = (a, b) => a.length < 13 || b.length < 13 || a.slice(0, 3) === b.slice(0, 3);
function readBsp(rows) {
  const problems = [];
  const seen = new Map();
  const read = rows.map((row, index) => {
    const where = `Row ${index + 2}`;
    const number = digits(row.ticket);
    const amounts = Object.fromEntries(COMPARED.map((key) => {
      const text = row[key].replace(/^\((.*)\)$/, '-$1');
      const amount = text ? parseAmount(text.replace(/^-\s*/, ''), 2) : null;
      if (text && amount === null) problems.push(`${where}: ${key} must be a number like 1,500.50.`);
      return [key, amount === null ? null : (text.startsWith('-') ? -1 : 1) * amount];
    }));
    if (![10, 13].includes(number.length)) problems.push(`${where}: the ticket number must have 10 or 13 digits.`);
    const word = row.type.toLowerCase();
    const type = word ? { sale: 'Sale', refund: 'Refund', void: 'Void' }[word] : amounts.net < 0 ? 'Refund' : 'Sale';
    if (!type) problems.push(`${where}: the type must be Sale, Refund or Void.`);
    if (amounts.net === null && type !== 'Void') problems.push(`${where}: Net is required.`);
    if (type === 'Refund') for (const key of COMPARED) if (amounts[key] !== null) amounts[key] = Math.abs(amounts[key]);
    const key = `${number} ${type}`;
    if (seen.has(key)) problems.push(`${where}: this ticket is in row ${seen.get(key)} too, with the same type.`);
    seen.set(key, index + 2);
    return { number, type, issueDate: row.issueDate, ...amounts };
  });
  if (problems.length) throw new AppError(422, problems.slice(0, 5).join(' '), { file: `The file has ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}. ${problems.slice(0, 5).join(' ')}` });
  return read;
}
const [MATCHED, DIFFERENT, OURS, THEIRS] = ['Matched', 'Different', 'Only in ours', 'Only in BSP'];
report('bsp-reconciliation', z.object({
  ...period, rows: z.array(z.object({ ticket: cell, type: cell, issueDate: cell, ...Object.fromEntries(COMPARED.map((key) => [key, cell])) }), 'File is required.').min(1, 'File is required.').max(5000, 'The file can have at most 5,000 rows.'),
}).refine(...inOrder), async (books, { rows: given, ...input }, request) => {
  const file = readBsp(given);
  const own = { ...input, ...TICKET, currency: 'Company' };
  const allowed = { customer: ownParties(request, 'customer')._id, supplier: ownParties(request, 'supplier')._id };
  const all = await soldBookings(books, { ...own, codes: branchCodes(request), allowed }, { dates: 'issueDate' });
  const blocks = all.filter((row) => row.isFromBlock && row.count).length;
  const { sales, refunds } = await settled(books, { ...own, dates: 'issueDate' }, request);
  const ours = new Map();
  const add = (numbers, type, money, more) => {
    const key = `${numbers[0].slice(-10)} ${type}`;
    const old = ours.get(key);
    ours.set(key, { numbers, type, ...more, ...Object.fromEntries(COMPARED.map((name) => [name, (old?.[name] ?? 0) + money[name]])) });
  };
  const numbersOf = (row) => { const numbers = row.ticket.split(', ').map(digits).filter(Boolean); return numbers.length ? numbers : [row._id]; };
  const about = (row) => ({ ticket: row.ticket, document: row.document, kind: row.kind, number: row.number, issueDate: row.issueDate, pax: row.pax });
  for (const row of sales.filter((one) => !one.isVoidCharge)) add(numbersOf(row), 'Sale', row.money, about(row));
  for (const row of refunds) add(numbersOf(row), 'Refund', row.money, about(row));
  // A voided ticket is not in the sales. The supplier can have charged for the void.
  const voids = await Booking.find({ company: books.company, branch: { $in: input.branches }, service: 'Ticket', block: null, voided: { $ne: null }, ...Object.fromEntries(Object.entries({ supplier: allowed.supplier }).filter(([, list]) => list)) }).populate('invoice', 'number date passengers customer').lean();
  for (const { _id, invoice, issueDate, number, numbers, pax, voided } of voids.filter((one) => !allowed.customer || allowed.customer.$in.some((id) => String(id) === String(one.invoice.customer))).filter((one) => { const day = one.issueDate || one.invoice.date; return day >= input.from && day <= input.to; })) {
    add(numbers.length ? numbers : [String(_id)], 'Void', { fare: 0, taxes: 0, commission: 0, net: voided.totals.supplier.companyNet }, { ticket: number, document: invoice._id, kind: 'invoice', number: invoice.number, issueDate: issueDate || invoice.date, pax: invoice.passengers.find((one) => one._id.equals(pax))?.name ?? '' });
  }

  const left = new Set(ours.values());
  const find = (row, type) => [...left].find((one) => one.type === type && one.numbers.some((number) => number.slice(-10) === row.number.slice(-10) && fits(number, row.number)));
  const rows = file.map((row, index) => {
    const mine = find(row, row.type) ?? (row.type === 'Sale' ? find(row, 'Void') : null);
    if (!mine) return { _id: `file ${index}`, ticket: row.number, type: row.type, issueDate: '', status: THEIRS, ours: 0, theirs: row.net ?? 0 };
    left.delete(mine);
    const isVoid = mine.type === 'Void' && row.type === 'Void';
    const theirs = isVoid && !row.net ? mine.net : row.net; // a void is often in the file without an amount
    const others = isVoid ? [] : COMPARED.filter((key) => key !== 'net' && row[key] !== null && row[key] !== mine[key]);
    return { ...mine, _id: `file ${index}`, status: theirs === mine.net && !others.length ? MATCHED : DIFFERENT, ours: mine.net, theirs, remarks: others.length ? `Also different: ${others.join(', ')}` : mine.type !== row.type ? 'We voided this ticket' : '' };
  });
  for (const mine of left) rows.push({ ...mine, _id: `ours ${mine.numbers[0]} ${mine.type}`, status: mine.type === 'Void' ? MATCHED : OURS, ours: mine.net, theirs: mine.type === 'Void' ? mine.net : 0, remarks: mine.type === 'Void' ? 'Voided, and not in the file' : '' });
  // A refund takes away from what we owe, on both sides.
  const shown = rows.map(({ numbers: _numbers, fare: _fare, taxes: _taxes, commission: _commission, net: _net, ours: mine, theirs, ...row }) => { const turn = row.type === 'Refund' ? -1 : 1; return { ...row, money: { ours: turn * mine || 0, theirs: turn * theirs || 0, difference: turn * (mine - theirs) || 0 } }; });
  const parts = [MATCHED, DIFFERENT, OURS, THEIRS].map((status) => { const list = shown.filter((row) => row.status === status); return { ...totalRow(status, list), bold: false, count: list.length }; });
  return { rows: shown, footer: [...parts, { ...totalRow('Total', shown), count: shown.length }], note: [
    'By the issue date of each ticket, and the date of each refund, as they are now. Refunds are minus amounts.', blocks ? `${blocks} ${blocks === 1 ? 'ticket' : 'tickets'} from PNR blocks ${blocks === 1 ? 'is' : 'are'} left out, because BSP does not bill them.` : '',
  ].filter(Boolean).join(' ') };
}, 'post');
