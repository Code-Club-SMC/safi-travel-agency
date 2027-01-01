// Money travels as whole paisa and rates as millionths. These turn them into text and back.
export const RATE_OF_ONE = 1_000_000;

// "1,234.5" to 123450. Null when it is not an amount. A foreign currency can have another precision.
export function parseAmount(text, precision = 2) {
  const [, whole, rest = ''] = /^(\d{1,11})(?:\.(\d*))?$/.exec(String(text).replace(/[,\s]/g, '').replace(/^\./, '0.')) ?? [];
  if (!whole || rest.length > precision) return null;
  return Number(whole + rest.padEnd(precision, '0'));
}
export const parseRate = (text) => parseAmount(text, 6);
export const rateText = (rate) => (rate ? String(rate / RATE_OF_ONE) : '');

// 123450 to "1,234.50". Whole amounts show `decimals` zeros, and paisa are never hidden.
export function formatAmount(amount, decimals = 0, precision = 2) {
  const digits = String(Math.abs(amount)).padStart(precision + 1, '0');
  const whole = Number(digits.slice(0, digits.length - precision)).toLocaleString('en-US');
  const rest = digits.slice(digits.length - precision);
  const shown = Number(rest) ? rest : rest.slice(0, decimals);
  return `${amount < 0 ? '-' : ''}${whole}${shown && `.${shown}`}`;
}

// The same sum as on the server, which works it out again when saving.
export function convert(amount, rate, precision = 2) {
  const [top, bottom] = [BigInt(amount) * BigInt(rate) * 100n, BigInt(RATE_OF_ONE) * 10n ** BigInt(precision)];
  return Number((2n * top + bottom) / (2n * bottom));
}

// The total of one side, 'debit' or 'credit', of the rows of a voucher.
export const totalOf = (lines, side) => lines.reduce((total, line) => total + line[side], 0);

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const upTo99 = (number) => (number < 20 ? ONES[number] : [TENS[Math.floor(number / 10)], ONES[number % 10]].filter(Boolean).join('-'));
const upTo999 = (number) => [number >= 100 && `${ONES[Math.floor(number / 100)]} Hundred`, upTo99(number % 100)].filter(Boolean).join(' ');

// 4500050 to "Forty-Five Thousand and 50/100".
export function amountInWords(paisa) {
  let whole = Math.floor(paisa / 100);
  const parts = [];
  for (const scale of ['', ' Thousand', ' Million', ' Billion']) {
    if (whole % 1000) parts.unshift(upTo999(whole % 1000) + scale);
    whole = Math.floor(whole / 1000);
  }
  return `${parts.join(' ') || 'Zero'}${paisa % 100 ? ` and ${String(paisa % 100).padStart(2, '0')}/100` : ''}`;
}
