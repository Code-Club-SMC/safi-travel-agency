// The opening balance of a customer or supplier: either one amount for each branch, or a list of invoices.
import { recordChange } from '../lib/audit.js';
import { dateText } from '../lib/dates.js';
import { AppError, fieldError } from '../lib/errors.js';
import { convert, foreignText, moneyText } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Branch } from '../models/Branch.js';
import { Currency } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { PartyOpening } from '../models/PartyOpening.js';
import { BookingCategory } from '../models/sharedLists.js';
import { fitAllocations } from './allocations.js';
import { nextNumber } from './books.js';
import { NO_GO_LIVE, openingDate, replaceOpenings } from './openings.js';
import { liveEntries } from './posting.js';

const refuse = (message) => { throw fieldError('openings', message); };

// A customer's invoice is owed to us, and a supplier's invoice is owed by us. A refund is the other way round.
// How the audit trail names an opening: its number here, and the number on the old invoice.
const referenceOf = ({ number, invoiceNumber }) => (invoiceNumber ? `${number}, invoice ${invoiceNumber}` : number);

export const isOwedToUs = (kind, type) => (kind === 'customer') === (type === 'Invoice');
const inWords = (kind, item) => `${isOwedToUs(kind, item.type) ? 'They owe us' : 'We owe them'} ${moneyText(item.amount)}`;
const signed = (kind, item) => (isOwedToUs(kind, item.type) ? item.amount : -item.amount);
const lineText = (item) => ({ amount: 'Opening balance', unlisted: 'Unlisted balance', invoice: `Opening ${item.type.toLowerCase()} ${item.invoiceNumber}` })[item.form];
export const duplicateKey = (item) => `${item.type} ${item.invoiceNumber.trim().toLowerCase()}`;

export const currentOpenings = (session, party) => PartyOpening.find({ party, deleted: false }).sort('number').session(session);

function itemText(kind, item, branches, account, precision, categories = []) {
  return {
    'Kind of opening': lineText(item),
    'Invoice date': dateText(item.invoiceDate),
    'Invoice number': item.invoiceNumber,
    Type: item.type,
    Amount: inWords(kind, item),
    ...(item.foreignAmount !== null && { 'Original amount': foreignText(item, account.currency, precision) }),
    Description: item.description,
    'Booking category': categories.find((category) => category._id.equals(item.bookingCategory))?.name,
    Branch: branches.find((branch) => branch._id.equals(item.branch))?.name,
    'Counts from': dateText(item.date),
    Locked: item.locked ? 'Yes' : 'No',
  };
}

const KEYS = ['form', 'type', 'invoiceDate', 'invoiceNumber', 'description', 'amount', 'foreignAmount', 'rate'];
const isChanged = (before, after) => !before.branch.equals(after.branch) || String(before.bookingCategory) !== String(after.bookingCategory ?? null) || KEYS.some((key) => before[key] !== after[key]);

// The checks of one new or changed item. The company amount of a foreign one is worked out here, never taken from the browser.
export function readItem(item, { kind, books, account, currency, companyCurrency, mine }) {
  const invoice = item.form === 'invoice';
  const name = invoice ? `Invoice ${item.invoiceNumber || 'without a number'}` : lineText(item);
  if (invoice && !item.invoiceNumber) refuse('Enter the invoice number of every opening invoice.');
  if (invoice && !item.invoiceDate) refuse(`${name}: enter the invoice date.`);
  if (invoice && item.invoiceDate > openingDate(books)) refuse(`${name}: the date must be ${dateText(openingDate(books))} or earlier. Later invoices are entered as normal documents.`);
  if (!account.branches.some((id) => id.equals(item.branch))) refuse(`${name}: this branch is not assigned to ${account.title}. Assign it first, or choose another branch.`);
  if (!mine(item.branch)) refuse(`${name}: you can only use your own branches.`);
  const clean = { ...item, ...(!invoice && { invoiceDate: '', invoiceNumber: '' }), foreignAmount: null, rate: null };
  if (account.currency !== companyCurrency) {
    if (!item.foreignAmount || !item.rate) refuse(`${name}: enter the ${account.currency} amount and the exchange rate.`);
    Object.assign(clean, { foreignAmount: item.foreignAmount, rate: item.rate, amount: convert(item.foreignAmount, item.rate, currency.precision) });
  }
  if (!invoice || kind !== 'customer') clean.bookingCategory = null;
  if (!clean.amount) refuse(`${name}: enter an amount above zero.`);
  return clean;
}

// The checks of the whole opening balance together.
function checkTogether(kind, items) {
  const branchOf = (item) => String(item.branch);
  const once = (form, message) => {
    const branches = items.filter((item) => item.form === form).map(branchOf);
    if (new Set(branches).size < branches.length) refuse(message);
  };
  if (items.some((item) => item.form === 'amount') && items.some((item) => item.form !== 'amount')) refuse('Use either one opening amount or a list of invoices, not both. Remove one of them.');
  once('amount', 'Enter one opening amount for each branch.');
  once('unlisted', 'Only one unlisted balance is possible in each branch. Correct the one that is there.');
  const seen = new Set();
  for (const item of items.filter((one) => one.form === 'invoice')) {
    const key = duplicateKey(item);
    if (seen.has(key)) refuse(`${item.type} ${item.invoiceNumber} is in the list twice. Remove one of them, or correct its number.`);
    seen.add(key);
  }
  for (const item of items.filter((one) => one.form === 'unlisted')) {
    const inBranch = items.filter((one) => branchOf(one) === branchOf(item));
    if (inBranch.length < 2) refuse('An unlisted balance is what the list of invoices lacks. Add the invoices first, or use one opening amount.');
    const total = inBranch.reduce((sum, one) => sum + signed(kind, one), 0);
    if (Math.sign(total) !== Math.sign(signed(kind, item))) refuse('The unlisted balance must be on the same side as the total opening balance. Correct it, or remove it.');
  }
}

export async function openingContext(session, request, books, account, kind) {
  return {
    kind, books, account, companyCurrency: request.branch.company.currency,
    currency: await Currency.findOne({ code: account.currency }).session(session),
    mine: (branch) => request.branches.some((one) => one._id.equals(branch)),
  };
}

// Makes the opening items of a party equal to `wanted`. `allow` throws when the user may not create, update, delete, lock or unlock.
// The answer says whether anything changed, and from which date when that is not the opening date.
export async function setPartyOpenings(session, request, books, { party, account, wanted, reason, allow }) {
  const current = await currentOpenings(session, party._id);
  const branches = await Branch.find({ company: books.company }).session(session).lean();
  const context = await openingContext(session, request, books, account, party.kind);
  const { currency, mine } = context;

  const pairs = wanted.map((item) => {
    const before = item._id ? current.find((one) => one._id.equals(item._id)) : null;
    if (item._id && !before) throw new AppError(409, 'Someone else changed this opening balance after you opened it. Reload the page and make your change again.');
    // A foreign item keeps its own company amount, so an amount that the browser worked out is never a change.
    const same = before && !isChanged(before, { ...item, ...(before.foreignAmount !== null && { amount: before.amount }) });
    return { before, isNew: !before, changed: !same, item: same ? { ...before.toObject(), locked: item.locked } : readItem(item, context) };
  });
  const removed = current.filter((one) => !wanted.some((item) => one._id.equals(item._id)));
  const posted = pairs.filter((pair) => pair.changed);
  const locks = pairs.filter(({ before, item }) => (before?.locked ?? false) !== item.locked);
  if (!posted.length && !removed.length && !locks.length) return { changed: false };

  if (posted.some((pair) => pair.isNew)) allow('create');
  if (posted.some((pair) => !pair.isNew)) allow('update');
  if (removed.length) allow('delete');
  if (locks.some(({ item }) => item.locked)) allow('lock');
  if (locks.some(({ item }) => !item.locked)) allow('unlock');
  const stuck = removed.find((one) => one.locked) ?? posted.find(({ before, item }) => before?.locked && item.locked)?.before;
  if (stuck) refuse(`${lineText(stuck)} is locked. Unlock it before you change or delete it.`);
  if (!reason && (removed.length || posted.some((pair) => !pair.isNew) || locks.some(({ item }) => !item.locked))) {
    throw fieldError('reason', 'Write the reason for changing the opening balance. It is kept in the history.');
  }
  if (![...removed, ...[...posted, ...locks].filter((pair) => pair.before).map((pair) => pair.before)].every((one) => mine(one.branch))) refuse('You can only change, lock or unlock the opening balance of your own branches.');
  if (!books.goLive) refuse(NO_GO_LIVE);
  checkTogether(party.kind, pairs.map((pair) => pair.item));

  const categories = await BookingCategory.find().session(session).lean();
  if (posted.some(({ item }) => item.bookingCategory && !categories.some((category) => category._id.equals(item.bookingCategory)))) refuse('Choose a booking category from the list.');
  const describe = (item) => itemText(party.kind, item, branches, account, currency.precision, categories);
  const changes = [
    ...removed.map((document) => ({ document, before: describe(document), after: null })),
    ...pairs.filter((pair) => pair.changed || locks.includes(pair)).map(({ before: old, item, changed }) => {
      const before = old && describe(old);
      const document = old ?? new PartyOpening({ company: books.company, party: party._id, number: nextNumber(books, 'Serial', 'OPN', openingDate(books)) });
      const { _id, ...values } = item;
      document.set(changed ? values : { locked: item.locked });
      return { document, before, changed };
    }),
  ];
  const next = changes.filter((change) => change.changed);
  const old = [];
  for (const document of [...removed, ...posted.filter((pair) => pair.before).map((pair) => pair.before)]) old.push(...await liveEntries(session, document._id));
  for (const { document } of next) document.posting += 1;
  const { saved, date } = await replaceOpenings(session, request, books, account, old, next.map(({ document }) => toPost(party.kind, document, branches)), { reason });

  for (const change of changes) {
    const { document, before } = change;
    if (change.after === null) document.deleted = true;
    else if (change.changed) document.date = date;
    await document.save({ session });
    if (before) await fitAllocations(session, request, books, document._id, reason);
    const entries = saved.filter((entry) => entry.document.equals(document._id)).map((entry) => entry.number);
    await recordChange(session, request, {
      module: `${party.kind === 'customer' ? 'Customer' : 'Supplier'} opening balance`, reference: referenceOf(document), document: document._id, before, after: document.deleted ? null : describe(document), reason,
      ...(!entries.length && { action: document.locked ? 'Locked' : 'Unlocked' }), ...(entries.length && { version: document.posting, entries }),
      branch: branches.find((branch) => branch._id.equals(document.branch)),
    });
  }
  const last = saved.map((entry) => entry.date).sort().at(-1) ?? '';
  return { changed: true, movedTo: last > openingDate(books) ? last : '' };
}

const toPost = (kind, item, branches) => ({
  document: item._id,
  number: item.number,
  version: item.posting,
  branch: branches.find((branch) => branch._id.equals(item.branch)),
  side: isOwedToUs(kind, item.type) ? 'debit' : 'credit',
  amount: item.amount,
  foreignAmount: item.foreignAmount,
  rate: item.rate,
  documentDate: item.invoiceDate || undefined,
  invoiceNumber: item.invoiceNumber,
  description: [lineText(item), item.description].filter(Boolean).join(': '),
});

// Moves every opening item of the company to a new opening date, locked ones too, because no amount changes.
// `books` already holds the new go-live date.
export async function movePartyOpenings(session, request, books, reason) {
  const items = await PartyOpening.find({ company: books.company, deleted: false }).sort('number').session(session);
  const late = items.filter((item) => item.invoiceDate > openingDate(books)).sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate))[0];
  const parties = await Party.find({ _id: { $in: items.map((item) => item.party) } }).session(session);
  if (late) {
    const owner = parties.find((party) => party._id.equals(late.party));
    throw fieldError('goLive', `${late.type} ${late.invoiceNumber} of ${owner.name} is dated ${dateText(late.invoiceDate)}, and opening invoices must be dated before the go-live date. Choose a later date, or correct that invoice first.`);
  }
  const branches = await Branch.find({ company: books.company }).session(session).lean();
  for (const party of parties) {
    const account = await Account.findById(party.account).session(session);
    const { precision } = await Currency.findOne({ code: account.currency }).session(session);
    for (const item of items.filter((one) => one.party.equals(party._id))) {
      const before = itemText(party.kind, item, branches, account, precision);
      item.posting += 1;
      const { saved, date } = await replaceOpenings(session, request, books, account, await liveEntries(session, item._id), [toPost(party.kind, item, branches)], { reason, redate: true });
      item.date = date;
      await item.save({ session });
      await recordChange(session, request, {
        module: `${party.kind === 'customer' ? 'Customer' : 'Supplier'} opening balance`, reference: referenceOf(item), document: item._id, before, after: itemText(party.kind, item, branches, account, precision), reason,
        version: item.posting, entries: saved.map((entry) => entry.number), branch: branches.find((branch) => branch._id.equals(item.branch)),
      });
    }
    // A page that was opened before the move must be loaded again.
    await party.set({ openingChanges: party.openingChanges + 1 }).save({ session });
  }
}
