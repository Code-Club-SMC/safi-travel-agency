import { formatAmount } from '@/lib/money';
import { standing } from '@/lib/parties';

// What one cell of a report says, on the screen and in PDF files. A column has a label and one of:
//   text(row)     words, dates or numbers
//   amount(row)   paisa, shown on the right. `balance` adds Dr or Cr. A zero shows as an empty cell, except with `zero` or on a total row.
//                 `precision` is for amounts in another currency. On a row with `owed`, the amount is in words.
export function cellText(column, row, money) {
  if (!column.amount) return column.text(row) ?? '';
  const paisa = column.amount(row);
  if (paisa === undefined || paisa === null || (!paisa && !row.showZero && !column.zero && !column.balance)) return '';
  const show = column.precision === undefined ? money : (amount) => formatAmount(amount, 0, column.precision);
  if (row.owed) return standing(paisa, show);
  if (!column.balance || !paisa) return show(paisa);
  return `${show(Math.abs(paisa))} ${paisa > 0 ? 'Dr' : 'Cr'}`;
}

// The row above the labels, when columns belong together: [{ label, span }].
export function columnGroups(columns) {
  if (!columns.some((column) => column.group)) return null;
  const groups = [];
  for (const { group = '' } of columns) {
    if (groups.length && groups.at(-1).label === group) groups.at(-1).span += 1;
    else groups.push({ label: group, span: 1 });
  }
  return groups;
}

// A table without rows can still have totals, such as those of the CF dates.
export const hasTotals = (columns, footer = []) => footer.some((row) => columns.some((column) => column.amount?.(row)));
