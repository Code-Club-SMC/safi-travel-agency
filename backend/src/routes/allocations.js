// Which money settles which invoice, for one customer, supplier, sales officer or staff member.
import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { allocate, openItems, release } from '../ledger/allocations.js';
import { companyOf, openBooks } from '../ledger/books.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { amount, check, id, optionalDay, optionalText } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { Allocation } from '../models/Allocation.js';
import { Party } from '../models/Party.js';

export const allocationRoutes = Router();

async function findParty(session, request, filter) {
  const party = await Party.findOne({ company: companyOf(request), ...filter }).session(session).lean();
  if (!party || !await Party.exists({ $and: [{ _id: party._id }, ownParties(request, party.kind)] }).session(session)) throw notFound('party');
  return party;
}
const isMine = (request, { debit, credit }) => [debit, credit].every((side) => request.branches.some((branch) => branch._id.equals(side.branch)));

// Everyone who can have open documents.
allocationRoutes.get('/parties', requireRight('allocations:view'), async (request, response) => {
  const lists = await Promise.all(['customer', 'supplier', 'officer', 'staff'].map((kind) => Party.find({ company: companyOf(request), kind, ...ownParties(request, kind) }).sort('name').select('kind name').lean()));
  response.json(lists.flat());
});

allocationRoutes.get('/', requireRight('allocations:view'), async (request, response) => {
  const party = await findParty(null, request, { _id: check(z.object({ party: id('Party') }), request.query).party });
  const branches = request.branches.map((branch) => branch._id);
  const [account, items, allocations] = await Promise.all([
    Account.findById(party.account).select('currency').lean(),
    openItems({ accounts: [party.account], branches }),
    Allocation.find({ account: party.account }).sort('-date -createdAt').limit(200).lean(), // shortcut: the latest 200, page it when a party has more
  ]);
  response.json({ party: { _id: party._id, name: party.name, kind: party.kind }, currency: account.currency, items, allocations: allocations.filter((one) => isMine(request, one)) });
});

const side = z.object({ document: id('Document'), branch: id('Branch') });
allocationRoutes.post('/', requireRight('allocations:create'), async (request, response) => {
  const input = check(z.object({ party: id('Party'), debit: side, credit: side, amount: amount('Amount').min(1, 'Enter an amount above zero.'), date: optionalDay, reason: optionalText('Reason') }), request.body);
  const answer = await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const party = await findParty(session, request, { _id: input.party });
    if (!isMine(request, input)) throw fieldError('branch', 'One of these documents is in a branch that is not assigned to you, or is switched off.');
    const { _id, numbers } = await allocate(session, request, books, { ...input, account: party.account });
    return { _id, numbers, warnings: await closeBooks(session, books) };
  });
  response.status(201).json(answer);
});

allocationRoutes.post('/:id/release', requireRight('allocations:delete'), async (request, response) => {
  const { version, reason } = check(z.object({ version: z.number(), reason: optionalText('Reason') }), request.body);
  if (!reason) throw fieldError('reason', 'Write the reason. It is kept in the history.');
  const warnings = await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const allocation = await loadForEdit(session, Allocation, request.params.id, version, 'allocation');
    await findParty(session, request, { account: allocation.account });
    if (!isMine(request, allocation)) throw new AppError(403, 'One of these documents is in a branch that is not assigned to you, or is switched off. Ask your administrator if you need it.');
    if (allocation.released) throw new AppError(409, 'This allocation was already released.');
    if (allocation.adjustment) throw new AppError(409, 'Part of this is a discount or tax on the receipt. Open the receipt and correct it there.');
    await release(session, request, books, allocation, { reason });
    return closeBooks(session, books);
  });
  response.json({ warnings });
});
