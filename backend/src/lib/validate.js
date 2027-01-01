import { z } from 'zod';
import { AppError } from './errors.js';
import { MAX_AMOUNT } from './money.js';

// Used when a rule has no message of its own, so the library's technical text is never shown.
z.config({ customError: () => 'This value is not valid. Check it and try again.' });

export const text = (label, max = 200) => z.string(`${label} is required.`).trim()
  .min(1, `${label} is required.`).max(max, `${label} can have at most ${max} characters.`);
export const optionalText = (label, max = 200) => z.string().trim()
  .max(max, `${label} can have at most ${max} characters.`).nullish().transform((value) => value ?? '');
export const email = (label = 'Email address') => text(label).pipe(z.email('Enter a full email address, like name@example.com.'));
// Ids are compared as text, so they are always in small letters.
export const id = (label) => z.string(`${label} is required.`).toLowerCase().regex(/^[0-9a-f]{24}$/, `Choose ${label.toLowerCase()} from the list.`);
export const optionalId = z.union([z.literal(''), z.string().toLowerCase().regex(/^[0-9a-f]{24}$/)]).nullish().transform((value) => value || null);
export const currency = z.string('Currency is required.').trim().toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Enter the three-letter currency code, like PKR.');
export const day = (label) => z.iso.date(`${label} is required.`);
export const optionalDay = z.union([z.literal(''), z.iso.date('Enter a full date.')]).nullish().transform((value) => value ?? '');
// Whole paisa, zero or more.
export const amount = (label) => z.number(`${label} must be an amount.`).int(`${label} must be an amount.`)
  .min(0, `${label} cannot be below zero.`).max(MAX_AMOUNT, `${label} is too large.`);
export const password = z.string('Password is required.')
  .min(10, 'Use at least 10 characters.').max(200, 'Use at most 200 characters.');

// "15/04/2027" or "2027-04-15" to "2027-04-15", and an empty text for anything else.
export function readDate(value) {
  const [, day, month, year] = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim()) ?? [];
  const date = day ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` : value.trim();
  return z.iso.date().safeParse(date).success ? date : '';
}

// The optional reason that comes with a delete.
export const readReason = (body) => check(z.object({ reason: optionalText('Reason') }), body).reason;

// Returns clean data, or throws one readable message per field.
export function check(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (result.success) return result.data;
  const fields = {};
  for (const issue of result.error.issues) fields[issue.path.join('.')] ??= issue.message;
  throw new AppError(422, 'Some fields need your attention. Correct them and save again.', fields);
}
