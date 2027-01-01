// Customers, suppliers, sales officers and staff. They share one record, and each has a ledger account of its own.
import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { companyOf, openBooks } from '../ledger/books.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { checkRows, rowsText, valuesChanged } from '../ledger/chargeRules.js';
import { openingDate, setOpenings } from '../ledger/openings.js';
import { freeAccounts, headingOf, takeAccount } from '../ledger/parties.js';
import { balancesByBranch, documentsOf } from '../ledger/partyBalance.js';
import { currentOpenings, setPartyOpenings } from '../ledger/partyOpenings.js';
import { recordChange } from '../lib/audit.js';
import { dateText } from '../lib/dates.js';
import { AppError, fieldError } from '../lib/errors.js';
import { MAX_AMOUNT, MAX_PERCENT, MAX_RATE, moneyText } from '../lib/money.js';
import { amount, id, optionalDay, optionalId, optionalText, text } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { Booking } from '../models/Booking.js';
import { Refund } from '../models/Refund.js';
import { Books } from '../models/Books.js';
import { Branch } from '../models/Branch.js';
import { Invoice } from '../models/Invoice.js';
import { Currency } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { PartyOpening } from '../models/PartyOpening.js';
import { PnrBlock, SeatAllocation } from '../models/PnrBlock.js';
import { BookingCategory, CreditTerm, CustomerType, DynamicField } from '../models/sharedLists.js';
import { User } from '../models/User.js';
import { checkBranches, label, mustBeUnused, openingRows, PARTY_NAMES, readOpenings, subsidiaryText } from './accounts.js';
import { rowsSchema } from './charges.js';
import { ADDRESS, checkPlace, contacts, contactsText, place, placeText, rulesOf, textOf } from './contactDetails.js';
import { needsReason, recordRoutes } from './records.js';

export const PARTY_PAGES = { customer: 'customers', supplier: 'suppliers', officer: 'sales-officers', staff: 'staff' };

// The opening balance of a customer or supplier. Left out when the user may not see it, and then nothing changes.
export const openingItems = z.array(z.object({
  _id: optionalId,
  form: z.enum(['amount', 'invoice', 'unlisted']),
  branch: id('Branch'),
  type: z.enum(['Invoice', 'Refund'], 'Invoice type is required.'),
  invoiceDate: optionalDay,
  invoiceNumber: optionalText('Invoice number', 50),
  description: optionalText('Description', 200),
  bookingCategory: optionalId,
  amount: amount('Amount'),
  foreignAmount: z.number().int().min(0).max(MAX_AMOUNT).nullable(),
  rate: z.number().int().min(1).max(MAX_RATE).nullable(),
  locked: z.boolean(),
})).max(2000).nullish();

const fullPlace = { country: id('Country'), city: id('City') };
const GENERAL = {
  code: ['Code', text('Code', 20)],
  name: ['Title', text('Title', 100)],
  shortName: ['Short name', optionalText('Short name', 50)],
  details: ['Details', optionalText('Details', 500)],
};
// `fields` are written to the audit trail as they are. `more` needs a name looked up, or a check of its own.
const FORMS = {
  customer: {
    fields: { ...GENERAL, ntn: ['NTN number', optionalText('NTN number', 50)], salesTaxNumber: ['Sales tax number', optionalText('Sales tax number', 50)], ...ADDRESS },
    more: {
      ...fullPlace,
      contacts,
      charges: rowsSchema,
      customerType: optionalId,
      creditLimit: amount('Credit limit').nullable(),
      creditTerm: optionalId,
      officer: optionalId,
      supplier: optionalId,
      dynamicFields: z.array(z.object({ field: id('Dynamic field'), mandatory: z.boolean() })).max(200),
      openings: openingItems,
    },
  },
  supplier: { fields: { ...GENERAL, ...ADDRESS }, more: { ...fullPlace, contacts, charges: rowsSchema, openings: openingItems } },
  officer: {
    fields: { code: GENERAL.code, firstName: ['First name', text('First name', 50)], lastName: ['Last name', text('Last name', 50)], ...ADDRESS },
    more: { ...fullPlace, commission: z.number('Commission must be a percentage.').int().min(0, 'Enter 0 to 100.').max(MAX_PERCENT, 'Enter 0 to 100.').nullable().default(null), charges: rowsSchema, openings: openingRows },
  },
  staff: { fields: { code: GENERAL.code, name: ['Name', text('Name', 100)], details: ['Description', optionalText('Description', 500)] }, more: { openings: openingRows } },
};
// The ledger account of the party. A new party gets one by itself, or takes the one that is chosen.
const accountFields = {
  currency: optionalText('Currency', 3),
  autoLedger: z.boolean(),
  account: optionalId,
  branches: z.array(id('Branch')).min(1, 'Assign at least one branch.').transform((ids) => [...new Set(ids)]),
};
// Records that a customer can be linked to: [model, label, the kind of party].
const LINKS = { customerType: [CustomerType, 'Customer type'], creditTerm: [CreditTerm, 'Credit term'], officer: [Party, 'Sales officer'], supplier: [Party, 'Same business as supplier'] };

const movedWarning = (date) => `The change of the opening balance counts from ${dateText(date)}. Reports of earlier dates still show the old balance.`;
// Customers and suppliers have invoices, so their opening balance can be a list. A user can be limited to some of them.
const isOwned = (kind) => ['customer', 'supplier'].includes(kind);

async function partyText(party, session) {
  const { fields, more } = FORMS[party.kind];
  const account = await Account.findById(party.account).session(session);
  const names = {};
  for (const [key, [model, name]] of Object.entries(LINKS)) if (key in more) names[name] = (await model.findById(party[key]).session(session))?.name;
  const dynamic = await DynamicField.find({ _id: { $in: party.dynamicFields.map((item) => item.field) } }).session(session);
  const currency = await Currency.findOne({ code: account.currency }).session(session);
  const { 'Account code': code, Title: title, Currency: currencyCode, Branches, ...rest } = await subsidiaryText(session, account);
  return {
    ...textOf(party, fields),
    ...('creditLimit' in more && { 'Credit limit': party.creditLimit === null ? 'No limit' : moneyText(party.creditLimit) }),
    ...('commission' in more && { 'Commission %': party.commission === null ? '' : `${party.commission / 100}%` }),
    ...names,
    ...('country' in more && await placeText(party, session)),
    ...('contacts' in more && contactsText(party)),
    ...('dynamicFields' in more && { 'Dynamic fields': party.dynamicFields.map((item) => `${dynamic.find((field) => field._id.equals(item.field))?.name}${item.mandatory ? ' (mandatory)' : ''}`).join(', ') }),
    'Ledger account': `${code} ${title}`,
    Currency: currencyCode,
    Branches,
    ...Object.fromEntries(Object.entries(rest).filter(([key]) => key.startsWith('Opening balance'))),
    ...('charges' in more && await rowsText(session, party.charges, { side: party.kind, currency })),
  };
}

async function checkLinks({ session, request, books, input }) {
  if (input.customerType && !await CustomerType.exists({ _id: input.customerType }).session(session)) throw fieldError('customerType', 'Choose a customer type from the list.');
  if (input.creditTerm && !await CreditTerm.exists({ _id: input.creditTerm }).session(session)) throw fieldError('creditTerm', 'Choose a credit term from the list.');
  if (input.officer && !await Party.exists({ _id: input.officer, company: books.company, kind: 'officer' }).session(session)) throw fieldError('officer', 'Choose a sales officer from the list.');
  const ids = (input.dynamicFields ?? []).map((item) => item.field);
  if (new Set(ids).size < ids.length || await DynamicField.countDocuments({ _id: { $in: ids }, company: books.company }).session(session) < ids.length) throw fieldError('dynamicFields', 'Choose each dynamic field once, from the list.');
}
async function checkLinkedSupplier({ session, request, books, input, record }) {
  if (!input.supplier || record?.supplier?.equals(input.supplier)) return;
  if (!await Party.exists({ $and: [{ _id: input.supplier, company: books.company, kind: 'supplier' }, ownParties(request, 'supplier')] }).session(session)) throw fieldError('supplier', 'Choose a supplier from the list.');
  const other = await Party.findOne({ supplier: input.supplier, _id: { $ne: record?._id } }).session(session);
  if (other) throw fieldError('supplier', `This supplier is already linked to the customer ${other.name}.`);
}

// Opens or updates the ledger account together with its party.
async function saveAccount({ session, request, books, input, record, reason }, kind) {
  const { currency, autoLedger, account: accountId, branches } = input;
  if (!record && !autoLedger && !accountId) throw fieldError('account', 'Choose the ledger account, or turn on auto ledger to open a new one.');
  const account = record
    ? await Account.findById(record.account).session(session)
    : await takeAccount(session, books, { kind, name: input.name, currency: currency || request.branch.company.currency, accountId: autoLedger ? null : accountId, branches });
  if (record && accountId && !account._id.equals(accountId)) throw fieldError('account', 'The ledger account cannot change after saving.');
  if (record && currency && currency !== account.currency) throw fieldError('currency', 'The currency cannot change after saving.');
  const before = account.isNew ? null : await subsidiaryText(session, account);
  await checkBranches(session, request, books, account.isNew ? null : account, branches);
  await account.set({ title: input.name, branches }).save({ session });
  await recordChange(session, request, { module: 'Subsidiary account', reference: account.code, document: account._id, before, after: await subsidiaryText(session, account), reason });
  return account;
}

// The same business on the other side, when the user may see it: the supplier of a customer, or the customer of a supplier.
async function linkedParty(party, request) {
  const other = { customer: 'supplier', supplier: 'customer' }[party.kind];
  if (!other || !request.rights.includes(`${PARTY_PAGES[other]}:view`)) return null;
  const link = party.kind === 'customer' ? { _id: party.supplier } : { supplier: party._id };
  return Party.findOne({ $and: [{ kind: other }, link, ownParties(request, other)] }).select('name account').lean();
}

// A user who is limited to certain customers can also work with the ones they add.
async function giveToUser({ session, request, saved, reason }, kind) {
  const list = { customer: 'customers', supplier: 'suppliers' }[kind];
  if (request.user.role === 'admin' || !request.user[list]?.length) return;
  await User.updateOne({ _id: request.user._id }, { $addToSet: { [list]: saved._id } }, { session });
  await recordChange(session, request, { module: 'User', reference: request.user.username, document: request.user._id, action: 'Modified', before: { [`Added to ${list}`]: '' }, after: { [`Added to ${list}`]: saved.name }, reason });
}

function partyRoutes(kind) {
  const [right, what] = [PARTY_PAGES[kind], PARTY_NAMES[kind]];
  const { fields, more } = FORMS[kind];
  const routes = Router();

  // What the form chooses from.
  routes.get('/options', requireRight(`${right}:view`), async (request, response) => {
    const company = companyOf(request);
    const books = await Books.findOne({ company });
    const named = (model, filter) => model.find(filter).sort('name').select('code name').lean();
    const [accounts, control, currencies, branches, customerTypes, creditTerms, officers, suppliers, dynamicFields, bookingCategories] = await Promise.all([
      freeAccounts(null, books, kind),
      Account.findById(headingOf(books, kind)).select('code title').lean(),
      Currency.find({ active: true }).sort('code').select('code name precision').lean(),
      Branch.find({ company }).sort('name').select('name currency active').lean(),
      ...(kind === 'customer' ? [
        named(CustomerType), named(CreditTerm), named(Party, { company, kind: 'officer' }),
        named(Party, { company, kind: 'supplier', ...ownParties(request, 'supplier') }), named(DynamicField, { company }), named(BookingCategory),
      ] : []),
    ]);
    const held = await balancesByBranch(accounts.map((account) => account._id));
    const balanceOf = (account) => held.filter((row) => row.account.equals(account._id)).reduce((total, row) => total + row.balance, 0);
    response.json({ accounts: accounts.map((account) => ({ ...account.toObject(), balance: balanceOf(account) })), control, currencies, branches, customerTypes, creditTerms, officers, suppliers, dynamicFields, bookingCategories, openingDate: openingDate(books) });
  });

  const records = recordRoutes({
    right,
    what,
    model: Party,
    schema: z.object({ ...rulesOf(fields), ...more, ...accountFields }),
    only: { kind },
    limit: (request) => ownParties(request, kind),
    reference: 'code',
    searchIn: kind === 'staff' ? ['code', 'name', 'details'] : ['code', 'name', 'shortName'],
    sort: { code: 1 },
    listSelect: 'code name shortName firstName lastName details account __v',
    text: partyText,
    async details(party, request) {
      const account = await Account.findById(party.account).select('code title currency branches openings active').lean();
      const maySee = !isOwned(kind) || request.rights.includes(`${kind}-openings:view`);
      const linked = await linkedParty(party, request);
      const [balances, documents, items, openings] = await Promise.all([
        balancesByBranch([party.account, ...(linked ? [linked.account] : [])]),
        documentsOf(party.account),
        PartyOpening.distinct('_id', { party: party._id }),
        isOwned(kind) && maySee ? currentOpenings(null, party._id) : null,
      ]);
      return {
        account, linked, documents, openings, historyOf: [party.account, ...(maySee ? items : [])],
        balances: balances.filter((row) => row.account.equals(party.account)),
        linkedBalance: balances.filter((row) => linked?.account.equals(row.account)).reduce((total, row) => total + row.balance, 0),
      };
    },
    async prepare(context) {
      const { session, request, books, input, record, reason } = context;
      if (kind === 'officer') input.name = `${input.firstName} ${input.lastName}`;
      const taken = await Party.findOne({ company: books.company, kind, code: input.code, _id: { $ne: record?._id } }).collation({ locale: 'en', strength: 2 }).session(session);
      if (taken) throw fieldError('code', `${taken.name} already has this code. Enter another one.`);
      if ('country' in more) await checkPlace(session, input);
      if (kind === 'customer') { await checkLinks(context); await checkLinkedSupplier(context); }
      if (record && 'charges' in more && valuesChanged(record.charges, input.charges)) needsReason(reason);
      if (record && 'creditLimit' in more && record.creditLimit !== input.creditLimit) needsReason(reason);
      if (input.commission) {
        const { currency } = request.branch.company;
        const own = record ? (await Account.findById(record.account).session(session)).currency : input.currency || currency;
        if (own !== currency) throw fieldError('commission', `Commission is worked out in ${currency}, so this sales officer needs an account in ${currency}.`);
      }
      if (record && (record.commission ?? null) !== (input.commission ?? null)) needsReason(reason);
      const warnings = 'charges' in more ? await checkRows(session, books, request.branch.company.currency, input.charges, { owner: 'party', before: record?.charges }) : [];
      input.account = (await saveAccount(context, kind))._id;
      return warnings;
    },
    async finish(context) {
      const { session, request, books, input, saved, isNew, reason } = context;
      if (isNew && isOwned(kind)) await giveToUser(context, kind);
      const account = await Account.findById(saved.account).session(session);
      if (isOwned(kind)) {
        if (!input.openings) return {};
        const allow = (action) => {
          if (!request.rights.includes(`${kind}-openings:${action}`)) throw new AppError(403, `You do not have the right to ${action} opening balances. Ask your administrator if you need it.`);
        };
        const { changed, movedTo } = await setPartyOpenings(session, request, books, { party: saved, account, wanted: input.openings, reason, allow });
        await closeBooks(session, books);
        if (changed && !isNew) await saved.set({ openingChanges: saved.openingChanges + 1 }).save({ session }); // someone who still has the old list on screen must reload it
        return { warnings: movedTo ? [movedWarning(movedTo)] : [] };
      }
      const currency = await Currency.findOne({ code: account.currency }).session(session);
      const wanted = readOpenings(input.openings, { branches: input.branches, currency: account.currency }, currency, request.branch.company.currency);
      const entries = await setOpenings(session, request, books, account, wanted, { reason });
      await account.save({ session });
      await closeBooks(session, books);
      const moved = entries.findLast((entry) => entry.date !== openingDate(books));
      return {
        ...(entries.length && { version: account.openingVersion, entries: entries.map((entry) => entry.number) }),
        warnings: moved ? [movedWarning(moved.date)] : [],
      };
    },
    async canDelete({ session, request, books, record, reason }) {
      needsReason(reason);
      const customer = await Party.findOne({ $or: [{ officer: record._id }, { supplier: record._id }] }).session(session);
      if (customer) throw new AppError(409, `${record.name} is still linked to the customer ${customer.name}. Change that customer first.`);
      const user = await User.findOne({ $or: [{ customers: record._id }, { suppliers: record._id }] }).session(session);
      if (user) throw new AppError(409, `${record.name} is assigned to the user ${user.username}. Remove it on the page of that user first.`);
      const invoice = await Invoice.findOne({ $or: [{ customer: record._id }, { officer: record._id }, { staff: record._id }, { _id: (await Booking.findOne({ supplier: record._id }).session(session))?.invoice }] }).session(session);
      if (invoice) throw new AppError(409, `${record.name} is on ${invoice.number}, so it cannot be deleted. Switch off the ledger account instead.`);
      const refund = await Refund.findOne({ $or: [{ customer: record._id }, { 'rows.supplier': record._id }] }).session(session);
      if (refund) throw new AppError(409, `${record.name} is on ${refund.number}, so it cannot be deleted. Switch off the ledger account instead.`);
      if (await PnrBlock.exists({ supplier: record._id }).session(session) || await SeatAllocation.exists({ customer: record._id }).session(session)) throw new AppError(409, `${record.name} is on a PNR block, so it cannot be deleted. Switch off the ledger account instead.`);
      const account = await Account.findById(record.account).session(session);
      await mustBeUnused(session, books, account);
      await recordChange(session, request, { module: 'Subsidiary account', reference: account.code, document: account._id, before: await subsidiaryText(session, account), after: null, reason });
      await account.deleteOne({ session });
    },
  });
  routes.use(records);
  routes.add = records.add;
  return routes;
}

export const PARTY_LISTS = Object.fromEntries(Object.entries(PARTY_PAGES).map(([kind, right]) => [right, partyRoutes(kind)]));
