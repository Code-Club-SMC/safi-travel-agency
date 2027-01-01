import { convert, formatAmount, parseAmount, parseRate, rateText } from '@/lib/money';

// Opening amounts are typed as text, one for each branch. `currency` is { precision, isForeign }.
export const openingName = (branch, part) => `opening.${branch}.${part}`;

export const openingTexts = (openings, { precision }) => Object.fromEntries(openings.flatMap((item) => [
  [openingName(item.branch, 'side'), item.side],
  [openingName(item.branch, 'amount'), item.foreignAmount ? formatAmount(item.foreignAmount, 0, precision) : formatAmount(item.amount)],
  [openingName(item.branch, 'rate'), rateText(item.rate)],
]));

export function readOpening(values, branch, { isForeign, precision }) {
  const text = (part) => (values[openingName(branch, part)] ?? '').trim();
  if (!text('amount')) return null;
  return { branch, side: text('side'), amount: parseAmount(text('amount'), isForeign ? precision : 2), rate: isForeign ? parseRate(text('rate')) : null };
}

export function checkOpenings(values, currency) {
  const problems = {};
  for (const branch of values.branches) {
    const opening = readOpening(values, branch, currency);
    if (!opening) continue;
    if (opening.amount === null) problems[openingName(branch, 'amount')] = 'Enter an amount, like 1,500.50.';
    if (!opening.side) problems[openingName(branch, 'side')] = 'Choose one of the two.';
    if (currency.isForeign && !opening.rate) problems[openingName(branch, 'rate')] = 'Enter a rate above zero.';
  }
  return problems;
}

// An amount as the server wants it: company currency, and the original amount with its rate when it is foreign.
export const withCompanyAmount = (amount, rate, { isForeign, precision }) => (isForeign ? { amount: convert(amount, rate, precision), foreignAmount: amount, rate } : { amount, foreignAmount: null, rate: null });

// Also used while somebody is still typing, so a foreign amount without its rate is left out.
export const openingRows = (values, currency) => values.branches.map((branch) => readOpening(values, branch, currency)).filter((item) => item?.amount && (item.rate || !currency.isForeign))
  .map(({ branch, side, amount, rate }) => ({ branch, side, ...withCompanyAmount(amount, rate, currency) }));
