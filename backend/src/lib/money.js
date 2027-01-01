// Money is whole paisa in a whole number: Rs 1,000 is 100000. Never store or calculate with decimals.
// A foreign amount is in that currency's smallest unit, set by its precision: 2 for cents, 0 for yen, 3 for Kuwaiti fils.
// A rate is millionths: company currency for 1 unit of the other currency.
export const MAX_AMOUNT = 10 ** 13; // Rs 100 billion, far below where whole numbers lose accuracy
export const RATE_OF_ONE = 1_000_000;
export const MAX_RATE = 10 ** 12;

// The one rounding rule: to the nearest whole, half up.
const divideHalfUp = (top, bottom) => Number((2n * top + bottom) / (2n * bottom));

// A foreign amount in company currency.
export const convert = (amount, rate, precision = 2) => divideHalfUp(BigInt(amount) * BigInt(rate) * 100n, BigInt(RATE_OF_ONE) * 10n ** BigInt(precision));
// The company amount of part of an open foreign item. The part that closes the item takes all that is left, so no paisa stays behind.
export const share = (openAmount, part, openForeign) => (part === openForeign ? openAmount : divideHalfUp(BigInt(openAmount) * BigInt(part), BigInt(openForeign)));
// The rate at which a foreign amount is worth a company amount, for money at an average rate. It is rounded, so it only describes the two.
export const rateBetween = (amount, foreignAmount, precision = 2) => divideHalfUp(BigInt(amount) * BigInt(RATE_OF_ONE) * 10n ** BigInt(precision), BigInt(foreignAmount) * 100n);
// An amount in equal parts. The paisa that do not divide go to whole rupees first, and the first parts take one more: 125,000 in 3 is 41,667, 41,667 and 41,666.
export function split(amount, parts) {
  const unit = amount % 100 ? 1 : 100;
  const [each, rest] = [Math.floor(amount / unit / parts), (amount / unit) % parts];
  return Array.from({ length: parts }, (_, index) => (each + (index < rest ? 1 : 0)) * unit);
}
// An amount in parts by weight. Whole rupees when nothing has paisa. What rounding leaves over goes to the parts with the largest fractions.
export function splitByWeight(amount, weights) {
  const whole = weights.reduce((sum, weight) => sum + weight, 0);
  if (!whole) return weights.map(() => 0);
  const unit = [amount, ...weights].some((one) => one % 100) ? 1 : 100;
  const units = BigInt(amount / unit);
  const parts = weights.map((weight, index) => ({ index, part: Number((units * BigInt(weight)) / BigInt(whole)), rest: (units * BigInt(weight)) % BigInt(whole) }));
  const left = Number(units) - parts.reduce((sum, { part }) => sum + part, 0);
  parts.toSorted((a, b) => (b.rest > a.rest ? 1 : b.rest < a.rest ? -1 : a.index - b.index)).slice(0, left).forEach((one) => { one.part += 1; });
  return parts.map(({ part }) => part * unit);
}
// A percentage of an amount, to the whole rupee: `unit` is 100 paisa. The percentage is in hundredths: 2.5% is 250.
export const percentOf = (amount, percent, unit = 100) => divideHalfUp(BigInt(amount) * BigInt(percent), 10_000n * BigInt(unit)) * unit;
export const MAX_PERCENT = 100_00;
// A company amount shown in the branch's or the group's currency. For reports only, never for posting.
export const showIn = (amount, rate) => divideHalfUp(BigInt(amount) * BigInt(RATE_OF_ONE), BigInt(rate));

// "1,234.5" to 123450, from the text itself, because 8.29 x 100 is not 829. Null when it is not an amount with at most `precision` decimals.
export function parseAmount(text, precision = 2) {
  const [, whole, rest = ''] = /^(\d{1,11})(?:\.(\d*))?$/.exec(String(text).replace(/[,\s]/g, '').replace(/^\./, '0.')) ?? [];
  return !whole || rest.length > precision ? null : Number(whole + rest.padEnd(precision, '0'));
}

// 123450 to "1,234.50", and 100000 to "1,000". For messages and the audit trail.
export function moneyText(amount, precision = 2) {
  const unit = 10 ** precision;
  const rest = Math.abs(amount) % unit;
  const whole = Math.trunc(Math.abs(amount) / unit).toLocaleString('en-US');
  return `${amount < 0 ? '-' : ''}${whole}${rest ? `.${String(rest).padStart(precision, '0')}` : ''}`;
}
export const rateText = (rate) => String(rate / RATE_OF_ONE);
// Like "USD 110.50 at 278.5".
export const foreignText = ({ foreignAmount, rate }, currency, precision) => `${currency} ${moneyText(foreignAmount, precision)} at ${rateText(rate)}`;
