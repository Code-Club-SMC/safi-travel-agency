import { formatAmount } from '@/lib/money';

export const SIDES = [
  { side: 'customer', title: 'Customer', party: '$CUSTOMER' },
  { side: 'supplier', title: 'Supplier', party: '$SUPPLIER' },
];
export const EMPTY_SIDE = { active: false, exclude: false, debit: null, credit: null, value: null };

// The column of the customer or the supplier, by the same rule as the server: adding to a sale debits the
// customer and credits the supplier. Taking away and refunding each turn it round.
export const partyColumn = (side, effect, refund) => (((side === 'customer') === (effect === 'adds')) !== refund ? 'debit' : 'credit');

// Percentages are kept in hundredths: 250 is 2.5%.
export const valueText = (formula, value, currency) => (value === null ? '' : formula ? `${value / 100}%` : currency ? `${currency.code} ${formatAmount(value, 0, currency.precision)}` : formatAmount(value));

// Which ticket types and sides of a charge have no accounts yet, by the same rule as the server.
export function missingSides(field, rows, ticketTypes) {
  const types = field.service === 'Ticket' ? ticketTypes.filter((type) => rows.some((row) => row.ticketType === type._id)) : [{ _id: null, name: '' }];
  return types.flatMap((type) => SIDES.filter(({ side }) => field[side] && !rows.some((row) => row.field === field._id && (row.ticketType ?? null) === type._id && row[side].active))
    .map(({ side }) => `${type.name} ${side}`.trim()));
}
