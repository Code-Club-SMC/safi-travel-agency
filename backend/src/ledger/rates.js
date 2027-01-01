// The charges of a hotel or a visa, from the rates that staff type. Section 4 of ACCOUNTING.md has the table. It only calculates.
import { AppError } from '../lib/errors.js';
import { MAX_AMOUNT, moneyText } from '../lib/money.js';

const VISA = { adult: ['adult', 'adults'], child: ['child', 'children'], infant: ['infant', 'infants'] };
export const isTyped = (rate) => (rate ?? null) !== null;
export const nightsOf = ({ checkIn, checkOut }) => (checkIn && checkOut ? Math.max(0, (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000) : 0);
const headCount = (counts) => counts.adult + counts.child + counts.infant;

// Each charge by its role, as [rate, what it is multiplied by].
function chargesOf(booking, rates) {
  const { service, costing, rooms, extraBeds, counts } = booking;
  if (service === 'Visa') return { main: Object.entries(VISA).map(([type, [, name]]) => [rates[type], [[counts[type], name]]]) };
  const nights = [nightsOf(booking), 'nights'];
  const people = [headCount(counts), 'passengers'];
  const room = { Pax: [people], Bed: [nights, people], Room: [nights, [rooms ?? 0, 'rooms']] }[costing] ?? [[0, 'costing option']];
  return { main: [[rates.room, room]], extraBed: costing === 'Pax' || !extraBeds ? [] : [[rates.bed, [nights, [extraBeds, 'extra beds']]]] };
}
const ratesOf = ({ service, costing }, rates) => (service === 'Visa' ? [rates.adult, rates.child, rates.infant] : costing === 'Pax' ? [rates.room] : [rates.room, rates.bed]);

// { customer: { main: { amount, parts: [{ rate, by: [[4, 'passengers']] }] }, extraBed }, supplier }. As soon as one rate of a side is
// typed, all charges of that side that have a rate are worked out. An extra bed is nothing under Pax, and when there is none.
export function amountsOfRates(booking) {
  const amounts = {};
  if (!['Hotel', 'Visa'].includes(booking.service)) return amounts;
  for (const side of ['customer', 'supplier']) {
    const rates = booking.rates?.[side] ?? {};
    const isUsed = ratesOf(booking, rates).some(isTyped);
    amounts[side] = {};
    for (const [role, all] of Object.entries(chargesOf(booking, rates))) {
      if (!isUsed && !(role === 'extraBed' && !all.length)) continue;
      const parts = all.filter(([rate]) => isTyped(rate)).map(([rate, by]) => ({ rate, by }));
      const amount = parts.reduce((sum, { rate, by }) => sum + by.reduce((product, [times]) => product * times, rate), 0);
      if (amount > MAX_AMOUNT) throw new AppError(422, `The ${side} charge is too large. Correct the rate or the quantities.`);
      amounts[side][role] = { amount, parts };
    }
  }
  return amounts;
}

// What staff should look at again. `typedOf` gives the amount that staff typed for a role, and `precision` is the one of the side.
export function rateWarnings(booking, side, worked, typedOf, precision) {
  const rates = booking.rates?.[side] ?? {};
  if (!worked[side]?.main) return [];
  const show = (amount) => moneyText(amount, precision);
  const warnings = [];
  const typed = typedOf('main');
  if (isTyped(typed) && typed !== worked[side].main.amount) warnings.push(`The rates of the ${side} come to ${show(worked[side].main.amount)}, and the typed ${show(typed)} stays. Empty the amount to use the rates.`);
  if (booking.service === 'Visa' && !isTyped(typed)) {
    for (const [type, [one, many]] of Object.entries(VISA)) {
      const count = booking.counts[type];
      if (count && !isTyped(rates[type])) warnings.push(`${count} ${count > 1 ? `${many} have` : `${one} has`} no visa rate for the ${side}, and counts as 0. Type 0 if that is right.`);
    }
  }
  if (booking.service === 'Hotel' && !isTyped(rates.room) && !isTyped(typed)) warnings.push(`The room has no ${side} rate, and counts as 0. Type 0 if that is right.`);
  if (booking.service === 'Hotel' && booking.costing !== 'Pax' && booking.extraBeds && !isTyped(rates.bed) && !isTyped(typedOf('extraBed'))) warnings.push(`The extra bed has no ${side} rate, and counts as 0. Type 0 if that is right.`);
  return warnings;
}
