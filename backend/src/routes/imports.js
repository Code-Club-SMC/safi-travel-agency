// The four imports: customers, suppliers and the opening invoices of both. The browser reads the Excel file and sends its cells as text.
// The preview does all the work of the import and then undoes it, so what the preview accepts is exactly what will be saved.
import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { openBooks } from '../ledger/books.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { openingDate } from '../ledger/openings.js';
import { balancesByBranch } from '../ledger/partyBalance.js';
import { currentOpenings, duplicateKey, isOwedToUs, openingContext, readItem, setPartyOpenings } from '../ledger/partyOpenings.js';
import { dateText } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import { moneyText, parseAmount } from '../lib/money.js';
import { check, optionalText, readDate } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { Currency } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { PartyOpening } from '../models/PartyOpening.js';
import { City, Country, CreditTerm, CustomerType } from '../models/sharedLists.js';
import { PARTY_LISTS, PARTY_PAGES } from './parties.js';

// shortcut: one file is one transaction of about 0.1 seconds a row, and MongoDB ends a transaction after 60 seconds. Read the lists once per file before raising this.
const MAX_ROWS = 200;

// { key: [heading, required, example] }. The examples are invented, for the sample file.
const PLACE = {
  country: ['Country', true, 'Pakistan'], city: ['City', true, 'Lahore'], address1: ['Address 1', false, '12 Example Road'], address2: ['Address 2', false, ''], state: ['State', false, 'Punjab'], postalCode: ['Zip code', false, '54000'],
  fax: ['Fax', false, ''], phone1: ['Phone 1', false, '042 0000000'], phone2: ['Phone 2', false, ''],
  contactName: ['Contact name', false, 'Example Person'], contactDesignation: ['Contact designation', false, 'Manager'], contactEmail: ['Contact email', false, 'person@example.com'], contactPhone: ['Contact phone', false, '0300 0000000'],
};
const OPENING = {
  branches: ['Branches', false, ''], openingAmount: ['Opening balance', false, '25000'], openingSide: ['Opening side', false, 'They owe us'], openingBranch: ['Opening branch', false, ''], openingRate: ['Opening exchange rate', false, ''],
};
const GENERAL = { code: ['Code', true, 'EX-1'], name: ['Title', true, 'Example Traders'], shortName: ['Short name', false, 'Example'], details: ['Details', false, ''] };
const CURRENCY = { currency: ['Currency', false, 'PKR'] };
const COLUMNS = {
  customers: {
    ...GENERAL, customerType: ['Customer type', false, ''], creditLimit: ['Credit limit', false, '100000'], creditTerm: ['Credit term', false, ''], ntn: ['NTN number', false, ''], salesTaxNumber: ['Sales tax number', false, ''], officer: ['SPO', false, ''],
    ...CURRENCY, ...PLACE, ...OPENING,
  },
  suppliers: { ...GENERAL, ...CURRENCY, ...PLACE, ...OPENING },
};
const invoiceColumns = (what) => ({
  code: [`${what} code`, true, 'EX-1'], invoiceDate: ['Invoice date', true, '15/04/2027'], invoiceNumber: ['Invoice no.', true, 'INV-101'], type: ['Invoice type', true, 'Invoice'], amount: ['Amount', true, '45000'],
  rate: ['Exchange rate', false, ''], branch: ['Branch', false, ''], description: ['Description', false, ''],
});
COLUMNS['customer-openings'] = invoiceColumns('Customer');
COLUMNS['supplier-openings'] = invoiceColumns('Supplier');

const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const messagesOf = (error) => (error.fields ? Object.values(error.fields) : [error.message]);

// ---------- Customers and suppliers ----------
async function addParties(session, request, books, kind, rows, reason, fail) {
  const lists = {
    customerType: await CustomerType.find().session(session).lean(),
    creditTerm: await CreditTerm.find().session(session).lean(),
    officer: await Party.find({ company: books.company, kind: 'officer' }).session(session).lean(),
    country: await Country.find().session(session).lean(),
    city: await City.find().session(session).lean(),
    currency: await Currency.find().session(session).lean(),
  };
  const columns = COLUMNS[PARTY_PAGES[kind]];
  const companyCurrency = request.branch.company.currency;
  const warnings = [];
  let noCredit = 0;
  for (const [index, row] of rows.entries()) {
    const problems = {};
    const problem = (key, message) => { problems[key] = message; };
    const choose = (key, list = lists[key]) => {
      if (!row[key]) return '';
      const found = list.find((item) => same(item.code, row[key]) || same(item.name, row[key]));
      if (!found) problem(key, `${columns[key][0]} "${row[key]}" is not in the list.`);
      return found ? String(found._id) : '';
    };
    const branchCalled = (name) => request.branches.find((branch) => branch.company._id.equals(books.company) && (same(branch.name, name) || same(branch.code, name)));
    const branches = (row.branches ? row.branches.split(',') : request.branches.filter((branch) => branch.company._id.equals(books.company)).map((branch) => branch.name)).map((name) => {
      const branch = branchCalled(name);
      if (!branch) problem('branches', `Branch "${name.trim()}" is not one of your branches.`);
      return String(branch?._id ?? '');
    }).filter(Boolean);
    const country = choose('country');
    const city = choose('city', lists.city.filter((item) => !country || item.country.equals(country)));
    const currency = lists.currency.find((item) => item.code === (row.currency || companyCurrency).toUpperCase());

    const opening = { branch: String((row.openingBranch ? branchCalled(row.openingBranch) : request.branch)?._id ?? ''), form: 'amount', type: '', invoiceDate: '', invoiceNumber: '', description: '', amount: 0, foreignAmount: null, rate: null, locked: false };
    if (row.openingAmount) {
      const amount = parseAmount(row.openingAmount, currency?.precision);
      const owedToUs = { 'they owe us': true, 'we owe them': false }[row.openingSide.trim().toLowerCase()];
      if (amount === null) problem('openingAmount', `Opening balance "${row.openingAmount}" is not an amount. Enter it without a minus, and choose the side.`);
      if (owedToUs === undefined) problem('openingSide', 'Opening side must be "They owe us" or "We owe them".');
      if (!opening.branch) problem('openingBranch', `Opening branch "${row.openingBranch}" is not one of your branches.`);
      opening.type = owedToUs === isOwedToUs(kind, 'Invoice') ? 'Invoice' : 'Refund';
      if (currency?.code === companyCurrency) opening.amount = amount ?? 0;
      else Object.assign(opening, { foreignAmount: amount, rate: parseAmount(row.openingRate, 6) });
      if (row.openingRate && currency?.code === companyCurrency) problem('openingRate', `The opening exchange rate is only for another currency than ${companyCurrency}. Empty it, or fill in the currency.`);
    } else if (row.openingSide || row.openingBranch || row.openingRate) {
      problem('openingAmount', 'The opening balance is empty, but its side, branch or exchange rate is not. Enter the amount, or empty the others.');
    }
    const creditLimit = row.creditLimit ? parseAmount(row.creditLimit) : null;
    if (row.creditLimit && creditLimit === null) problem('creditLimit', `Credit limit "${row.creditLimit}" is not an amount.`);
    if (creditLimit === 0) noCredit += 1;
    const contact = { name: row.contactName, designation: row.contactDesignation, email: row.contactEmail, phone: row.contactPhone, fax: '' };

    const form = {
      ...row, country, city, currency: currency?.code ?? row.currency, branches, creditLimit, customerType: choose('customerType'), creditTerm: choose('creditTerm'), officer: choose('officer'), supplier: '',
      contacts: Object.values(contact).some(Boolean) ? [contact] : [], charges: [], dynamicFields: [], autoLedger: true, account: '', openings: opening.amount || opening.foreignAmount || problems.openingAmount ? [opening] : null, reason,
    };
    try {
      warnings.push(...(await PARTY_LISTS[PARTY_PAGES[kind]].add(session, request, form)).warnings);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      const fields = error.fields ?? { row: error.message };
      // A name that was not found is already explained, so "Country is required" would say it twice.
      for (const [key, message] of Object.entries(fields)) if (!(key in problems) && !(key.startsWith('openings') && (problems.openingAmount || problems.openingSide || problems.openingBranch))) problem(key, message.replace(/^Opening balance: /, ''));
    }
    Object.values(problems).forEach((message) => fail(index, message));
  }
  if (noCredit) warnings.push(`${noCredit} ${noCredit === 1 ? 'customer has' : 'customers have'} a credit limit of 0, which means no credit at all. Leave the cell empty for no limit.`);
  return warnings;
}

// ---------- Opening invoices ----------
const TYPES = { invoice: 'Invoice', sale: 'Invoice', refund: 'Refund' };
async function addInvoices(session, request, books, kind, rows, reason, fail) {
  const parties = new Map();
  for (const [index, row] of rows.entries()) {
    const key = row.code.trim().toLowerCase();
    if (!key) { fail(index, `The ${kind} code is empty.`); continue; }
    if (!parties.has(key)) {
      const party = await Party.findOne({ $and: [{ company: books.company, kind, code: row.code.trim() }, ownParties(request, kind)] }).collation({ locale: 'en', strength: 2 }).session(session);
      const account = party && await Account.findById(party.account).session(session);
      const current = party ? await currentOpenings(session, party._id) : [];
      parties.set(key, { party, account, current, context: party && await openingContext(session, request, books, account, kind), keys: new Set(current.filter((item) => item.form === 'invoice').map(duplicateKey)), items: [], first: index });
    }
    const { party, account, current, context, keys, items } = parties.get(key);
    if (!party) { fail(index, `There is no ${kind} with the code "${row.code}". Add it first.`); continue; }
    if (current.some((item) => item.form === 'amount')) { fail(index, `${party.name} already has one opening amount. Remove it on the page of the ${kind} first, or leave this ${kind} out.`); continue; }

    const problems = [];
    const type = TYPES[row.type.trim().toLowerCase()];
    if (!type) problems.push(`Invoice type "${row.type}" must be Invoice, Sale or Refund.`);
    const invoiceDate = readDate(row.invoiceDate);
    if (!invoiceDate) problems.push(`Invoice date "${row.invoiceDate}" is not a date. Use a date cell, or write it like 15/04/2027.`);
    const branch = row.branch ? request.branches.find((one) => same(one.name, row.branch) || same(one.code, row.branch)) : request.branch;
    if (!branch) problems.push(`Branch "${row.branch}" is not one of your branches.`);
    const amount = parseAmount(row.amount, context.currency.precision);
    const minus = /^\s*-/.test(row.amount) && parseAmount(row.amount.replace('-', ''), context.currency.precision);
    if (minus) problems.push(`The amount is below zero. Enter ${moneyText(minus, context.currency.precision)} with type ${type === 'Refund' ? 'Invoice' : 'Refund'}.`);
    else if (!amount) problems.push(`Amount "${row.amount}" must be above zero, with at most ${context.currency.precision} decimals.`);
    const isForeign = account.currency !== context.companyCurrency;
    if (row.rate && !isForeign) problems.push(`${party.name} is kept in ${account.currency}, so an exchange rate cannot be used. Enter the amount in ${account.currency} and empty the rate.`);
    const item = {
      _id: null, form: 'invoice', type, invoiceDate, invoiceNumber: row.invoiceNumber.trim(), description: row.description.trim(), branch: String(branch?._id), locked: false,
      amount: isForeign ? 0 : amount, foreignAmount: isForeign ? amount : null, rate: isForeign ? parseAmount(row.rate, 6) : null,
    };
    if (!problems.length) {
      try {
        const clean = readItem(item, context);
        if (keys.has(duplicateKey(item))) problems.push(`${type} ${item.invoiceNumber} of ${party.name} is already saved, or is in this file twice.`);
        else items.push(clean);
        keys.add(duplicateKey(item));
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        problems.push(...messagesOf(error));
      }
    }
    problems.forEach((message) => fail(index, message));
  }

  for (const { party, account, current, items, first } of parties.values()) {
    if (!party || !items.length) continue;
    try {
      await setPartyOpenings(session, request, books, { party, account, wanted: [...current.map((item) => item.toObject()), ...items], reason, allow: () => {} }); // the right to import is enough
      await party.set({ openingChanges: party.openingChanges + 1 }).save({ session });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      messagesOf(error).forEach((message) => fail(first, message));
    }
  }
  await closeBooks(session, books);
  return [];
}

// ---------- The import itself ----------
const PAGES = { customers: ['customer', addParties], suppliers: ['supplier', addParties], 'customer-openings': ['customer', addInvoices], 'supplier-openings': ['supplier', addInvoices] };
const UNDO = new Error('The import is not saved');

async function runImport(request, page, { rows, fileName, save }) {
  const [kind, add] = PAGES[page];
  let result;
  try {
    await inTransaction(async (session) => {
      const books = await openBooks(session, request);
      const errors = [];
      const old = await PartyOpening.find({ company: books.company, deleted: false }).distinct('_id').session(session);
      const equity = () => balancesByBranch([books.accounts.openingEquity], {}, session);
      const before = await equity();
      const reason = `Imported from ${fileName || 'an Excel file'}`;
      const warnings = await add(session, request, books, kind, rows, reason, (index, message) => errors.push({ row: index + 2, message })); // row 1 holds the headings
      const items = await PartyOpening.find({ company: books.company, deleted: false, _id: { $nin: old } }).populate({ path: 'party', select: 'name code' }).session(session).lean();
      const after = await equity();

      const totals = new Map();
      for (const item of items) {
        const own = totals.get(String(item.party._id)) ?? { _id: item.party._id, name: `${item.party.code} ${item.party.name}`, count: 0, owedToUs: 0, owedByUs: 0 };
        own.count += 1;
        own[isOwedToUs(kind, item.type) ? 'owedToUs' : 'owedByUs'] += item.amount;
        totals.set(String(item.party._id), own);
      }
      const balanceIn = (list, branch) => list.find((row) => row.branch.equals(branch._id))?.balance ?? 0;
      result = {
        errors: errors.sort((a, b) => a.row - b.row),
        warnings,
        rows: rows.length,
        totals: [...totals.values()].sort((a, b) => a.name.localeCompare(b.name)),
        openingEquity: request.assignedBranches.filter((branch) => branch.company._id.equals(books.company)).map((branch) => ({ _id: branch._id, name: branch.name, before: balanceIn(before, branch), after: balanceIn(after, branch) })),
        openingDate: dateText(openingDate(books)),
        saved: save && !errors.length,
      };
      if (!result.saved) throw UNDO;
    });
  } catch (error) {
    if (error !== UNDO) throw error;
  }
  return result;
}

export const importRoutes = Router();
for (const page of Object.keys(PAGES)) {
  const columns = COLUMNS[page];
  const row = z.object(Object.fromEntries(Object.keys(columns).map((key) => [key, z.string().trim().max(500, 'A cell can hold at most 500 characters.').default('')])));
  const schema = z.object({
    rows: z.array(row).min(1, 'The file has no rows below the headings.').max(MAX_ROWS, `A file can have at most ${MAX_ROWS} rows. Split it into smaller files.`),
    fileName: optionalText('File name'),
    save: z.boolean(),
  });
  importRoutes.get(`/${page}`, requireRight(`import-${page}:view`), (request, response) => {
    response.json({ columns: Object.entries(columns).map(([key, [label, required, sample]]) => ({ key, label, required, sample })), maxRows: MAX_ROWS });
  });
  importRoutes.post(`/${page}`, requireRight(`import-${page}:create`), async (request, response) => {
    response.json(await runImport(request, page, check(schema, request.body)));
  });
}
