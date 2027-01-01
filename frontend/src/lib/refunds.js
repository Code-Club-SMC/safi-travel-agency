// What the pages of refunds share: the two kinds, and how a row of the form goes to the server and comes back.
import { formatAmount, parseAmount, parseRate, rateText } from '@/lib/money';

export const REFUND_KINDS = {
  sale: { path: '/refund-invoices', api: '/refunds', right: 'refund-invoices', title: 'Refund invoices', add: 'Add refund invoice' },
  opening: { path: '/opening-refunds', api: '/opening-refunds', right: 'opening-refunds', title: 'Opening refund invoices', add: 'Add opening refund' },
};
export const kindOf = ({ opening }) => (opening ? REFUND_KINDS.opening : REFUND_KINDS.sale);
export const REFUND_PRINTS = { summary: 'Summary breakup', complete: 'Complete breakup' };
export const REFUND_TYPES = ['Issue', 'Pending'];

const SIDES = ['customer', 'supplier'];
export const travellersOf = (booking, passengers) => passengers.filter((pax) => pax._id === booking.pax || booking.paxes.includes(pax._id));

// A booking as a row of the refund form. An amount that was not typed stays empty, so the server works it out. `saved` is the row of a saved refund.
export function rowOf(booking, passengers, digits, saved) {
  const textOf = (amount, side) => formatAmount(amount, 0, digits[side]);
  return {
    _id: saved?._id ?? '', booking: booking._id, number: saved?.number ?? booking.number, people: saved?.people ?? travellersOf(booking, passengers).map((pax) => pax._id), remarks: saved?.remarks ?? '', seatFree: saved?.seatFree ?? true,
    supplier: saved?.supplier ?? booking.supplier._id, vendor: saved?.vendor ?? booking.vendor._id, customerRate: rateText(saved?.customerRate ?? booking.customerRate), supplierRate: rateText(saved?.supplierRate ?? booking.supplierRate),
    amounts: Object.fromEntries((saved?.amounts ?? []).map((one) => [one.key, Object.fromEntries(SIDES.filter((side) => one[`${side}Typed`]).map((side) => [side, textOf(one[side], side)]))])),
    cc: Object.fromEntries(SIDES.map((side) => [side, saved?.cc[side] ? textOf(saved.cc[side], side) : ''])), officerAmount: saved?.officerTyped ? formatAmount(saved.officerAmount) : '',
  };
}

// The row for the server. `problems` gets a message for each amount that cannot be read.
export function rowBody(row, digits, problems) {
  const read = (text, precision, name) => {
    if (!text) return null;
    const value = parseAmount(text, precision);
    if (value === null) problems[name] = `"${text}" is not an amount. Enter it like 1,500.50.`;
    return value;
  };
  const rate = (name) => {
    if (row[name] && !parseRate(row[name])) problems[name] = 'Enter a number above zero, with at most 6 decimals.';
    return parseRate(row[name]) || null;
  };
  const officerAmount = read(row.officerAmount, 2, 'officerAmount');
  return {
    ...row, customerRate: rate('customerRate'), supplierRate: rate('supplierRate'), officerAmount, officerTyped: officerAmount !== null,
    amounts: Object.entries(row.amounts).map(([key, typed]) => ({ key, ...Object.fromEntries(SIDES.flatMap((side) => { const value = read(typed[side], digits[side], `amounts.${key}.${side}`); return [[side, value], [`${side}Typed`, value !== null]]; })) })),
    cc: Object.fromEntries(SIDES.map((side) => [side, read(row.cc[side], digits[side], `cc.${side}`) ?? 0])),
  };
}
