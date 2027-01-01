// The part of the nightly check that looks at sale invoices, refunds and group seats.
import { convert, moneyText } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Booking, BookingPosting } from '../models/Booking.js';
import { Invoice } from '../models/Invoice.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { Currency } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { PnrBlock } from '../models/PnrBlock.js';
import { Refund, rowsOf } from '../models/Refund.js';
import { linesOfBooking } from './bookings.js';
import { dateOf, nameOf } from './invoices.js';
import { postedParts } from './pnrBlocks.js';
import { moneyControls } from './posting.js';
import { amountsOfRates } from './rates.js';
import { leftOf, nameOfRow } from './refunds.js';
import { voidFigures } from './voids.js';

const same = (one, other) => String(one ?? '') === String(other ?? '');
const sum = (list, value) => list.reduce((total, one) => total + value(one), 0);
const textOf = (lines, isMirror = false) => lines.map((line) => [line.account, isMirror ? line.credit : line.debit, isMirror ? line.debit : line.credit, line.foreignAmount ?? '', line.rate ?? ''].map(String).join(' ')).sort().join('|');

// `live` are the entries of invoices and refunds that are in force.
export async function checkSales(books, live) {
  const { company, accounts: { seatBlocks } } = books;
  const failures = [];
  const accounts = new Map((await Account.find({ company, isControl: false }).select('type currency').lean()).map((account) => [String(account._id), account]));
  const precisions = new Map((await Currency.find().lean()).map((currency) => [currency.code, currency.precision]));
  const parties = new Map((await Party.find({ company }).select('account').lean()).map((party) => [String(party._id), party.account]));
  const accountsOf = (customer, one) => ({ customer: parties.get(String(customer)), supplier: one.block ? seatBlocks : parties.get(String(one.supplier)) });

  // Whether stored totals are what the stored charges add up to, and each charge is converted at the stored rate.
  const addsUp = ({ charges, totals, customerRate, supplierRate }, own) => ['customer', 'supplier'].every((side) => {
    const rate = side === 'customer' ? customerRate : supplierRate;
    const precision = precisions.get(accounts.get(String(own[side])).currency);
    const mine = charges.filter((charge) => charge.side === side);
    const isParty = mine.filter((charge) => charge.isParty);
    const signed = (charge, amount) => (charge.effect === 'adds' ? amount : -amount);
    return mine.every((charge) => charge.companyAmount === (rate ? convert(charge.amount, rate, precision) : charge.amount))
      && sum(isParty, (charge) => signed(charge, charge.amount)) === totals[side].net && sum(isParty, (charge) => signed(charge, charge.companyAmount)) === totals[side].companyNet;
  });

  // Whether each charge from the rates of a hotel or a visa is still what those rates come to.
  const ratesAgree = (booking) => {
    const worked = amountsOfRates(booking);
    return booking.charges.filter((charge) => charge.typedAs === 'rate').every((charge) => charge.amount === worked[charge.side]?.[charge.role]?.amount);
  };

  // Every posting of a booking kept a copy of its figures, and the entry says the same. So the sales reports agree with the ledger in every month.
  const entries = new Map((await JournalEntry.find({ company, kind: { $in: ['invoice', 'refund'] }, service: { $ne: '' } }).select('number documentNumber date documentDate lines reverses document').lean()).map((entry) => [String(entry._id), entry]));
  const copied = new Set();
  for await (const copy of BookingPosting.find({ company }).lean().cursor()) {
    const entry = entries.get(String(copy.entry));
    copied.add(String(copy.entry));
    const own = accountsOf(copy.customer, copy);
    const profit = entry && sum(entry.lines.filter((line) => ['Income', 'Expense'].includes(accounts.get(String(line.account))?.type)), (line) => line.credit - line.debit);
    const isRight = entry && entry.date === copy.date && entry.documentDate === copy.documentDate && Boolean(entry.reverses) === (copy.sign < 0) && same(entry.document, copy.refund ?? copy.invoice)
      && textOf(entry.lines, copy.sign < 0) === textOf(linesOfBooking(copy, own, Boolean(copy.refund))) && profit === copy.sign * copy.totals.margin && addsUp(copy, own);
    if (!isRight) failures.push(`The sales figures of ledger entry ${copy.entryNumber} do not match the entry.`);
  }

  const blocks = new Map((await PnrBlock.find({ company }).lean()).map((block) => [String(block._id), block]));
  for (const [key, entry] of entries) if (!copied.has(key) && !blocks.has(String(entry.document))) failures.push(`The sales figures of ledger entry ${entry.number} are missing.`);

  // A posted invoice has one entry in force for each booking, and other invoices have none.
  const byPart = new Map();
  for (const entry of live) if (!blocks.has(String(entry.document))) byPart.set(`${entry.document} ${entry.part}`, [...(byPart.get(`${entry.document} ${entry.part}`) ?? []), entry]);
  const take = (key) => { const found = byPart.get(key) ?? []; byPart.delete(key); return found; };
  const numbers = new Map();
  const sold = new Map();
  for await (const invoice of Invoice.find({ company }).lean().cursor()) {
    const bookings = await Booking.find({ invoice: invoice._id, removed: false }).lean();
    const isPosted = invoice.state === 'posted';
    const live = bookings.filter((one) => !one.voided);
    const voids = bookings.filter((one) => one.voided).map((one) => ({ ...one, ...voidFigures(one) }));
    for (const booking of voids) {
      const found = take(`${invoice._id} ${booking._id} void`);
      const own = accountsOf(invoice.customer, booking);
      const isRight = isPosted && !take(`${invoice._id} ${booking._id}`).length && found.length === (booking.charges.length ? 1 : 0) && addsUp(booking, own)
        && found.every((entry) => entry.date === booking.voided.date && entry.documentDate === invoice.date && textOf(entry.lines) === textOf(linesOfBooking(booking, own)));
      if (!isRight) failures.push(`The void of ${nameOf(booking)} on ${invoice.number} and its ledger entry do not match.`);
    }
    for (const booking of live) {
      const found = take(`${invoice._id} ${booking._id}`);
      const own = accountsOf(invoice.customer, booking);
      const isRight = found.length === (isPosted ? 1 : 0) && addsUp(booking, own) && ratesAgree(booking)
        && found.every((entry) => entry.date === dateOf(invoice, booking) && entry.documentDate === invoice.date && textOf(entry.lines) === textOf(linesOfBooking(booking, own)));
      if (!isRight) failures.push(`${nameOf(booking)} on ${invoice.number} and its ledger entry do not match.`);
      if (isPosted && booking.block) sold.set(String(booking._id), { invoice, booking });
      if (invoice.type === 'Quotation' || invoice.state === 'deleted') continue;
      for (const number of booking.numbers) {
        const at = `${invoice.branch} ${number}`;
        if (numbers.has(at)) failures.push(`Ticket ${booking.number} is on ${numbers.get(at)} and on ${invoice.number}.`);
        numbers.set(at, invoice.number);
      }
    }
    if (invoice.total !== sum([...live, ...voids], (one) => one.totals.customer.companyNet) || invoice.payable !== sum([...live, ...voids], (one) => one.totals.supplier.companyNet)) failures.push(`The total of ${invoice.number} is not the sum of its bookings.`);
  }

  // A posted refund has one entry in force for each of its rows, and all refunds of a booking give back no more than was sold.
  const used = new Map();
  for await (const refund of Refund.find({ company }).lean().cursor()) {
    const isPosted = refund.state === 'posted';
    for (const row of rowsOf(refund)) {
      const found = take(`${refund._id} ${row._id}`);
      const own = accountsOf(refund.customer, row);
      const isRight = found.length === (isPosted ? 1 : 0) && addsUp(row, own) && found.every((entry) => entry.date === dateOf(refund, row) && entry.documentDate === refund.date && textOf(entry.lines) === textOf(linesOfBooking(row, own, true)));
      if (!isRight) failures.push(`${nameOfRow(row)} on ${refund.number} and its ledger entry do not match.`);
      if (!isPosted || refund.opening) continue;
      const [sale, booking, first] = await Promise.all([Invoice.findById(refund.invoice).lean(), Booking.findById(row.booking).lean(), BookingPosting.findOne({ booking: row.booking, refund: null }).sort('date').lean()]);
      if (sale.state !== 'posted' || booking.removed || booking.voided || !same(booking.invoice, sale._id) || !same(sale.customer, refund.customer) || !same(sale.branch, refund.branch) || dateOf(refund, row) < first.date) failures.push(`${refund.number} does not fit the sale of ${nameOf(booking)} on ${sale.number}.`);
      if (!accountsFit(row, booking, parties.get(String(row.supplier)))) failures.push(`${nameOfRow(row)} on ${refund.number} does not use the accounts of its sale.`);
      const given = used.get(String(booking._id)) ?? { booking, amounts: { officer: 0 } };
      used.set(String(booking._id), given);
      for (const charge of row.charges.filter((one) => one.role !== 'keptBack')) { const key = `${charge.side} ${charge.field ?? charge.tax}`; given.amounts[key] = (given.amounts[key] ?? 0) + charge.amount; }
      given.amounts.officer += row.officer?.amount ?? 0;
      if (row.block && row.seatFree) sold.delete(String(booking._id)); // its seat can be sold again
    }
    if (refund.total !== sum(rowsOf(refund), (row) => row.totals.customer.companyNet) || refund.payable !== sum(rowsOf(refund), (row) => row.totals.supplier.companyNet)) failures.push(`The total of ${refund.number} is not the sum of its rows.`);
  }
  for (const { booking, amounts } of used.values()) if (leftOf(booking, amounts).some((one) => one.left < 0) || amounts.officer > (booking.officer?.amount ?? 0)) failures.push(`More was refunded of ${nameOf(booking)} than was sold.`);
  for (const [entry] of byPart.values()) failures.push(`Ledger entry ${entry.number} (${entry.documentNumber}) belongs to no invoice or refund.`);

  failures.push(...await checkBlocks(books, live, blocks, sold));
  return failures;
}

// A refund turns the accounts of the sale round. Only a vendor can have its own for refunds, and another supplier can give the money back.
const accountsFit = (row, booking, supplier) => row.charges.filter((charge) => charge.role !== 'keptBack' && !['vendor', 'template'].includes(charge.level)).every((charge) => {
  const sold = booking.charges.find((one) => one.side === charge.side && same(one.field ?? one.tax, charge.field ?? charge.tax));
  const fits = (own, other) => same(own, other) || (charge.side === 'supplier' && !same(row.supplier, booking.supplier) && same(own, supplier));
  return sold && fits(charge.debit, sold.credit) && fits(charge.credit, sold.debit);
});

// The seats of a block share its cost. Each sold one is on one posted ticket at that cost, and what is still free is the balance of the seat account.
async function checkBlocks(books, live, blocks, sold) {
  const failures = [];
  let worth = 0;
  for (const block of blocks.values()) {
    const wanted = await postedParts(null, books, block);
    const found = live.filter((entry) => same(entry.document, block._id));
    const used = block.seats.filter((seat) => seat.state === 'sold');
    const isRight = sum(block.seats, (seat) => seat.cost) === block.companyCost && block.seats.length === block.count
      && found.length === wanted.size && found.every((entry) => wanted.has(entry.part) && JSON.parse(wanted.get(entry.part))[2].map((line) => line.join(' ')).sort().join('|') === textOf(entry.lines))
      && used.every((seat) => { const { booking } = sold.get(String(seat.booking)) ?? {}; return booking && same(booking.block, block._id) && booking.seat === seat.number && booking.totals.supplier.companyNet === seat.cost; });
    if (!isRight) failures.push(`${block.number}, its seats and its ledger entries do not match.`);
    used.forEach((seat) => sold.delete(String(seat.booking)));
    if (block.state === 'deleted') continue;
    const cost = (isFree) => sum(block.seats.filter((seat) => (seat.state === 'free') === isFree), (seat) => seat.cost);
    worth += block.beforeGoLive ? -cost(false) : cost(true); // the cost of an older block is in the opening balance
  }
  for (const { invoice, booking } of sold.values()) failures.push(`${nameOf(booking)} on ${invoice.number} has no seat in its PNR block.`);
  const { seatBlocks } = books.accounts;
  const lines = (await JournalEntry.find({ company: books.company, kind: { $in: ['invoice', 'refund'] }, 'lines.account': seatBlocks }).select('lines').lean()).flatMap((entry) => entry.lines).filter((line) => line.account.equals(seatBlocks));
  const balance = sum(lines, (line) => line.debit - line.credit);
  if (balance !== worth) failures.push(`The free seats of the PNR blocks cost ${moneyText(worth)}, and their ledger account moved by ${moneyText(balance)}.`);
  return failures;
}

// Only receipts, opening balances and allocations between branches touch cash and bank.
export async function checkMoneyKinds(books) {
  const accounts = await Account.find({ company: books.company, isControl: false, path: { $in: await moneyControls(null, books) } }).distinct('_id');
  const wrong = await JournalEntry.find({ company: books.company, kind: { $nin: ['receipt', 'opening', 'allocation'] }, 'lines.account': { $in: accounts } }).select('number documentNumber').lean();
  return wrong.map((entry) => `Ledger entry ${entry.number} (${entry.documentNumber}) moves money without a receipt.`);
}
