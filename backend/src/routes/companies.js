import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { addBranchToBooks, createBooks } from '../ledger/books.js';
import { recordChange } from '../lib/audit.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError } from '../lib/errors.js';
import { check, currency, id, optionalText, text } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { Books } from '../models/Books.js';
import { Branch } from '../models/Branch.js';
import { Company } from '../models/Company.js';
import { CompanyGroup } from '../models/CompanyGroup.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { Currency } from '../models/lists.js';
import { Voucher } from '../models/Voucher.js';
import { PARTY_RIGHTS } from '../resources.js';

// The group of companies, its companies, and their branches. None of them can be deleted,
// because documents belong to them. A branch that is no longer used is made inactive.
export const companyRoutes = Router();

const edit = { version: z.number().optional(), reason: optionalText('Reason') };
const groupSchema = z.object({ ...edit, name: text('Group of companies'), currency });
const companySchema = z.object({
  ...edit,
  name: text('Company name'),
  currency,
  licenceNumber: optionalText('Licence number'),
  ntn: optionalText('NTN'),
  phone: optionalText('Phone'),
  address: optionalText('Address', 500),
});
const branchSchema = z.object({
  ...edit,
  company: id('Company'),
  code: text('Branch code', 20).toUpperCase(),
  name: text('Branch name'),
  currency,
  iataNumber: optionalText('IATA number'),
  phone: optionalText('Phone'),
  address: optionalText('Address', 500),
  active: z.boolean(),
});

const groupText = (group) => ({ 'Group of companies': group.name, Currency: group.currency });
const companyText = (company) => ({
  'Company name': company.name, Currency: company.currency, 'Licence number': company.licenceNumber,
  NTN: company.ntn, Phone: company.phone, Address: company.address,
});
const branchText = (branch, companyName) => ({
  Company: companyName, 'Branch code': branch.code, 'Branch name': branch.name, Currency: branch.currency,
  'IATA number': branch.iataNumber, Phone: branch.phone, Address: branch.address, Active: branch.active ? 'Yes' : 'No',
});

// A currency in use here must be in the list of currencies, and active, so that it can have exchange rates.
async function activateCurrency(session, code) {
  const found = await Currency.findOneAndUpdate({ code }, { active: true }, { session });
  if (!found) throw fieldError('currency', `${code} is not in the list of currencies. Add it on the Currencies page first.`);
}

companyRoutes.get('/', requireRight('companies:view', 'users:view', 'subsidiary-accounts:view', ...PARTY_RIGHTS), async (request, response) => {
  const [group, companies, branches] = await Promise.all([
    CompanyGroup.findOne().lean(),
    Company.find().sort('name').lean(),
    Branch.find().sort('name').lean(),
  ]);
  response.json({ group, companies, branches });
});

// Vouchers and ledger entries keep the exchange rate they were saved with, so the currency cannot change under them.
async function mustBeUnused(session, scope) {
  await Books.updateMany(scope.company ? { company: scope.company } : {}, { $inc: { turn: 1 } }, { session }); // nothing posts meanwhile
  if (await Voucher.exists({ ...scope, state: { $ne: 'deleted' } }).session(session) || await JournalEntry.exists(scope).session(session)) {
    throw fieldError('currency', 'Vouchers are already saved with this currency, so it cannot change.');
  }
}

companyRoutes.put('/group', requireRight('companies:update'), async (request, response) => {
  const { version, reason, ...input } = check(groupSchema, request.body);
  await inTransaction(async (session) => {
    const { _id } = await CompanyGroup.findOne().session(session);
    const group = await loadForEdit(session, CompanyGroup, _id, version, 'group of companies');
    if (input.currency !== group.currency) await mustBeUnused(session, {});
    await activateCurrency(session, input.currency);
    const before = groupText(group);
    await group.set(input).save({ session });
    await recordChange(session, request, { module: 'Group of companies', reference: group.name, before, after: groupText(group), reason });
  });
  response.status(204).end();
});

companyRoutes.post('/', requireRight('companies:create'), async (request, response) => {
  const { version, reason, ...input } = check(companySchema, request.body);
  await inTransaction(async (session) => {
    await activateCurrency(session, input.currency);
    const [company] = await Company.create([input], { session });
    await createBooks(session, company);
    await recordChange(session, request, { module: 'Company', reference: company.name, before: null, after: companyText(company), reason });
  });
  response.status(201).end();
});

companyRoutes.put('/:id', requireRight('companies:update'), async (request, response) => {
  const { version, reason, ...input } = check(companySchema, request.body);
  await inTransaction(async (session) => {
    const company = await loadForEdit(session, Company, request.params.id, version, 'company');
    if (input.currency !== company.currency) {
      await mustBeUnused(session, { company: company._id });
      await activateCurrency(session, input.currency);
      await Account.updateMany({ company: company._id, currency: company.currency }, { currency: input.currency }, { session });
    }
    const before = companyText(company);
    await company.set(input).save({ session });
    await recordChange(session, request, { module: 'Company', reference: company.name, before, after: companyText(company), reason });
  });
  response.status(204).end();
});

async function findCompany(session, companyId) {
  const company = await Company.findById(companyId).session(session);
  if (!company) throw fieldError('company', 'Choose a company from the list.');
  return company;
}

companyRoutes.post('/branches', requireRight('companies:create'), async (request, response) => {
  const { version, reason, ...input } = check(branchSchema, request.body);
  await inTransaction(async (session) => {
    const company = await findCompany(session, input.company);
    await activateCurrency(session, input.currency);
    const [branch] = await Branch.create([input], { session });
    await addBranchToBooks(session, branch);
    await recordChange(session, request, { module: 'Branch', reference: branch.code, before: null, after: branchText(branch, company.name), reason });
  });
  response.status(201).end();
});

companyRoutes.put('/branches/:id', requireRight('companies:update'), async (request, response) => {
  const { version, reason, ...input } = check(branchSchema, request.body);
  await inTransaction(async (session) => {
    const branch = await loadForEdit(session, Branch, request.params.id, version, 'branch');
    if (!branch.company.equals(input.company)) throw fieldError('company', 'A branch cannot move to another company, because its records belong to this one.');
    if (input.currency !== branch.currency) await mustBeUnused(session, { company: branch.company, branch: branch._id });
    await activateCurrency(session, input.currency);
    const company = await findCompany(session, input.company);
    if (branch.active && !input.active && await Branch.countDocuments({ active: true }).session(session) === 1) {
      throw new AppError(422, 'This is the only active branch, so it must stay active.', { active: 'This is the only active branch, so it must stay active.' });
    }
    const before = branchText(branch, company.name);
    await branch.set(input).save({ session });
    await recordChange(session, request, { module: 'Branch', reference: branch.code, before, after: branchText(branch, company.name), reason });
  });
  response.status(204).end();
});
