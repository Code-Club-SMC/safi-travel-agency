// The charge fields and service templates that every company starts with, from section 4 of ACCOUNTING.md.
import { inTransaction } from '../database.js';
import { Account } from '../models/Account.js';
import { Books } from '../models/Books.js';
import { ChargeField, ServiceTemplate } from '../models/charges.js';
import { Company } from '../models/Company.js';
import { SERVICES, TicketType } from '../models/sharedLists.js';
import { chargeAccounts } from './chargeRules.js';
import { partyIsDebited } from './charges.js';

const adds = (...codes) => ({ effect: 'adds', codes });
const less = (...codes) => ({ effect: 'less', codes });
const tax = (name) => ({ service: 'Ticket', name, description: `Airline tax ${name}`, customer: adds('4110000001', '4110000002'), supplier: adds('4210000001', '4210000002') });
const income = (service, name, description, code, role = 'main') => ({ service, name, description, role, customer: adds(code), supplier: adds(code) });
const kept = (service, name, code) => ({ service, name, description: 'Kept back on a refund', role: 'keptBack', refundOnly: true, customer: less(code), supplier: less(code) });

// The codes are the account beside the party: for tickets the international one, then the domestic one when it is another account.
const STANDARD_FIELDS = [
  { ...tax('FARE'), description: 'Fare', role: 'main' },
  ...['SP', 'RG', 'PK', 'YR', 'YI', 'YD', 'YQ', 'PB', 'XZ'].map(tax),
  { service: 'Ticket', name: 'DOF', description: 'Extra fare charged to the customer', customer: adds('4110000009', '4110000010') },
  { service: 'Ticket', name: 'PSF', description: 'Our service fee', customer: adds('4110000003', '4110000004') },
  { service: 'Ticket', name: 'DIS', description: 'Discount', customer: less('5100000001') },
  { service: 'Ticket', name: 'COM', description: 'Commission from the airline', role: 'commission', supplier: less('4110000005', '4110000006') },
  { service: 'Ticket', name: 'WHT_AIRLINE', description: 'Withholding tax on the commission', supplier: adds('1150000001') },
  { service: 'Ticket', name: 'CC', description: 'Kept back on a refund', role: 'keptBack', refundOnly: true, customer: less('4110000007', '4110000008'), supplier: less('4110000007', '4110000008') },
  { service: 'Ticket', name: 'PSF/P', description: 'Service fee charged by the supplier', supplier: adds('4210000001', '4210000002') },
  { service: 'Ticket', name: 'KB', description: 'Kickback: paid to the customer, received from the supplier', hidden: true, customer: less('4210000003'), supplier: less('4110000011') },
  income('Hotel', 'H.CHR', 'Hotel charge', '4400000001'),
  income('Hotel', 'H.E.CHR', 'Extra bed charge', '4400000001', 'extraBed'),
  kept('Hotel', 'H.CC', '4400000001'),
  income('Transport', 'T.CRG', 'Transport charge', '4400000002'),
  kept('Transport', 'T.CC', '4400000002'),
  income('Visa', 'V.CHR', 'Visa charge', '4400000003'),
  kept('Visa', 'V.CC', '4400000003'),
  income('Insurance', 'I.CHR', 'Insurance charge', '4400000004'),
  kept('Insurance', 'I.CC', '4400000004'),
  income('General', 'O.CHR', 'Other charge', '4400000005'),
  kept('General', 'O.CC', '4400000005'),
];

// It only runs for a company without any charge fields, and waits for the ticket types: createMissingCharges tries again
// at the next start. An account that is missing or not suitable leaves its
// side empty, and the charge stays off the booking form until someone chooses an account on the templates page.
export async function createCharges(session, company) {
  if (await ChargeField.exists({ company: company._id }).session(session)) return;
  const types = await TicketType.find({ standard: { $ne: '' } }).session(session);
  if (!types.length) return;
  const books = await Books.findOne({ company: company._id }).session(session);
  const accounts = await chargeAccounts(session, books, company.currency);

  const templates = Object.fromEntries(SERVICES.map((service) => [service, { company: company._id, service, fields: [], charges: [] }]));
  await addFields(session, company, STANDARD_FIELDS, { templates, types, accounts });
  await ServiceTemplate.create(Object.values(templates), { session, ordered: true });
}

// Makes charge fields, and puts each with its accounts on the template of its service.
async function addFields(session, company, fields, { templates, types, accounts }) {
  for (const { service, name, description, role = '', refundOnly = false, hidden = false, customer, supplier } of fields) {
    const [field] = await ChargeField.create([{ company: company._id, service, name, description, role, refundOnly, customer: customer?.effect ?? '', supplier: supplier?.effect ?? '' }], { session });
    const side = (key, given, type) => {
      const code = (type?.standard === 'Domestic' && given?.codes[1]) || given?.codes[0];
      const account = accounts.find((item) => item.code === code);
      if (!account) return {};
      return partyIsDebited(key, given.effect, refundOnly) ? { active: true, credit: account._id } : { active: true, debit: account._id };
    };
    const rows = (service === 'Ticket' ? types : [null]).map((type) => ({
      field: field._id, ticketType: type?._id ?? null, refund: refundOnly, customer: side('customer', customer, type), supplier: side('supplier', supplier, type),
    }));
    const isComplete = rows.length > 0 && rows.every((row) => (!customer || row.customer.active) && (!supplier || row.supplier.active));
    templates[service].fields.push({ field: field._id, shown: isComplete && !hidden });
    templates[service].charges.push(...rows.filter((row) => row.customer.active || row.supplier.active));
  }
}

// Companies from before the refunds have no charge yet for what they keep back on a hotel, transport, visa, insurance or other service.
async function addKeptBack(session, company) {
  const known = await ChargeField.find({ company: company._id }).session(session).lean();
  const isMissing = ({ service, name, role }) => role === 'keptBack' && !known.some((field) => (field.service === service && field.role === role) || field.name.toUpperCase() === name);
  const fields = STANDARD_FIELDS.filter(isMissing);
  if (!known.length || !fields.length) return;
  const books = await Books.findOne({ company: company._id }).session(session);
  const templates = Object.fromEntries((await ServiceTemplate.find({ company: company._id }).session(session)).map((template) => [template.service, template]));
  await addFields(session, company, fields, { templates, types: await TicketType.find({ standard: { $ne: '' } }).session(session), accounts: await chargeAccounts(session, books, company.currency) });
  for (const service of new Set(fields.map((field) => field.service))) await templates[service].save({ session });
}

// For companies that had books before there were charges. It changes nothing the second time.
export async function createMissingCharges() {
  const settings = { advances: '1150000000', otherLiabilities: '2130000000', seatBlocks: '1130000001', salaryExpenses: '5310000000', discountGiven: '5100000001', withholdingTax: '1150000001', officerCommission: '5100000002', selfCancellation: '4300000003' };
  for (const books of await Books.find({ $or: Object.keys(settings).map((key) => ({ [`accounts.${key}`]: null })) })) {
    for (const [key, code] of Object.entries(settings)) {
      books.accounts[key] ??= (await Account.findOne({ company: books.company, code }))?._id ?? null;
    }
    await books.save();
  }
  for (const company of await Company.find({ _id: { $nin: await ChargeField.distinct('company') } })) {
    await inTransaction((session) => createCharges(session, company));
  }
  for (const company of await Company.find()) await inTransaction((session) => addKeptBack(session, company));
}
