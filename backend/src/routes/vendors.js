// The six vendor pages. They share one record and one form: only airlines and hotels have a section of their own.
import { z } from 'zod';
import { checkRows, rowsText, valuesChanged } from '../ledger/chargeRules.js';
import { AppError } from '../lib/errors.js';
import { optionalText, text } from '../lib/validate.js';
import { Booking } from '../models/Booking.js';
import { Refund } from '../models/Refund.js';
import { Party } from '../models/Party.js';
import { PnrBlock } from '../models/PnrBlock.js';
import { Vendor } from '../models/Vendor.js';
import { rowsSchema } from './charges.js';
import { ADDRESS, checkPlace, contacts, contactsText, place, placeText, rulesOf, textOf } from './contactDetails.js';
import { needsReason, recordRoutes } from './records.js';

const VENDORS = { Ticket: ['airline-vendors', 'airline vendor'], Hotel: ['hotel-vendors', 'hotel vendor'], Transport: ['transport-vendors', 'transport vendor'], Visa: ['visa-vendors', 'visa vendor'], Insurance: ['insurance-vendors', 'insurance vendor'], General: ['general-vendors', 'general vendor'] };

const FIELDS = {
  code: ['Code', text('Code', 20)],
  name: ['Title', text('Title', 100)],
  shortName: ['Short name', optionalText('Short name', 50)],
  details: ['Details', optionalText('Details', 500)],
  ...ADDRESS,
};
const SPECIAL = {
  Ticket: {
    characterCode: ['Character code', text('Character code', 3).toUpperCase().regex(/^[A-Z0-9]{2,3}$/, 'Enter 2 or 3 letters or digits, such as PK.')],
    digitCode: ['Digit code', text('Digit code', 3).regex(/^\d{3}$/, 'Enter 3 digits.')],
    iataAirline: ['IATA airline', z.boolean()],
    autoTicket: ['Auto generate ticket', z.boolean()],
    nextTicket: ['Next ticket number', optionalText('Next ticket number', 20).transform((value) => value.replace(/[-\s]/g, ''))],
  },
  Hotel: { rank: ['Rank', optionalText('Rank', 50)], distance: ['Distance', optionalText('Distance', 50)], rateBasis: ['Rate basis', optionalText('Rate basis', 50)] },
};

function vendorRoutes(service, right, what) {
  const fields = { ...FIELDS, ...SPECIAL[service] };
  let schema = z.object({ ...rulesOf(fields), ...place, contacts, charges: rowsSchema });
  if (service === 'Ticket') {
    schema = schema.refine((input) => !input.autoTicket || (/^\d{13}$/.test(input.nextTicket) && input.nextTicket.startsWith(input.digitCode)), { path: ['nextTicket'], message: 'Enter 13 digits. The first three are the digit code.' });
  }
  return recordRoutes({
    right,
    what,
    model: Vendor,
    schema,
    only: { service },
    reference: 'code',
    searchIn: ['code', 'name', 'shortName', 'details'],
    sort: { code: 1 },
    listSelect: 'code name shortName details __v',
    text: async (vendor, session) => ({ ...textOf(vendor, fields), ...await placeText(vendor, session), ...contactsText(vendor), ...await rowsText(session, vendor.charges) }),
    async prepare({ session, request, books, input, record, reason }) {
      if (service === 'Ticket' && !input.autoTicket) input.nextTicket = '';
      await checkPlace(session, input);
      if (record && valuesChanged(record.charges, input.charges)) needsReason(reason);
      return checkRows(session, books, request.branch.company.currency, input.charges, { service, owner: 'vendor', before: record?.charges });
    },
    async canDelete({ session, record, reason }) {
      needsReason(reason); // its values and percentages go with it
      const party = await Party.findOne({ 'charges.vendor': record._id }).session(session);
      if (party) throw new AppError(409, `${record.name} is used by the charge settings of ${party.name}. Remove it there first.`);
      if (await Booking.exists({ vendor: record._id }).session(session) || await PnrBlock.exists({ vendor: record._id }).session(session) || await Refund.exists({ 'rows.vendor': record._id }).session(session)) throw new AppError(409, `${record.name} is on a booking, a refund or a PNR block, so it cannot be deleted.`);
    },
  });
}

export const VENDOR_LISTS = Object.fromEntries(Object.entries(VENDORS).map(([service, [name, what]]) => [name, vendorRoutes(service, name, what)]));
