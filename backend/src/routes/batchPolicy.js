// Customer batch policy: writes the same charge settings to many customers at once.
import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { companyOf, openBooks } from '../ledger/books.js';
import { checkRows, rowKey, rowsText } from '../ledger/chargeRules.js';
import { recordChange } from '../lib/audit.js';
import { fieldError } from '../lib/errors.js';
import { check, id } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { Currency } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { rowsSchema } from './charges.js';

const schema = z.object({
  customers: z.array(id('Customer')).min(1, 'Choose at least one customer.').max(1000).transform((ids) => [...new Set(ids)]),
  charges: rowsSchema.refine((rows) => rows.length, 'Add at least one charge.'),
});

export const batchPolicyRoutes = Router();

// A customer who already has a charge for the same vendor and type keeps it. The answer says who kept what.
batchPolicyRoutes.post('/', requireRight('customer-batch-policy:update'), async (request, response) => {
  const input = check(schema, request.body);
  const result = await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const customers = await Party.find({ $and: [{ _id: { $in: input.customers }, company: companyOf(request), kind: 'customer' }, ownParties(request, 'customer')] }).sort('name').session(session);
    if (customers.length < input.customers.length) throw fieldError('customers', 'One of these customers no longer exists. Reload the page and choose again.');
    const accounts = await Account.find({ _id: { $in: customers.map((customer) => customer.account) } }).session(session).lean();
    const currencies = await Currency.find().session(session).lean();
    const currencyOf = (customer) => currencies.find((currency) => currency.code === accounts.find((account) => account._id.equals(customer.account)).currency);
    // A fixed value counts in the customer's own currency, so the same number would be another amount for a foreign customer.
    const foreign = customers.find((customer) => currencyOf(customer).code !== request.branch.company.currency);
    if (foreign && input.charges.some((row) => !row.formula && row.customer.active && row.customer.value)) throw fieldError('customers', `${foreign.name} is billed in ${currencyOf(foreign).code}, so a fixed value would count in ${currencyOf(foreign).code}. Leave this customer out, or use a percentage.`);
    const warnings = await checkRows(session, books, request.branch.company.currency, input.charges, { owner: 'party' });
    const kept = [];
    let changed = 0;
    for (const customer of customers) {
      const present = new Set(customer.charges.map(rowKey));
      const added = input.charges.filter((row) => !present.has(rowKey(row)));
      const already = input.charges.filter((row) => present.has(rowKey(row)));
      if (already.length) kept.push({ _id: customer._id, name: customer.name, charges: [...new Set(Object.keys(await rowsText(session, already)).map((name) => name.replace(/, (customer|supplier)$/, '')))] });
      if (!added.length) continue;
      const own = { side: 'customer', currency: currencyOf(customer) };
      const before = await rowsText(session, customer.charges, own);
      customer.charges.push(...added);
      await customer.save({ session });
      await recordChange(session, request, { module: 'Customer', reference: customer.code, document: customer._id, before, after: await rowsText(session, customer.charges, own), reason: 'Customer batch policy' });
      changed += 1;
    }
    return { changed, kept, warnings };
  });
  response.json(result);
});
