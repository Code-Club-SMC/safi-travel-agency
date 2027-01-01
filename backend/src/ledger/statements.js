// The account statement of a customer or supplier, and what was paid on one supplier invoice.
import { dateText } from '../lib/dates.js';
import { fieldError } from '../lib/errors.js';
import { share } from '../lib/money.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { SERVICES } from '../models/sharedLists.js';
import { activeAllocations, openItems } from './allocations.js';
import { net } from './balances.js';
import { bookingRow, credits, debits, groupBy, isBroughtForward, linesOf, partOf, section, summaryRow, total, voucherRow } from './partyReports.js';
import { withVoucherDetails } from './reports.js';
import { bookingsByEntry } from './sales.js';

export const SERVICE_TITLES = { Ticket: 'tickets', Hotel: 'hotels', Transport: 'transport', Visa: 'visas', Insurance: 'insurance', General: 'other services' };
export const VOUCHER_TICKS = { showReceipts: 'receipt', showPayments: 'payment', showJournals: 'journal' };
const VENDOR_FILTERS = ['airline', 'hotel', 'visaAgency', 'transport', 'insurance', 'generalVendor'];
export const BOOKING_FILTERS = ['passenger', 'documentType', 'visaType', 'stockType', ...VENDOR_FILTERS];
function isWanted(booking, input) {
  if (!booking) return false;
  const passenger = input.passenger?.toLowerCase();
  return (!input.visaType || booking.visaTypeId === input.visaType) && (!passenger || booking.pax.toLowerCase().includes(passenger)) && (!input.documentType || booking.documentType === input.documentType) && (!input.stockType || booking.ticketType === input.stockType)
    && VENDOR_FILTERS.every((name) => !input[name] || booking.vendor === input[name]);
}
// What a statement shows of a booking, with each charge of this side in a column of its own.
const detailsOf = (booking) => (booking ? { passenger: booking.pax, flightClass: booking.flightClass, pnr: booking.pnr, description: [booking.isVoidCharge && 'Void charge', booking.ticket, booking.sector, booking.service !== 'Ticket' && booking.airline].filter(Boolean).join(', '), remarks: booking.remarks, charges: booking.charges } : {});
const chargeNames = (rows) => [...new Set(rows.flatMap((row) => Object.keys(row.charges ?? {})))].sort((a, b) => (a === 'Other') - (b === 'Other'));
// The charges of a row always add up to its amount. "Other" takes a rounding difference of another currency, and seats that were bought as a group have no charges.
function withRest(row) {
  const rest = row.amount - total(Object.values(row.charges ?? {}), (amount) => amount);
  const name = row.type === 'PNR block' ? 'Group seats' : 'Other';
  return rest ? { ...row, charges: { ...row.charges, [name]: (row.charges?.[name] ?? 0) + rest } } : row;
}
function bookingSection(key, title, list) {
  const rows = list.some((row) => row.charges) ? list.map(withRest) : list;
  const made = section(key, title, 'bookings', rows);
  made.charges = chargeNames(rows);
  made.footer[0].charges = Object.fromEntries(made.charges.map((name) => [name, total(rows, (row) => row.charges?.[name] ?? 0)]));
  return made;
}
// A party in another currency has a ledger line for each charge, and the row of the booking holds them all.
const oneForEach = (rows, keyOf) => [...groupBy(rows, keyOf).values()].map((list) => ({ ...list[0], amount: total(list, (row) => row.amount), foreign: total(list, (row) => row.foreign) }));
// KB is not named on a paper that a customer may see.
const sideOf = (party) => (party.kind === 'supplier' ? { side: 'supplier' } : { side: 'customer', hidden: 'KB' });

// The filters choose which tables and rows are listed. The summary is always the whole account.
export async function partyStatement(books, party, input) {
  const { branches, from, to, dateType, sort, currency, includeOpening } = input;
  const isSupplier = party.kind === 'supplier';
  const sign = isSupplier ? -1 : 1; // sales are positive in both: what a customer owes us, and what we owe a supplier
  const byDocument = dateType === 'Invoice date';
  const posted = await linesOf(books, [party.account], { branches, to, currency });
  const listed = (byDocument ? await linesOf(books, [party.account], { branches, from, to, currency, dates: 'documentDate' }) : posted.filter((line) => line.date >= from)).filter((line) => line.kind !== 'opening');
  const before = posted.filter((line) => isBroughtForward(line, from));
  const shown = sort === 'Descending' ? [...listed].reverse() : listed;
  const find = (part) => shown.filter((line) => partOf(line) === part);

  const who = isSupplier ? 'supplier' : 'customer';
  const opening = includeOpening ? total(before, net) : 0;
  const moneyIn = summaryRow(`${isSupplier ? 'Add' : 'Less'}: ${who} receipts`, find('receipt'), -1);
  const moneyOut = summaryRow(`${isSupplier ? 'Less' : 'Add'}: ${who} payments`, find('payment'));
  const summary = [
    ...(includeOpening ? [{ ...summaryRow('Opening balance B/F', before), owed: true }] : []),
    summaryRow('Add: sale invoices', find('sale'), sign),
    summaryRow('Less: refund invoices', find('refund'), -sign),
    summaryRow(`${isSupplier ? 'Less' : 'Add'}: journal voucher debits`, debits(find('journal'))),
    summaryRow(`${isSupplier ? 'Add' : 'Less'}: journal voucher credits`, credits(find('journal')), -1),
    ...(isSupplier ? [moneyOut, moneyIn] : [moneyIn, moneyOut]),
  ];
  // The closing balance always follows the adjustment dates, so by invoice date the rows may not add up to it.
  const closing = total(includeOpening ? posted : posted.filter((line) => !isBroughtForward(line, from)), net);
  const different = closing - total(listed, net) - opening;
  if (different) summary.push({ _id: 'different', label: 'Dated differently: in the period by one date but not the other', amount: different, owed: true });

  const narrowed = BOOKING_FILTERS.some((name) => input[name]);
  const sold = await bookingsByEntry(shown.filter((line) => ['invoice', 'refund'].includes(line.kind)).map((line) => line._id), { currency, ...sideOf(party) });
  const bookingOf = (line) => sold.get(String(line._id));
  const bookings = (part, title, partSign) => SERVICES.filter((service) => input[`${part}${service}`])
    .map((service) => bookingSection(`${part}-${service}`, `${title}: ${SERVICE_TITLES[service]}`, oneForEach(find(part).filter((line) => (line.service || 'General') === service && (!narrowed || isWanted(bookingOf(line), input)))
      .map((line) => { const { description, ...details } = detailsOf(bookingOf(line)); return { ...bookingRow(line, partSign), entry: String(line._id), ...details, ...(description && { description: line.reverses ? `Reversed. ${description}` : description }) }; }), (row) => (row.charges ? row.entry : row._id))));
  const vouchers = (tick, title) => (input[tick] ? [section(VOUCHER_TICKS[tick], title, 'vouchers', find(VOUCHER_TICKS[tick]).map((line) => ({ ...voucherRow(line), remarks: line.reverses ? line.description : line.remarks || line.description })))] : []);
  const hidden = narrowed || SERVICES.some((service) => !input[`sale${service}`] || !input[`refund${service}`]) || Object.keys(VOUCHER_TICKS).some((tick) => !input[tick]);
  const title = isSupplier ? 'Supplier' : 'Customer';
  const footer = books.statementFooter;
  return {
    subtitle: `${party.name} (${party.code})`,
    note: [
      !includeOpening && 'Movement only, without the opening balance.',
      byDocument && `Listed by invoice date. The net balance follows the adjustment dates up to ${dateText(to)}, like the ledger.`,
      hidden && 'Some tables or rows are left out by the filters. The summary covers everything on the account.',
    ].filter(Boolean).join(' '),
    sections: [
      ...bookings('sale', 'Sale invoices', sign), ...bookings('refund', 'Refund invoices', -sign),
      ...vouchers('showJournals', 'Journal vouchers'),
      ...(isSupplier
        ? [...vouchers('showPayments', `${title} payment vouchers`), ...vouchers('showReceipts', `${title} receipt vouchers`)]
        : [...vouchers('showReceipts', `${title} receipt vouchers`), ...vouchers('showPayments', `${title} payment vouchers`)]),
    ].filter((one) => one.rows.length).concat({ key: 'summary', title: 'Summary', table: 'summary', rows: summary, footer: [{ _id: 'net', label: 'Net balance', bold: true, owed: true, amount: closing }] }),
    ...(!isSupplier && footer?.active && { ending: [[footer.bank && `Bank: ${footer.bank}`, footer.title && `Account title: ${footer.title}`, footer.number && `Account no.: ${footer.number}`].filter(Boolean).join('   ')] }),
  };
}

// ---------- One invoice, and what was paid on it ----------
// Invoice - refunds - payments - adjustments + money back = what is still owed on the invoice, less what is still to come from its refunds.
// For a supplier that is what we owe, and for a customer what is owed to us.
export async function invoicePayments(books, party, { invoiceNumber, branch, branches }) {
  const isSupplier = party.kind === 'supplier';
  const [own, other] = isSupplier ? ['credit', 'debit'] : ['debit', 'credit'];
  const items = await withVoucherDetails(await openItems({ accounts: [party.account], settled: true }));
  const wanted = invoiceNumber.toLowerCase();
  const invoices = items.filter((item) => item.side === own && ['invoice', 'opening'].includes(item.kind) && item.branch.equals(branch) && [item.number, item.invoiceNumber].some((number) => number?.toLowerCase() === wanted));
  if (!invoices.length || !branches.some((one) => one.equals(branch))) throw fieldError('invoiceNumber', `${party.name} has no invoice ${invoiceNumber} in this branch. Check the number, the ${party.kind} and the branch.`);

  const all = await activeAllocations({ account: party.account }).lean();
  const isPart = (part, item) => part.document.equals(item.document) && part.branch.equals(item.branch);
  const itemOf = (part) => items.find((item) => isPart(part, item));
  // Everything that settles one of `list`: what it is, and how much of it is money, a refund or something else.
  const settledBy = (list, side) => all.filter((one) => list.some((item) => isPart(one[side], item))).map((one) => {
    const amount = one[side].amount;
    return { item: itemOf(one[side === 'credit' ? 'debit' : 'credit']), amount, discount: one.adjustment ? share(amount, one.adjustment, one.amount) : 0, one };
  });
  const onInvoice = settledBy(invoices, own);
  const refunds = [...new Set(onInvoice.filter(({ item }) => item?.kind === 'refund').map(({ item }) => item))];
  const onRefunds = settledBy(refunds, other);

  const link = (item) => ({ date: item?.documentDate, number: item?.number, document: item?.document, kind: item?.kind, type: item?.typeName, party: { kind: party.kind, _id: party._id } });
  const row = ({ item, amount, discount, one }, column) => ({
    _id: `${one._id}-${column}`, ...link(item), adjustmentDate: one.date, chequeNumber: item?.chequeNumber, remarks: item?.remarks || item?.description, debit: 0, credit: 0, [column]: amount - discount,
  });
  const invoiceRow = (item) => ({ _id: item.key, ...link(item), adjustmentDate: item.date, description: [item.invoiceNumber, item.description].filter(Boolean).join(', '), amount: item.originalCompany });
  // The bookings of a sale invoice, one by one. An opening invoice has none.
  const live = (await JournalEntry.find({ document: { $in: invoices.map((item) => item.document) }, kind: 'invoice' }).select('date documentDate reverses service').sort('number').lean());
  const reversed = new Set(live.map((entry) => String(entry.reverses)));
  const sold = [...await bookingsByEntry(live.filter((entry) => !entry.reverses && !reversed.has(String(entry._id))).map((entry) => entry._id), sideOf(party))].map(([, booking]) => booking).filter((booking) => (isSupplier ? booking.supplierId === String(party._id) && !booking.isFromBlock : booking.customerId === String(party._id))); // a seat of a group was owed when the group was bought
  const byService = SERVICES.map((service) => [service, sold.filter((booking) => booking.service === service)]).filter(([, list]) => list.length);
  const sales = byService.map(([service, list]) => bookingSection(`sale-${service}`, `Sale invoices: ${SERVICE_TITLES[service]}`, list.map((booking) => ({
    _id: booking._id, ...link(invoices[0]), date: booking.documentDate, adjustmentDate: booking.date, ...detailsOf(booking), amount: isSupplier ? booking.money.payable : booking.money.receivable,
  }))));

  const isMoney = ({ item }) => item?.kind === 'receipt';
  const payments = onInvoice.filter(isMoney);
  const receipts = onRefunds.filter(isMoney);
  const figures = {
    payable: total(invoices, (item) => item.originalCompany), refunds: total(refunds, (item) => item.originalCompany),
    receipts: total(receipts, ({ amount, discount }) => amount - discount),
    receiptAdjustments: total(onRefunds, ({ item, amount, discount }) => (isMoney({ item }) ? discount : invoices.includes(item) ? 0 : amount)),
    payments: total(payments, ({ amount, discount }) => amount - discount),
    adjustments: total(onInvoice, ({ item, amount, discount }) => (isMoney({ item }) ? discount : item?.kind === 'refund' ? 0 : amount)),
  };
  const line = (label, amount, more) => ({ _id: label, label, amount, ...more });
  const netBalance = figures.payable - figures.refunds + figures.receipts + figures.receiptAdjustments - figures.payments - figures.adjustments;
  const [paid, back] = isSupplier ? ['payments', 'receipts'] : ['receipts', 'payments'];
  return {
    subtitle: `${party.name} (${party.code}), invoice ${invoices[0].number}`,
    note: [[party.address1, party.address2, party.city?.name].filter(Boolean).join(', '), party.phone1 && `Phone: ${party.phone1}`, party.salesTaxNumber && `Tax number: ${party.salesTaxNumber}`].filter(Boolean).join('.  '),
    sections: [
      ...(sales.length ? sales : [section('sale', 'Sale invoices', 'bookings', invoices.map(invoiceRow))]),
      section('refund', 'Refund invoices', 'bookings', refunds.map(invoiceRow)),
      section('receipt', isSupplier ? 'Supplier receipts' : 'Customer receipts', 'vouchers', (isSupplier ? receipts : payments).map((one) => row(one, 'credit'))),
      section('payment', isSupplier ? 'Supplier payments' : 'Customer payments', 'vouchers', (isSupplier ? payments : receipts).map((one) => row(one, 'debit'))),
      {
        key: 'summary', title: 'Summary', table: 'summary',
        rows: [
          line(isSupplier ? 'Payable' : 'Add: sale invoices', figures.payable), line('Less: refunds', figures.refunds), line(`Add: ${back}`, figures.receipts), line('Add: receipt adjustments, and refunds used elsewhere', figures.receiptAdjustments),
          line(`Less: ${paid}`, figures.payments), line('Less: adjustments, such as journal vouchers and discounts', figures.adjustments),
        ],
        footer: [line('Net balance', isSupplier ? -netBalance : netBalance, { bold: true, owed: true })],
      },
    ],
  };
}
