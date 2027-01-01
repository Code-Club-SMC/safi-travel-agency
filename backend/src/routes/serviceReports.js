// The reports about hotels, visas and the other services: productivity, visa sales and hotel check-in.
import { z } from 'zod';
import { activeAllocations, openItems } from '../ledger/allocations.js';
import { nightsOf } from '../ledger/rates.js';
import { peopleIn, sourceOf } from '../ledger/sales.js';
import { isAllRefunded, usedOn } from '../ledger/refunds.js';
import { escapeRegex } from '../lib/list.js';
import { showIn, splitByWeight } from '../lib/money.js';
import { optionalDay, optionalId, optionalText } from '../lib/validate.js';
import { ownParties } from '../middleware/access.js';
import { Booking, travellersOf } from '../models/Booking.js';
import { Invoice } from '../models/Invoice.js';
import { Refund, rowsOf } from '../models/Refund.js';
import { SERVICES } from '../models/sharedLists.js';
import { currency, oneOf, report, withDates } from './financeReports.js';
import { paging } from './reports.js';
import { footerOf, sold, unsoldNote } from './salesReports.js';

// Gross are the sales and net is what is left after refunds. A refund is a row of its own, on its own date, and above zero in its columns.
report('master-productivity', withDates({ customer: optionalId, supplier: optionalId, product: oneOf('', ...SERVICES) }), async (books, input, request) => {
  const branches = new Map(request.assignedBranches.map((branch) => [String(branch._id), branch.name]));
  const found = await sold(books, { ...input, service: input.product || undefined }, request, {
    extra: (posting, row) => ({ branch: branches.get(String(posting.branch)) ?? '', company: request.branch.company.name, sectorType: sourceOf(posting).booking.sector ?? '', ticketNumber: row.service === 'Ticket' ? row.ticket : '' }),
  });
  const rows = found.map(({ money: { receivable, payable, otherPayable, income }, ...row }) => {
    const isRefund = row.invoiceType === 'Refund';
    const part = (name, isShown, turn = 1) => ({ [`${name} receivable`]: isShown ? turn * receivable : 0, [`${name} payable`]: isShown ? turn * payable : 0, [`${name} income`]: isShown ? turn * income : 0 });
    return { ...row, money: { ...part('gross', !isRefund), ...part('refund', isRefund, -1), ...part('net', true), otherPayable } };
  });
  const footer = footerOf(rows, 'Supplier total').map((row) => ({ ...row, paxCount: rows.reduce((sum, one) => sum + one.paxCount, 0) }));
  return { rows, footer, note: ['By adjustment date, like Daily sales. The income is before the commission of the sales officer. Invoices have no cost centre or working shift, so those columns stay empty.', await unsoldNote(books, input, request)].filter(Boolean).join(' ') };
});

const SUBMITTED = [(input) => !input.submittedFrom || !input.submittedTo || input.submittedFrom <= input.submittedTo, { path: ['submittedTo'], message: 'The Submission to date must be the same as or after the Submission from date.' }];
report('visa-daily-sales', withDates({ submittedFrom: optionalDay, submittedTo: optionalDay, visaType: optionalId, currency }).refine(...SUBMITTED), async (books, input, request) => {
  const rows = (await sold(books, { ...input, service: 'Visa' }, request, {
    extra(posting) {
      const { customer } = posting;
      const { booking, invoice } = sourceOf(posting);
      const [first] = peopleIn({ ...posting, booking, invoice });
      return { submitted: booking.applyDate, visaType: booking.visaType?.name ?? '', contact: first?.phone || customer.phone1 || '', email: first?.email ?? '' };
    },
  })).filter((row) => (!input.visaType || row.visaTypeId === input.visaType) && (!input.submittedFrom || row.submitted >= input.submittedFrom) && (!input.submittedTo || (row.submitted && row.submitted <= input.submittedTo)))
    .map(({ money: { receivable, payable, otherPayable, income, ccKept, ccCharged }, ...row }) => {
      const cc = ccCharged - ccKept; // a refund is below zero in this list, so what we keep adds to our income
      return { ...row, money: { fee: payable, commission: income - cc, cc, otherPayable, total: receivable } };
    });
  return { rows, footer: footerOf(rows), note: 'By adjustment date. The visa fee is the price of the supplier, and the commission is our income without the CC. CC is what we keep on a refund, less what the supplier keeps.' };
});

// One row for each hotel booking as it is now. What an invoice received is divided over all its bookings by what the customer pays for each.
report('hotel-check-in', z.object({
  ...paging, from: optionalDay, to: optionalDay, checkIn: optionalDay, checkOut: optionalDay, customer: optionalId, supplier: optionalId, passenger: optionalText('Passenger name'), hotel: optionalId, room: optionalId, currency,
}).refine((input) => !input.from || !input.to || input.from <= input.to, { path: ['to'], message: 'The To date must be the same as or after the From date.' }), async (books, input, request) => {
  const [ownCustomers, ownSuppliers] = ['customer', 'supplier'].map((kind) => ownParties(request, kind)._id);
  const invoices = new Map((await Invoice.find({
    company: books.company, branch: { $in: input.branches }, state: 'posted', $and: [input.customer ? { customer: input.customer } : {}, ownCustomers ? { customer: ownCustomers } : {}],
    ...((input.from || input.to) && { date: { ...(input.from && { $gte: input.from }), ...(input.to && { $lte: input.to }) } }),
  }).select('number date customer passengers branchRate groupRate').populate('customer', 'name account').lean()).map((invoice) => [String(invoice._id), invoice]));
  const wanted = Object.fromEntries(['checkIn', 'checkOut', 'supplier', 'room'].filter((key) => input[key]).map((key) => [key, input[key]]));
  const hotels = await Booking.find({ invoice: { $in: [...invoices.keys()] }, service: 'Hotel', removed: false, ...wanted, ...(input.hotel && { vendor: input.hotel }), ...(ownSuppliers && { $and: [{ supplier: ownSuppliers }] }) })
    .populate('vendor supplier room', 'name').sort('_id').lean();
  const used = [...new Set(hotels.map((one) => String(one.invoice)))];
  const bookings = await Booking.find({ invoice: { $in: used }, removed: false }).sort('position').select('invoice charges officer voided').lean();
  // What the customer still pays for each booking: the sale less its refunds, or the charge for a void.
  const [worth, given] = [new Map(), await usedOn(null, bookings)];
  const refunds = await Refund.find({ invoice: { $in: used }, state: 'posted' }).select('rows').lean();
  const amountOf = (charges) => charges.filter((one) => one.side === 'customer' && one.isParty).reduce((sum, one) => sum + (one.effect === 'adds' ? 1 : -1) * one.companyAmount, 0);
  for (const one of bookings) worth.set(String(one._id), amountOf((one.voided ?? one).charges) - refunds.flatMap(rowsOf).filter((row) => row.booking.equals(one._id)).reduce((sum, row) => sum + row.totals.customer.companyNet, 0));
  const items = await openItems({ accounts: used.map((key) => invoices.get(key).customer.account), settled: true });
  const byRefund = (await activeAllocations({ 'debit.document': { $in: used }, 'credit.document': { $in: refunds.map((one) => one._id) } }).lean());
  const received = new Map();
  for (const key of used) {
    const own = bookings.filter((one) => String(one.invoice) === key);
    const settled = items.filter((one) => String(one.document) === key).reduce((sum, one) => sum + one.originalCompany - one.openCompany, 0) - byRefund.filter((one) => String(one.debit.document) === key).reduce((sum, one) => sum + one.debit.amount, 0);
    splitByWeight(settled, own.map((one) => worth.get(String(one._id)))).forEach((amount, index) => received.set(String(own[index]._id), amount));
  }
  const name = new RegExp(escapeRegex(input.passenger), 'i');
  const rows = hotels.filter((one) => !isAllRefunded(one, given.get(String(one._id)))).map((booking) => {
    const invoice = invoices.get(String(booking.invoice));
    const rate = { Branch: invoice.branchRate, GOC: invoice.groupRate }[input.currency];
    const show = (amount) => (rate ? showIn(amount, rate) : amount);
    const { adult, child, infant } = booking.counts;
    return {
      _id: String(booking._id), kind: 'invoice', document: invoice._id, number: invoice.number, documentDate: invoice.date, customer: invoice.customer.name, names: travellersOf(booking, invoice.passengers).map((one) => one.name), voucherNumber: booking.voucherNumber,
      adult, child, infant, people: adult + child + infant, hotel: booking.vendor.name, checkIn: booking.checkIn, checkOut: booking.checkOut, nights: nightsOf(booking), room: booking.room?.name ?? '', rooms: booking.rooms, extraBeds: booking.extraBeds ?? 0, supplier: booking.supplier.name,
      money: { receivable: show(worth.get(String(booking._id))), received: show(received.get(String(booking._id))) },
    };
  }).filter((row) => !input.passenger || row.names.some((one) => name.test(one))).map(({ names, ...row }) => ({ ...row, pax: names.join(', ') }))
    .sort((a, b) => a.documentDate.localeCompare(b.documentDate) || a.number.localeCompare(b.number));
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  return {
    rows, footer: footerOf(rows).map((row) => ({ ...row, ...Object.fromEntries(['adult', 'child', 'infant', 'people'].map((key) => [key, sum(key)])) })),
    note: 'As it stands today. Received is everything that settles the invoice: receipts, credits, discounts and tax held back, but not refunds, which lower the receivable. A booking that was refunded as a whole is not listed. It is divided over all bookings of the invoice by what the customer pays for each. Money on account is not in it.',
  };
});
