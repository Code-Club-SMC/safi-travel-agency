// The address and the contact persons, as they are on the forms of vendors, customers, suppliers and sales officers.
import { z } from 'zod';
import { fieldError } from '../lib/errors.js';
import { optionalId, optionalText, text } from '../lib/validate.js';
import { City, Country } from '../models/sharedLists.js';

// { name of the field: [label, rule] }
export const ADDRESS = {
  address1: ['Address 1', optionalText('Address 1')],
  address2: ['Address 2', optionalText('Address 2')],
  state: ['State', optionalText('State', 100)],
  postalCode: ['Zip code', optionalText('Zip code', 20)],
  fax: ['Fax', optionalText('Fax', 50)],
  phone1: ['Phone 1', optionalText('Phone 1', 50)],
  phone2: ['Phone 2', optionalText('Phone 2', 50)],
};
export const place = { country: optionalId, city: optionalId };

const email = z.union([z.literal(''), z.email('Enter a full email address, like name@example.com.')]).nullish().transform((value) => value ?? '');
export const contacts = z.array(z.object({ name: text('Name', 100), designation: text('Designation', 100), email, phone: optionalText('Phone', 50), fax: optionalText('Fax', 50) })).max(50);

export const rulesOf = (fields) => Object.fromEntries(Object.entries(fields).map(([key, [, rule]]) => [key, rule]));
export const textOf = (record, fields) => Object.fromEntries(Object.entries(fields).map(([key, [label]]) => [label, typeof record[key] === 'boolean' ? (record[key] ? 'Yes' : 'No') : record[key]]));

export async function placeText(record, session) {
  return { Country: (await Country.findById(record.country).session(session))?.name, City: (await City.findById(record.city).session(session))?.name };
}
export const contactsText = (record) => ({
  'Contact persons': record.contacts.map(({ name, designation, ...more }) => `${name} (${designation})${['email', 'phone', 'fax'].filter((key) => more[key]).map((key) => `, ${key} ${more[key]}`).join('')}`).join('; '),
});

export async function checkPlace(session, input) {
  if (input.country && !await Country.exists({ _id: input.country }).session(session)) throw fieldError('country', 'Choose a country from the list.');
  if (input.city && !await City.exists({ _id: input.city, country: input.country }).session(session)) throw fieldError('city', 'Choose a city of this country from the list.');
}
