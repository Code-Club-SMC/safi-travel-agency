// What each customer or supplier owes, in the seven shapes that the position reports have. Sections 5 and 10 of ACCOUNTING.md.
// Amounts are debits less credits: above zero they owe us, and below zero we owe them.
import { today } from '../lib/dates.js';
import { ledgerLines, net, sides } from './balances.js';
import { balancesByBranch } from './partyBalance.js';
import { groupBy, isBroughtForward, partOf, total } from './partyReports.js';

export const NO_OFFICER = 'No sales officer';
const sumOf = (rows, keys) => Object.fromEntries(keys.map((key) => [key, total(rows, (row) => row[key] ?? 0)]));

// Every party with its lines up to the To date, each with its `amount` and its `part` of the report.
// By invoice date the documents of the period are chosen by that date, but a balance always follows the adjustment dates.
// So a document that is in the period by one date only is also in the part "different", and the lines add up to the ledger.
// shortcut: reads every line of these parties, group them in the database when there are more than about 200,000
async function movements(books, parties, { branches, from, to, currency, dateType }) {
  const scope = { company: books.company, branches, accounts: parties.map((party) => party.account), to, currency };
  const lines = await ledgerLines(scope);
  const byDocument = dateType === 'Invoice date';
  if (byDocument) lines.push(...(await ledgerLines({ ...scope, from, dates: 'documentDate' })).filter((line) => line.date > to));
  const partsOf = (line) => {
    const amount = net(line);
    if (!byDocument) return [{ ...line, amount, part: isBroughtForward(line, from) ? 'opening' : partOf(line) }];
    const [isListed, isPosted] = [line.kind !== 'opening' && line.documentDate >= from && line.documentDate <= to, !isBroughtForward(line, from) && line.date <= to];
    return [
      ...(line.date <= to && isBroughtForward(line, from) ? [{ ...line, amount, part: 'opening' }] : []),
      ...(isListed ? [{ ...line, amount, part: partOf(line) }] : []),
      ...(isListed === isPosted ? [] : [{ ...line, amount: isPosted ? amount : -amount, part: 'different' }]),
    ];
  };
  const byAccount = groupBy(lines, (line) => String(line.account));
  return parties.map((party) => ({ party, lines: (byAccount.get(String(party.account)) ?? []).flatMap(partsOf) }));
}
const sumOfPart = (lines, part) => total(lines.filter((line) => line.part === part), (line) => line.amount);
const base = ({ _id, kind, code, name, phone1 }) => ({ _id, code, name, phone: phone1, party: { kind, _id } });
const codesOf = (lines, branchCodes) => [...new Set(lines.map((line) => branchCodes.get(String(line.branch))))].filter(Boolean).sort().join(', ');

// How much of the credit limit is left. It always counts the whole balance of the customer, in every branch and from the opening on.
async function limitsOf(books, parties, to) {
  const balances = await balancesByBranch(parties.map((party) => party.account), { company: books.company, date: { $lte: to } });
  return ({ account, creditLimit }) => ({ creditLimit, limitLeft: creditLimit === null ? null : creditLimit - total(balances.filter((row) => row.account.equals(account)), (row) => row.balance) });
}

// ---------- Position, by category, and of suppliers ----------
export async function position(books, parties, input, branchCodes) {
  const { includeOpening, showZero, debitBalance, creditBalance, highestOutstanding, currency } = input;
  const limits = currency === 'Company' ? await limitsOf(books, parties, input.to) : () => ({});
  const rows = (await movements(books, parties, input)).map(({ party, lines }) => {
    const counted = includeOpening ? lines : lines.filter((line) => line.part !== 'opening');
    const balance = total(counted, (line) => line.amount);
    const different = sumOfPart(counted, 'different');
    return { ...base(party), type: party.customerType?.name ?? 'No customer type', branchCode: codesOf(counted, branchCodes), listed: balance - different, different, balance, ...sides(balance), ...limits(party) };
  }).filter(({ balance }) => (balance ? debitBalance === creditBalance || (balance > 0) === debitBalance : showZero));
  if (highestOutstanding) rows.sort((a, b) => b.balance - a.balance);
  return rows;
}
const footerOf = (rows, keys, label = 'Total') => (rows.length ? [{ _id: 'total', bold: true, name: label, ...sumOf(rows, keys) }] : []);
export const POSITION = ['listed', 'different', 'debit', 'credit'];
export const positionTotals = (rows) => footerOf(rows, POSITION);

// Rows under a heading for each group, with a total of each. A group called `last` comes last.
export function inGroups(rows, nameOf, keys, last, totalOf = (list) => sumOf(list, keys)) {
  const groups = groupBy(rows, nameOf);
  const names = [...groups.keys()].sort((a, b) => (a === last) - (b === last) || a.localeCompare(b));
  return names.flatMap((name) => [
    { _id: `group-${name}`, heading: name }, ...groups.get(name), { _id: `total-${name}`, bold: true, name: `Total: ${name}`, ...totalOf(groups.get(name)) },
  ]);
}

// ---------- Detail ----------
const DETAIL = ['openingDebit', 'openingCredit', 'ticketSale', 'ticketRefund', 'tourSale', 'tourRefund', 'receipt', 'payment', 'journalDebit', 'journalCredit', 'closingDebit', 'closingCredit'];
export async function positionDetail(books, parties, input, branchCodes) {
  const rows = (await movements(books, parties, input)).filter(({ lines }) => lines.length).map(({ party, lines }) => {
    const sign = party.kind === 'supplier' ? -1 : 1; // a sale of a supplier is what we owe
    const sum = (part, belongs = () => true) => total(lines.filter((line) => line.part === part && belongs(line)), (line) => line.amount);
    const isTicket = (line) => line.service === 'Ticket';
    const isTour = (line) => !isTicket(line);
    const [opening, closing] = [sides(sum('opening')), sides(total(lines, (line) => line.amount))];
    const journals = lines.filter((line) => line.part === 'journal');
    return {
      ...base(party), branchCode: codesOf(lines, branchCodes),
      openingDebit: opening.debit, openingCredit: opening.credit,
      ticketSale: sign * sum('sale', isTicket), ticketRefund: -sign * sum('refund', isTicket), tourSale: sign * sum('sale', isTour), tourRefund: -sign * sum('refund', isTour),
      receipt: -sum('receipt'), payment: sum('payment'), // money in and money out, for both kinds of party
      journalDebit: total(journals, (line) => line.debit), journalCredit: total(journals, (line) => line.credit),
      closingDebit: closing.debit, closingCredit: closing.credit,
    };
  }).filter((row) => DETAIL.some((key) => row[key]));
  return { rows, footer: footerOf(rows, DETAIL) };
}

// ---------- Full position ----------
export async function fullPosition(books, parties, input) {
  const limits = await limitsOf(books, parties, input.to);
  const rows = (await movements(books, parties, input)).filter(({ lines }) => lines.length).map(({ party, lines }) => {
    const opening = total(lines.filter((line) => line.part === 'opening'), (line) => line.amount);
    const closing = total(lines, (line) => line.amount);
    return { ...base(party), type: party.customerType?.name ?? '', opening, activity: closing - opening, closing, ...limits(party) };
  });
  return { rows, footer: footerOf(rows, ['opening', 'activity', 'closing']) };
}

// ---------- By sales officer: what each customer owed before the period, what was posted in it, and what is owed after it ----------
const nameOfOfficer = (officers, id) => officers.find((officer) => officer._id.equals(id))?.name ?? NO_OFFICER;
const BY_OFFICER = ['openingDebit', 'openingCredit', 'activityDebit', 'activityCredit', 'different', 'closingDebit', 'closingCredit'];
export async function positionByOfficer(books, customers, officers, input) {
  const rows = (await movements(books, customers, input)).map(({ party, lines }) => {
    const opening = sides(input.includeOpening ? sumOfPart(lines, 'opening') : 0);
    const activity = lines.filter((line) => !['opening', 'different'].includes(line.part));
    const different = sumOfPart(lines, 'different');
    const closing = sides(net(opening) + total(activity, (line) => line.amount) + different);
    return {
      ...base(party), officer: nameOfOfficer(officers, party.officer), openingDebit: opening.debit, openingCredit: opening.credit,
      activityDebit: total(activity, (line) => line.debit), activityCredit: total(activity, (line) => line.credit), different, closingDebit: closing.debit, closingCredit: closing.credit,
    };
  }).filter((row) => input.showZero || BY_OFFICER.some((key) => row[key]));
  return { rows: inGroups(rows, (row) => row.officer, BY_OFFICER, NO_OFFICER), footer: footerOf(rows, BY_OFFICER, 'Grand total') };
}
export async function positionDetailByOfficer(books, customers, officers, input, branchCodes) {
  const { rows, footer } = await positionDetail(books, customers, input, branchCodes);
  const officerOf = new Map(customers.map((customer) => [String(customer._id), nameOfOfficer(officers, customer.officer)]));
  return { rows: inGroups(rows, (row) => officerOf.get(String(row._id)), DETAIL, NO_OFFICER), footer: footer.map((row) => ({ ...row, name: 'Grand total' })) };
}

// ---------- By month: the balance at the end of each month ----------
export async function positionByMonth(books, parties, { year, branches, currency }) {
  const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);
  const past = months.filter((month) => month <= today().slice(0, 7));
  const rows = (await movements(books, parties, { branches, from: '', to: `${year}-12-31`, currency })).map(({ party, lines }) => ({
    ...base(party), months: past.map((month) => total(lines.filter((line) => line.date.slice(0, 7) <= month), (line) => line.amount)),
  })).filter((row) => row.months.some(Boolean));
  return { rows, footer: rows.length ? [{ _id: 'total', bold: true, name: 'Total', months: past.map((_, index) => total(rows, (row) => row.months[index])) }] : [] };
}

// ---------- Exposure ----------
const EXPOSURE = ['opening', 'receipts', 'netOpening', 'activity', 'different', 'closing'];
export async function exposure(books, customers, officers, input) {
  const { includeOpening, onlyActivity, onlyReceipts, onlyClosing, highestOutstanding } = input;
  const rows = (await movements(books, customers, input)).map(({ party, lines }) => {
    const opening = includeOpening ? total(lines.filter((line) => line.part === 'opening'), (line) => line.amount) : 0;
    const receipts = -total(lines.filter((line) => line.part === 'receipt'), (line) => line.amount);
    const different = sumOfPart(lines, 'different');
    const activity = total(lines.filter((line) => !['opening', 'receipt', 'different'].includes(line.part)), (line) => line.amount);
    return { ...base(party), officer: nameOfOfficer(officers, party.officer), opening, receipts, netOpening: opening - receipts, activity, different, closing: opening - receipts + activity + different };
  }).filter((row) => {
    if (!onlyActivity && !onlyReceipts && !onlyClosing) return EXPOSURE.some((key) => row[key]);
    return (onlyActivity && row.activity) || (onlyReceipts && row.receipts) || (onlyClosing && row.closing);
  });
  if (highestOutstanding) rows.sort((a, b) => b.closing - a.closing);
  return { rows: inGroups(rows, (row) => row.officer, EXPOSURE, NO_OFFICER), footer: footerOf(rows, EXPOSURE, 'Grand total') };
}
