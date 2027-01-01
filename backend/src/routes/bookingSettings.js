// What a new booking starts with, the rules that can be switched on, the footers, and the codes of MIR files.
import { z } from 'zod';
import { AppError, fieldError } from '../lib/errors.js';
import { check, id, optionalId, optionalText, text } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { BOOKING_STATUSES, COSTING_OPTIONS, DOCUMENT_TYPES, INVOICE_MODES, INVOICE_TYPES, PAX_TYPES, REFUND_TYPES, TICKET_SECTORS } from '../models/bookingChoices.js';
import { ChargeField, CityTax } from '../models/charges.js';
import { EdiMapping } from '../models/EdiMapping.js';
import { Party } from '../models/Party.js';
import { BookingCategory, Country, CustomerType, Gds, Room, RoomView, TicketType, VisitType } from '../models/sharedLists.js';
import { Vendor } from '../models/Vendor.js';
import { ledgerSettingRoutes, loadBooks, saveSettings } from './ledgerSettings.js';
import { recordRoutes } from './records.js';

const edit = { version: z.number().optional(), reason: optionalText('Reason') };
const yes = (value) => (value ? 'Yes' : 'No');

// ---------- Booking defaults ----------
// Each default is [label, what it is chosen from]: a list of words, or [model, conditions].
const party = (kind) => [Party, { kind }];
const vendor = (service) => [Vendor, { service }];
const category = (service) => [BookingCategory, { service }];
const booking = (key, service) => ({
  [`${key}Vendor`]: [`${service} vendor`, vendor(service)], [`${key}Supplier`]: [`${service} supplier`, party('supplier')], [`${key}Category`]: [`${service} booking category`, category(service)],
});
const DEFAULTS = {
  customerType: ['Customer type', [CustomerType]], officer: ['SPO', party('officer')],
  paxType: ['Pax type', PAX_TYPES], visitType: ['Visit type', [VisitType]], mode: ['Payment mode', INVOICE_MODES], invoiceType: ['Invoice type', INVOICE_TYPES],
  refundType: ['Refund type', REFUND_TYPES], customer: ['Customer', party('customer')], country: ['Country', [Country]],
  ...booking('ticket', 'Ticket'), documentType: ['Document type', DOCUMENT_TYPES], gds: ['GDS', [Gds]], sector: ['Sector', TICKET_SECTORS], ticketType: ['Ticket type', [TicketType]], ticketStatus: ['Ticket booking status', BOOKING_STATUSES],
  ...booking('hotel', 'Hotel'), costing: ['Costing option', COSTING_OPTIONS], room: ['Room', [Room]], roomView: ['Room view', [RoomView]], hotelStatus: ['Hotel booking status', BOOKING_STATUSES],
  ...booking('transport', 'Transport'), ...booking('visa', 'Visa'), ...booking('insurance', 'Insurance'), ...booking('general', 'General'),
};
const isWords = (source) => typeof source[0] === 'string';
const ownFilter = ([model, conditions], company) => ({ ...conditions, ...(model.schema.path('company') && { company }) });
const defaultsSchema = z.object({ ...edit, ...Object.fromEntries(Object.entries(DEFAULTS).map(([key, [, source]]) => [key, isWords(source) ? z.enum(['', ...source]) : optionalId])) });

async function defaultsText(session, books) {
  const lines = [];
  for (const [key, [label, source]] of Object.entries(DEFAULTS)) {
    const value = books.defaults?.[key];
    lines.push([label, value && (isWords(source) ? value : (await source[0].findById(value).session(session))?.name)]);
  }
  return Object.fromEntries(lines);
}

ledgerSettingRoutes.get('/booking-defaults', requireRight('booking-defaults:view'), async (request, response) => {
  const books = await loadBooks(request);
  const options = await Promise.all(Object.entries(DEFAULTS).map(async ([key, [, source]]) => {
    if (isWords(source)) return [key, source];
    const found = await source[0].find(ownFilter(source, books.company)).sort('name').select('name').lean();
    return [key, found.map(({ _id, name }) => ({ _id, title: name }))];
  }));
  response.json({ version: books.settingsVersion, defaults: books.defaults ?? {}, options: Object.fromEntries(options) });
});
ledgerSettingRoutes.put('/booking-defaults', requireRight('booking-defaults:update'), async (request, response) => {
  const { version, reason, ...input } = check(defaultsSchema, request.body);
  await saveSettings(request, 'Booking defaults', { version, reason }, defaultsText, async (session, books) => {
    for (const [key, [label, source]] of Object.entries(DEFAULTS)) {
      const known = !input[key] || isWords(source) || await source[0].exists({ _id: input[key], ...ownFilter(source, books.company) }).session(session);
      if (!known) throw fieldError(key, `Choose ${label.toLowerCase()} from the list.`);
    }
    books.defaults = input;
  });
  response.status(204).end();
});

// ---------- Rule checkboxes ----------
const RULES = {
  creditLimit: 'Restrict customer if credit limit exceeds',
  creditLimitWithOpening: 'Restrict customer if credit limit exceeds with opening invoice',
  refundTicketNumber: 'Allow ticket number change on refund invoice',
  refundSupplier: 'Allow edit supplier and vendor in refund',
  duplicatePnr: 'Check duplicate PNR on the same branch',
  sameTicketOtherBranch: 'Allow duplicate ticket entries on different branches',
  suppliersEverywhere: 'Enable visible to all branches in supplier dialog',
  accountsEverywhere: 'Enable visible to all branches in chart of accounts',
  passport: 'Mandatory passport number and passport date',
};
const rulesSchema = z.object({ ...edit, ...Object.fromEntries(Object.keys(RULES).map((key) => [key, z.boolean()])) });
const rulesText = async (session, { rules }) => Object.fromEntries(Object.entries(RULES).map(([key, label]) => [label, yes(rules.get(key))]));

ledgerSettingRoutes.get('/booking-rules', requireRight('booking-rules:view'), async (request, response) => {
  const books = await loadBooks(request);
  response.json({ version: books.settingsVersion, labels: RULES, rules: Object.fromEntries(Object.keys(RULES).map((key) => [key, Boolean(books.rules?.[key])])) });
});
ledgerSettingRoutes.put('/booking-rules', requireRight('booking-rules:update'), async (request, response) => {
  const { version, reason, ...input } = check(rulesSchema, request.body);
  await saveSettings(request, 'Rule checkboxes', { version, reason }, rulesText, async (session, books) => { books.rules = input; });
  response.status(204).end();
});

// ---------- Footers of the invoice and the Umrah voucher ----------
// The places in braces are filled in when the letter is printed.
export const TAX_LETTER = 'We request a certificate for the withholding tax on our commission. From {from} to {to}, {airline} held back {amount} from the commission of our agency. Please send us the certificate, so that we can claim this tax.';
const footersSchema = z.object({ ...edit, invoice: optionalText('Invoice footer', 2000), showInvoice: z.boolean(), umrah: optionalText('Umrah voucher footer', 2000), taxLetter: optionalText('Withholding tax letter', 2000) })
  .refine((input) => !input.showInvoice || input.invoice, { path: ['invoice'], message: 'Write the footer before you show it.' });
const footersText = async (session, { footers }) => ({ 'Invoice footer': footers.invoice, 'Show invoice footer': yes(footers.showInvoice), 'Umrah voucher footer': footers.umrah, 'Withholding tax letter': footers.taxLetter });

ledgerSettingRoutes.get('/invoice-footers', requireRight('invoice-footers:view'), async (request, response) => {
  const books = await loadBooks(request);
  response.json({ version: books.settingsVersion, invoice: '', showInvoice: false, umrah: '', ...books.footers, taxLetter: books.footers?.taxLetter || TAX_LETTER });
});
ledgerSettingRoutes.put('/invoice-footers', requireRight('invoice-footers:update'), async (request, response) => {
  const { version, reason, ...input } = check(footersSchema, request.body);
  await saveSettings(request, 'Invoice footers', { version, reason }, footersText, async (session, books) => { books.footers = input; });
  response.status(204).end();
});

// ---------- EDI field mapping ----------
const ediList = (kind, what, key, label, model) => recordRoutes({
  right: 'edi-mapping',
  what,
  model: EdiMapping,
  only: { kind },
  schema: z.object({ code: text('EDI field', 20).toUpperCase(), [key]: id(label) }),
  text: async (mapping, session) => ({ 'EDI field': mapping.code, [label]: (await model.findById(mapping[key]).session(session))?.name }),
  reference: 'code',
  searchIn: ['code'],
  sort: { code: 1 },
  populate: { path: key, select: 'name code' },
  async prepare({ session, books, input, record }) {
    const found = await model.findOne({ _id: input[key], company: books.company }).session(session);
    if (!found || (kind === 'charge' && found.service !== 'Ticket')) throw fieldError(key, `Choose a ${label.toLowerCase()} from the list.`);
    const other = await EdiMapping.findOne({ company: books.company, code: input.code, _id: { $ne: record?._id } }).collation({ locale: 'en', strength: 2 }).session(session);
    if (other) throw fieldError('code', `${other.code} is already mapped to a ${other.kind === 'charge' ? 'charge field' : 'city tax'}. Change that one instead.`);
  },
});
export const EDI_LISTS = {
  'edi-charges': ediList('charge', 'charge field mapping', 'field', 'Charge field', ChargeField),
  'edi-city-taxes': ediList('cityTax', 'city tax field mapping', 'tax', 'City tax', CityTax),
};
// A charge field or city tax that a mapping uses cannot be deleted.
export async function mustNotBeMapped(session, key, record) {
  const mapping = await EdiMapping.findOne({ [key]: record._id }).session(session);
  if (mapping) throw new AppError(409, `${record.name} is used by the EDI field ${mapping.code}. Remove that mapping first.`);
}
