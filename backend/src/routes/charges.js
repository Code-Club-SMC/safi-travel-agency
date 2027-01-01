// The pages that decide what a booking charges and which accounts each charge posts to.
import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { companyOf, openBooks } from '../ledger/books.js';
import { allRows, chargeAccounts, checkRows, missingSides, rowsText, valuesChanged } from '../ledger/chargeRules.js';
import { isUnder } from '../ledger/posting.js';
import { recordChange } from '../lib/audit.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { MAX_AMOUNT, moneyText } from '../lib/money.js';
import { amount, check, id, optionalId, optionalText, text } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { AuditLog } from '../models/AuditLog.js';
import { Booking } from '../models/Booking.js';
import { Refund } from '../models/Refund.js';
import { ChargeField, CityTax, FORMULAS, SALES_TAXES, ServiceTemplate } from '../models/charges.js';
import { Party } from '../models/Party.js';
import { DynamicField, SERVICES, TicketType } from '../models/sharedLists.js';
import { Vendor } from '../models/Vendor.js';
import { CHARGE_RIGHTS } from '../resources.js';
import { mustNotBeMapped } from './bookingSettings.js';
import { ledgerSettingRoutes, loadBooks, saveSettings } from './ledgerSettings.js';
import { needsReason, recordRoutes } from './records.js';

const yes = (value) => (value ? 'Yes' : 'No');
const inUse = (message) => { throw new AppError(409, message); };
const currencyOf = (request) => request.branch.company.currency;
const accountName = async (session, accountId) => { const account = await Account.findById(accountId).session(session); return account && `${account.code} ${account.title}`; };

// A side that is not activated keeps nothing.
const EMPTY_SIDE = { active: false, exclude: false, debit: null, credit: null, value: null };
const side = z.object({ active: z.boolean(), exclude: z.boolean(), debit: optionalId, credit: optionalId, value: z.number().int().min(0, 'A value cannot be below zero.').max(MAX_AMOUNT, 'A value is too large.').nullable() })
  .transform((value) => (value.active ? value : EMPTY_SIDE));
export const rowsSchema = z.array(z.object({ field: id('Charge field'), vendor: optionalId, ticketType: optionalId, refund: z.boolean(), formula: z.enum(FORMULAS), customer: side, supplier: side })).max(1000);

export const chargeRoutes = Router();
chargeRoutes.get('/options', requireRight(...CHARGE_RIGHTS), async (request, response) => {
  const books = await loadBooks(request);
  const [fields, ticketTypes, accounts] = [
    await ChargeField.find({ company: books.company }).sort('_id').select('service name description customer supplier refundOnly role payable active').lean(),
    await TicketType.find().sort('createdAt _id').select('name').lean(),
    await chargeAccounts(null, books, currencyOf(request)),
  ];
  const templates = await ServiceTemplate.find({ company: books.company }).select('service charges').lean();
  const vendors = await Vendor.find({ company: books.company }).sort('name').select('service code name').lean();
  const cityTaxes = await CityTax.find({ company: books.company }).sort('code').select('code name amount').lean();
  response.json({ fields, ticketTypes, templates, vendors, cityTaxes, accounts: accounts.map(({ _id, code, title, path }) => ({ _id, code, title, isLiability: isUnder({ path }, books.accounts.otherLiabilities) })) });
});

// ---------- Charge fields ----------
const EFFECTS = { '': 'Not used', adds: 'Adds to the total', less: 'Takes away from the total' };
const effect = z.enum(Object.keys(EFFECTS));
const chargeFieldText = (field) => ({
  Service: field.service, 'Short name': field.name, Description: field.description, 'Customer side': EFFECTS[field.customer], 'Supplier side': EFFECTS[field.supplier],
  'Refunds only': yes(field.refundOnly), 'Sales tax report': field.salesTax || 'None', Active: yes(field.active),
});
export const chargeFields = recordRoutes({
  right: 'charge-fields',
  what: 'charge field',
  model: ChargeField,
  schema: z.object({
    service: z.enum(SERVICES, 'Service is required.'), name: text('Short name', 20), description: optionalText('Description', 200), customer: effect, supplier: effect, refundOnly: z.boolean(), salesTax: z.enum(['', ...SALES_TAXES]).default(''), active: z.boolean(),
  }).refine((input) => input.customer || input.supplier, { path: ['customer'], message: 'A charge needs a customer side, a supplier side or both.' }),
  text: chargeFieldText,
  reference: 'name',
  searchIn: ['name', 'description', 'service'],
  sort: { service: 1, _id: 1 },
  async prepare({ input, record }) {
    if (!record) return;
    const labels = { service: 'service', customer: 'customer side', supplier: 'supplier side', refundOnly: 'refunds only setting' };
    for (const [key, label] of Object.entries(labels)) {
      if (record[key] !== input[key]) throw fieldError(key, `The ${label} cannot change after saving. Add a new charge field instead.`);
    }
    if (!input.active && record.role) throw fieldError('active', `${record.name} is chosen on the Fixed charge fields page. Choose another field there first.`);
  },
  async canDelete({ session, record }) {
    if (record.role) inUse(`${record.name} is chosen on the Fixed charge fields page. Choose another field there first.`);
    const uses = [[ServiceTemplate, 'charges.field', 'service template'], [Vendor, 'charges.field', 'vendor'], [Party, 'charges.field', 'charge settings of'], [DynamicField, 'chargeField', 'dynamic field']];
    for (const [model, field, name] of uses) {
      const found = await model.findOne({ [field]: record._id }).session(session);
      if (found) inUse(`${record.name} is used by the ${name} ${found.name ?? `for ${found.service}`}. Remove it there first, or switch it off instead.`);
    }
    if (await Booking.exists({ 'charges.field': record._id }).session(session) || await Refund.exists({ 'rows.charges.field': record._id }).session(session)) inUse(`${record.name} is on a booking or a refund, so it cannot be deleted. Switch it off instead.`);
    await mustNotBeMapped(session, 'field', record);
    await ServiceTemplate.updateOne({ company: record.company, service: record.service }, { $pull: { fields: { field: record._id } } }, { session });
  },
});

// ---------- City taxes ----------
export const cityTaxes = recordRoutes({
  right: 'city-taxes',
  what: 'city tax',
  model: CityTax,
  schema: z.object({ code: text('Code', 20), name: text('Name', 100), amount: amount('Amount'), customerCredit: optionalId, supplierDebit: optionalId }),
  text: async (tax, session) => ({
    Code: tax.code, Name: tax.name, Amount: moneyText(tax.amount),
    'Receivable ledger, credit': await accountName(session, tax.customerCredit) ?? 'Same account as the fare', 'Payable ledger, debit': await accountName(session, tax.supplierDebit) ?? 'Same account as the fare',
  }),
  reference: 'name',
  searchIn: ['code', 'name'],
  sort: { code: 1 },
  populate: [{ path: 'customerCredit', select: 'code title' }, { path: 'supplierDebit', select: 'code title' }],
  async prepare({ session, request, books, input, record, reason }) {
    if (record) needsReason(reason);
    const accounts = await chargeAccounts(session, books, currencyOf(request));
    for (const key of ['customerCredit', 'supplierDebit']) {
      if (input[key] && !accounts.some((account) => account._id.equals(input[key]))) throw fieldError(key, 'Choose an active income, expense, advance or other liability account from the list.');
    }
  },
  async canDelete({ session, record, reason }) {
    needsReason(reason);
    if (await Booking.exists({ 'charges.tax': record._id }).session(session) || await Refund.exists({ 'rows.charges.tax': record._id }).session(session)) inUse(`${record.name} is on a booking or a refund, so it cannot be deleted.`);
    await mustNotBeMapped(session, 'tax', record);
  },
});

// ---------- Service templates ----------
export const templateRoutes = Router();
const templateSchema = z.object({ reason: optionalText('Reason'), fields: z.array(z.object({ field: id('Charge field'), shown: z.boolean() })).max(200), charges: rowsSchema });

async function templateText(session, template) {
  const fields = await ChargeField.find({ company: template.company, service: template.service }).session(session).lean();
  const names = (shown) => template.fields.filter((item) => item.shown === shown).map((item) => fields.find((field) => field._id.equals(item.field))?.name).filter(Boolean).join(', ');
  return { 'On the booking form': names(true), 'Not on the booking form': names(false), ...await rowsText(session, template.charges) };
}

templateRoutes.get('/:service', requireRight('service-templates:view'), async (request, response) => {
  const template = await ServiceTemplate.findOne({ company: companyOf(request), service: request.params.service }).lean();
  if (!template) throw notFound('service template');
  // A charge field that was added later is listed last, and is not on the form until someone ticks it.
  const others = await ChargeField.find({ company: template.company, service: template.service, _id: { $nin: template.fields.map((item) => item.field) } }).sort('_id').lean();
  const history = await AuditLog.find({ document: template._id }).sort('at _id').lean();
  response.json({ ...template, fields: [...template.fields, ...others.map((field) => ({ field: field._id, shown: false }))], history });
});
templateRoutes.put('/:service', requireRight('service-templates:update'), async (request, response) => {
  const { reason, ...input } = check(templateSchema, request.body);
  const warnings = await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const found = await ServiceTemplate.findOne({ company: books.company, service: request.params.service }).session(session);
    if (!found) throw notFound('service template');
    const template = await loadForEdit(session, ServiceTemplate, found._id, request.body.version, 'service template');
    const { service } = template;
    const branchWarnings = await checkRows(session, books, currencyOf(request), input.charges, { service, owner: 'template', before: template.charges });

    const fields = await ChargeField.find({ company: books.company, service }).session(session).lean();
    const types = await TicketType.find().session(session).lean();
    if (service === 'Ticket' && !input.charges.length) throw fieldError('charges', 'Set the accounts of at least one ticket type.');
    if (new Set(input.fields.map((item) => item.field)).size < input.fields.length) throw fieldError('fields', 'A charge is listed twice. Reload the page and try again.');
    for (const { field: fieldId, shown } of input.fields) {
      const field = fields.find((item) => item._id.equals(fieldId));
      if (!field) throw fieldError('fields', 'A charge on this template no longer exists. Reload the page and try again.');
      if (!shown) continue;
      if (!field.active) throw fieldError('fields', `${field.name} is switched off, so it cannot be on the booking form.`);
      const lacking = missingSides(field, input.charges, types);
      if (lacking.length) throw fieldError('fields', `${field.name} has no accounts for: ${lacking.join(', ')}. Set them below, or take it off the booking form.`);
    }
    const main = fields.find((field) => field.role === 'main');
    if (main && !input.fields.some((item) => main._id.equals(item.field) && item.shown)) throw fieldError('fields', `${main.name} is the main charge, so it must stay on the booking form.`);

    if (valuesChanged(template.charges, input.charges)) needsReason(reason);
    const before = await templateText(session, template);
    await template.set(input).save({ session });
    await recordChange(session, request, { module: 'Service template', reference: service, document: template._id, before, after: await templateText(session, template), reason });
    return branchWarnings;
  });
  response.json({ warnings });
});

// ---------- Fixed charge fields ----------
// The part that a charge plays in the system, whatever the agency calls it.
const PARTS = { main: 'main charge', commission: 'commission', keptBack: 'kept back on a refund', extraBed: 'extra bed' };
const SLOTS = [['Ticket', 'main'], ['Ticket', 'commission'], ['Ticket', 'keptBack'], ['Hotel', 'main'], ['Hotel', 'extraBed'], ['Hotel', 'keptBack'], ['Transport', 'main'], ['Transport', 'keptBack'], ['Visa', 'main'], ['Visa', 'keptBack'], ['Insurance', 'main'], ['Insurance', 'keptBack'], ['General', 'main'], ['General', 'keptBack']]
  .map(([service, role]) => ({ key: `${service}-${role}`, service, role, label: `${service}, ${PARTS[role]}` }));
const slotSchema = z.object({ version: z.number().optional(), reason: optionalText('Reason'), ...Object.fromEntries(SLOTS.map(({ key, label }) => [key, id(label)])) });

// Whether a field can play a part, or why not.
function whyNotFor(role, field, rows) {
  const own = rows.filter((row) => row.field.equals(field._id));
  if (role === 'commission') return field.customer || field.supplier !== 'less' ? 'a commission has a supplier side only, and takes away from it' : own.some((row) => row.formula === 'WHT AIRLINE') && 'it is worked out from the commission itself';
  if (role === 'keptBack') return (!field.refundOnly || field.customer !== 'less' || field.supplier !== 'less') && 'it must be for refunds only, and take away from both sides';
  if (field.customer !== 'adds' || field.supplier !== 'adds') return 'it must add to both sides';
  if (own.some((row) => row.formula)) return 'it has a formula on a service template, a vendor or a party';
  if (role === 'extraBed') return '';
  if (field.payable) return 'it is an other payable charge';
  return own.some((row) => row.customer.exclude || row.supplier.exclude) && 'a side of it is excluded in the charge settings of a template, a vendor or a party';
}
const fixedText = async (session, books) => {
  const fields = await ChargeField.find({ company: books.company, role: { $ne: '' } }).session(session).lean();
  return Object.fromEntries(SLOTS.map(({ service, role, label }) => [label, fields.find((field) => field.service === service && field.role === role)?.name]));
};

ledgerSettingRoutes.get('/fixed-charge-fields', requireRight('fixed-charge-fields:view'), async (request, response) => {
  const books = await loadBooks(request);
  const fields = await ChargeField.find({ company: books.company, active: true }).sort('_id').lean();
  response.json({
    version: books.settingsVersion,
    slots: SLOTS.map(({ key, service, role, label }) => {
      const own = fields.filter((field) => field.service === service);
      return { key, label, field: own.find((field) => field.role === role)?._id ?? '', options: own.filter((field) => !whyNotFor(role, field, [])).map(({ _id, name, description }) => ({ _id, name, description })) };
    }),
  });
});
ledgerSettingRoutes.put('/fixed-charge-fields', requireRight('fixed-charge-fields:update'), async (request, response) => {
  const { version, reason, ...input } = check(slotSchema, request.body);
  await saveSettings(request, 'Fixed charge fields', { version, reason }, fixedText, async (session, books) => {
    const fields = await ChargeField.find({ company: books.company }).session(session).lean();
    const rows = await allRows(session, books);
    for (const { key, service, role } of SLOTS) {
      const field = fields.find((item) => item._id.equals(input[key]) && item.service === service && item.active);
      if (!field) throw fieldError(key, 'Choose a charge field from the list.');
      if (SLOTS.some((other) => other.key !== key && input[other.key] === input[key])) throw fieldError(key, `${field.name} is chosen twice. Each part needs its own charge field.`);
      const problem = whyNotFor(role, field, rows);
      if (problem) throw fieldError(key, `${field.name} cannot be used here: ${problem}.`);
    }
    await ChargeField.updateMany({ company: books.company }, { role: '' }, { session });
    for (const { key, role } of SLOTS) await ChargeField.updateOne({ _id: input[key] }, { role }, { session });
    // The main charge is always on the booking form.
    for (const template of await ServiceTemplate.find({ company: books.company }).session(session)) {
      const main = input[`${template.service}-main`];
      if (!template.fields.some((item) => item.shown && item.field.equals(main))) throw fieldError(`${template.service}-main`, 'Put this charge on the booking form on the Service templates page first.');
    }
  });
  response.status(204).end();
});

// ---------- Other payable charge fields ----------
// Charges that the agency owes to someone else than the supplier, such as a tax office.
const canBePayable = (field) => field.supplier === 'adds' && field.role !== 'main';
const payableSchema = z.object({ version: z.number().optional(), reason: optionalText('Reason'), items: z.array(z.object({ field: id('Charge field'), account: optionalId })).max(200) });
const payableText = async (session, books) => {
  const fields = await ChargeField.find({ company: books.company, payable: { $ne: null } }).session(session).lean();
  const text = {};
  for (const field of fields) text[`${field.name}, ${field.service}`] = await accountName(session, field.payable);
  return text;
};

ledgerSettingRoutes.get('/other-payable-charge-fields', requireRight('other-payable-charge-fields:view'), async (request, response) => {
  const books = await loadBooks(request);
  const fields = await ChargeField.find({ company: books.company, active: true }).sort('_id').lean();
  response.json({ version: books.settingsVersion, fields: fields.map((field) => ({ _id: field._id, name: field.name, description: field.description, service: field.service, payable: field.payable, possible: canBePayable(field), main: field.role === 'main' })) });
});
ledgerSettingRoutes.put('/other-payable-charge-fields', requireRight('other-payable-charge-fields:update'), async (request, response) => {
  const { version, reason, items } = check(payableSchema, request.body);
  await saveSettings(request, 'Other payable charge fields', { version, reason }, payableText, async (session, books) => {
    const accounts = await chargeAccounts(session, books, currencyOf(request));
    const rows = await allRows(session, books);
    for (const { field: fieldId, account } of items) {
      const field = await ChargeField.findOne({ _id: fieldId, company: books.company }).session(session);
      if (!field) throw new AppError(404, 'A charge field no longer exists. Reload the page and try again.');
      const name = `account.${fieldId}`;
      if (account) {
        if (!canBePayable(field)) throw fieldError(name, `${field.name} cannot be other payable: only a charge that adds to the supplier's total can, and never the main charge.`);
        if (!accounts.some((item) => item._id.equals(account) && isUnder(item, books.accounts.otherLiabilities))) throw fieldError(name, 'Choose an account under Other liabilities from the list.');
        const own = rows.filter((row) => row.field.equals(field._id));
        if (own.some((row) => row.supplier.exclude)) throw fieldError(name, `${field.name} already leaves out the supplier in the charge settings of a template, a vendor or a party. Untick Exclude supplier there first.`);
        if (own.some(({ customer, supplier }) => [customer.debit, customer.credit, supplier.debit, supplier.credit].some((used) => used?.equals(account)))) throw fieldError(name, `${field.name} already posts to this account in the charge settings of a template, a vendor or a party. Choose another account, or change it there first.`);
      }
      if (String(field.payable ?? '') !== String(account ?? '')) await field.set({ payable: account }).save({ session });
    }
  });
  response.status(204).end();
});

export const CHARGE_LISTS = { 'charge-fields': chargeFields, 'city-taxes': cityTaxes, 'service-templates': templateRoutes, charges: chargeRoutes };
