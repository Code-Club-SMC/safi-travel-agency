// The ledger account behind each customer, supplier, sales officer and staff member. No two of them ever share one.
import { AppError, fieldError } from '../lib/errors.js';
import { Account } from '../models/Account.js';
import { Currency } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { nextCode } from './books.js';
import { chargeUse } from './chargeRules.js';

// The setting on the Account setup page that holds the control account of each kind.
const HEADING = { customer: 'customer', supplier: 'supplier', officer: 'otherLiabilities', staff: 'otherLiabilities' };
export const headingOf = (books, kind) => books.accounts[HEADING[kind]];

// The accounts that a new party can take: directly under its control account, and of nobody else.
export async function freeAccounts(session, books, kind) {
  const taken = await Party.distinct('account', { company: books.company }).session(session);
  return Account.find({ company: books.company, parent: headingOf(books, kind), isControl: false, active: true, _id: { $nin: taken } }).sort('code').select('code title currency branches openings').session(session);
}

// The account of a new party: the one that was chosen, or a new one with the next free code.
export async function takeAccount(session, books, { kind, name, currency, accountId, branches }) {
  if (accountId) {
    const chosen = (await freeAccounts(session, books, kind)).find((account) => account._id.equals(accountId));
    if (!chosen) throw fieldError('account', 'Choose an account from the list. An account that already belongs to someone cannot be used again.');
    const account = await Account.findById(chosen._id).session(session);
    const use = await chargeUse(session, account);
    if (use) throw fieldError('account', `This account is used by ${use}, so it cannot belong to a person or business. Choose another account.`);
    return account;
  }
  if (!await Currency.exists({ code: currency, active: true }).session(session)) throw fieldError('currency', 'Choose an active currency from the list.');
  const parent = await Account.findOne({ _id: headingOf(books, kind), isControl: true }).session(session);
  if (!parent) throw new AppError(422, 'The control account for these accounts is missing. Choose one on the Account setup page.');
  return new Account({ company: books.company, code: await nextCode(session, parent), title: name, isControl: false, type: parent.type, parent: parent._id, path: [...parent.path, parent._id], currency, branches });
}
