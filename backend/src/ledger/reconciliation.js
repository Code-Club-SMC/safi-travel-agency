// Compares the ledger that a supplier sent us with ours, document by document, and explains the whole gap. It posts nothing.
import { AppError } from '../lib/errors.js';
import { moneyText, parseAmount } from '../lib/money.js';
import { readDate } from '../lib/validate.js';
import { Account } from '../models/Account.js';
import { Currency } from '../models/lists.js';
import { net } from './balances.js';
import { groupBy, isBroughtForward, linesOf, total } from './partyReports.js';

const [OPENING, CLOSING, DIFFERENT] = ['Opening balance', 'Closing balance', 'Dated differently'];
const clean = (text) => String(text ?? '').trim().toUpperCase();
const foreignNet = (line) => (line.debit ? 1 : -1) * (line.foreignAmount ?? 0);

// Our ledger of one party as such a file: an opening row, one row for each entry, and a closing row.
// The balances always follow the adjustment dates, so by invoice date one more row says what is in the period by one date only.
export async function reconciliationFile(books, party, { branches, from, to, dateType, currency }) {
  const account = await Account.findById(party.account).select('currency').lean();
  const isForeign = currency === 'Company' && account.currency !== (await Account.findById(books.accounts.customer).select('currency').lean()).currency;
  const value = isForeign ? foreignNet : net;
  const { precision } = isForeign ? await Currency.findOne({ code: account.currency }).select('precision').lean() : { precision: 2 };
  const byDocument = dateType === 'Invoice date';
  const posted = await linesOf(books, [party.account], { branches, to, currency });
  const listed = (byDocument ? await linesOf(books, [party.account], { branches, from, to, currency, dates: 'documentDate' }) : posted.filter((line) => line.date >= from)).filter((line) => line.kind !== 'opening');
  const dayOf = (line) => (byDocument ? line.documentDate : line.date);
  const [opening, closing] = [total(posted.filter((line) => isBroughtForward(line, from)), value), total(posted, value)];
  const different = closing - opening - total(listed, value);
  const side = (balance) => ({ debit: Math.max(0, balance), credit: Math.max(0, -balance) });
  return {
    currency: isForeign ? account.currency : '', precision,
    opening: { _id: 'opening', date: from, number: OPENING, ...side(opening) },
    rows: listed.map((line) => ({ _id: `${line._id}-${line.index}`, date: dayOf(line), number: line.documentNumber, reference: line.reference || line.chequeNumber || line.invoiceNumber, description: line.description, ...side(value(line)) })),
    different: different ? [{ _id: 'different', date: to, number: DIFFERENT, description: 'In the period by one date but not the other', ...side(different) }] : [],
    closing: { _id: 'closing', date: to, number: CLOSING, ...side(closing) },
  };
}

// The rows of the file as { date, number, description, amount }, where the amount is what we owe them.
function readFile(rows, precision) {
  const problems = [];
  const read = rows.map((row, index) => {
    const where = `Row ${index + 2} of the file`;
    const [debit, credit] = [row.debit, row.credit].map((text) => (clean(text) ? parseAmount(text, precision) : 0));
    const name = clean(row.number || row.description);
    const special = [OPENING, CLOSING].find((one) => clean(one) === name);
    const date = readDate(row.date);
    if (debit === null || credit === null) problems.push(`${where}: the amounts must be numbers like 1,500.50.`);
    if (!date && !special) problems.push(`${where}: the date must look like 2027-07-05 or 05/07/2027.`);
    return { special, date, number: String(row.number ?? '').trim(), description: String(row.description ?? '').trim(), amount: debit - credit };
  });
  for (const special of [OPENING, CLOSING]) if (read.filter((row) => row.special === special).length !== 1) problems.push(`The file needs one row with "${special}" as its number.`);
  if (problems.length) throw new AppError(422, problems.slice(0, 5).join(' '));
  return { opening: read.find((row) => row.special === OPENING).amount, closing: read.find((row) => row.special === CLOSING).amount, rows: read.filter((row) => !row.special) };
}

const STATUSES = ['Matched', 'Different', 'Only in ours', 'Only in theirs'];
export async function compareWithFile(books, supplier, { rows, ...input }) {
  const ours = await reconciliationFile(books, supplier, { ...input, dateType: 'Invoice date' });
  const file = readFile(rows, ours.precision);
  const owed = (row) => row.credit - row.debit; // on our side a credit is what we owe them
  const oneEach = (list, keyOf) => [...groupBy(list, keyOf).values()].map((own) => ({ ...own[0], amount: total(own, (row) => row.amount) })).filter((row) => row.amount);
  // One net amount for each document, so a correction with its reversal counts as one.
  const mine = oneEach(ours.rows.map((row) => ({ ...row, amount: owed(row) })), (row) => clean(row.number));
  const theirs = oneEach(file.rows.map((row, index) => ({ ...row, index })), (row) => clean(row.number) || `row ${row.index}`);

  const left = new Set(mine);
  const take = (test) => { const found = [...left].find(test); left.delete(found); return found; };
  const pairs = theirs.map((their) => ({ their, own: clean(their.number) ? take((row) => [row.number, row.reference].some((number) => clean(number) === clean(their.number))) : undefined }));
  // Rows without a number, or with one that we never noted, match one to one on the same date and amount when they have no number.
  for (const pair of pairs) if (!pair.own && !clean(pair.their.number)) pair.own = take((row) => row.date === pair.their.date && row.amount === pair.their.amount);

  const all = [
    ...pairs.map(({ own, their }) => ({ own, their, status: !own ? 'Only in theirs' : own.date === their.date && own.amount === their.amount ? 'Matched' : 'Different' })),
    ...[...left].map((own) => ({ own, status: 'Only in ours' })),
  ].map(({ own, their, status }, index) => ({
    _id: String(index), status, date: own?.date ?? '', number: own?.number ?? '', theirDate: their?.date ?? '', theirNumber: their?.number ?? '', description: own?.description || their?.description,
    ours: own?.amount ?? 0, theirs: their?.amount ?? 0, difference: (own?.amount ?? 0) - (their?.amount ?? 0),
  }));
  const sum = (list, key) => total(list, (row) => row[key]);
  const sections = STATUSES.map((status) => {
    const own = all.filter((row) => row.status === status).sort((a, b) => (a.date || a.theirDate).localeCompare(b.date || b.theirDate));
    return { key: status, title: `${status}: ${own.length}`, table: 'documents', rows: own, footer: [{ _id: `${status}-total`, bold: true, isTotal: true, description: 'Total', ours: sum(own, 'ours'), theirs: sum(own, 'theirs'), difference: sum(own, 'difference') }] };
  });

  const [ourOpening, ourClosing] = [owed(ours.opening), owed(ours.closing)];
  const gap = ourClosing - file.closing;
  const different = sum(ours.different.map((row) => ({ amount: owed(row) })), 'amount');
  const differenceOf = (status) => sum(all.filter((row) => row.status === status), 'difference');
  const explained = ourOpening - file.opening + different + STATUSES.reduce((so, status) => so + differenceOf(status), 0);
  const line = (label, ourAmount, theirAmount, difference, more) => ({ _id: label, label, ours: ourAmount, theirs: theirAmount, difference, ...more });
  const fileGap = file.closing - file.opening - sum(file.rows, 'amount');
  return {
    subtitle: `${supplier.name} (${supplier.code})`,
    note: `Amounts are what we owe them${ours.currency ? `, in ${ours.currency}` : ''}, by document date.`,
    error: gap === explained ? '' : `${moneyText(gap - explained, ours.precision)} of the gap is not explained.${fileGap ? ' The rows of the file do not add up to its own closing balance, so ask the supplier for a corrected file.' : ''}`,
    precision: ours.precision,
    sections: [
      ...sections.filter((one) => one.rows.length),
      {
        key: 'proof', title: 'What explains the gap', table: 'proof',
        rows: [line('Opening balance', ourOpening, file.opening, ourOpening - file.opening), ...STATUSES.slice(1).map((status) => line(status, null, null, differenceOf(status))), ...(different ? [line('Dated differently: in the period by one date but not the other', different, null, different)] : [])],
        footer: [line('Closing balance', ourClosing, file.closing, gap, { bold: true })],
      },
    ],
  };
}
