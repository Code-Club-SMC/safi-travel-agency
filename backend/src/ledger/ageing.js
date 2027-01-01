// How old the open documents are, as at the end of a day. Section 10 of ACCOUNTING.md has the rules.
// `due` is above zero for what this kind of party is billed: what a customer owes us, or what we owe a supplier.
// Whatever stands on the other side, such as money on account, is never spread: it is "Unadjusted".
import { showIn, share } from '../lib/money.js';
import { activeAllocations, openItems } from './allocations.js';
import { ledgerLines, net } from './balances.js';
import { groupBy, total } from './partyReports.js';
import { withVoucherDetails } from './reports.js';

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / (24 * 60 * 60 * 1000));
const billedSide = (parties) => (parties[0]?.kind === 'supplier' ? 'credit' : 'debit');
const RATE = { Branch: 'branchRate', GOC: 'groupRate' };

// The open items of each party, by account. In another currency each document is shown at its own rate.
async function openByParty(parties, { branches, to, currency }) {
  const items = await openItems({ accounts: parties.map((party) => party.account), branches, to });
  const side = billedSide(parties);
  const rate = RATE[currency];
  return groupBy(items.map((item) => {
    const amount = rate ? showIn(item.openCompany, item[rate]) : item.openCompany;
    return { ...item, due: item.side === side ? amount : -amount, days: daysBetween(item.documentDate, to) };
  }), (item) => String(item.account));
}
// In another currency a document and what settled it can have different rates. The ledger then keeps a small balance that
// belongs to no open document. Each party's balance comes from the ledger, and `rounding` is that part of it.
async function balancesOf(parties, { branches, to, currency }, own) {
  if (!RATE[currency] || !parties.length) return (party, items) => ({ rounding: 0, balance: sum(items) });
  const sign = billedSide(parties) === 'debit' ? 1 : -1;
  const lines = groupBy(await ledgerLines({ company: parties[0].company, branches, accounts: parties.map((party) => party.account), to, currency }), (line) => String(line.account));
  for (const [account, list] of lines) if (!own.has(account) && total(list, net)) own.set(account, []);
  return (party, items) => { const balance = sign * total(lines.get(String(party.account)) ?? [], net); return { rounding: balance - sum(items), balance }; };
}
const base = ({ _id, kind, code, name }) => ({ _id, code, name, party: { kind, _id } });
const sum = (items) => total(items, (item) => item.due);
const billed = (items) => items.filter((item) => item.due > 0);
const unadjusted = (items) => items.filter((item) => item.due < 0);

// ---------- One column for each age: `steps` are the most days of each, and the last column is for older ones ----------
export async function ageing(parties, input, steps) {
  const own = await openByParty(parties, input);
  const balanceOf = await balancesOf(parties, input, own);
  const rows = parties.filter((party) => own.has(String(party.account))).map((party) => {
    const items = own.get(String(party.account));
    const ages = groupBy(billed(items), (item) => { const step = steps.findIndex((most) => item.days <= most); return step < 0 ? steps.length : step; });
    return { ...base(party), ages: Array.from({ length: steps.length + 1 }, (_, step) => sum(ages.get(step) ?? [])), due: sum(billed(items)), unadjusted: sum(unadjusted(items)), ...balanceOf(party, items) };
  });
  const footer = { _id: 'total', bold: true, name: 'Total', ages: Array.from({ length: steps.length + 1 }, (_, step) => total(rows, (row) => row.ages[step])) };
  for (const key of ['due', 'unadjusted', 'rounding', 'balance']) footer[key] = total(rows, (row) => row[key]);
  return { rows, footer: rows.length ? [footer] : [] };
}

// ---------- The periods that the user typed ----------
export async function periodicOutstanding(parties, { periods, ...input }) {
  const scope = { ...input, to: periods.at(-1).to };
  const own = await openByParty(parties, scope);
  const balanceOf = await balancesOf(parties, scope, own);
  const inPeriod = (item, period) => item.documentDate >= period.from && item.documentDate <= period.to;
  const isOlder = (item) => item.documentDate < periods[0].from;
  const rows = parties.filter((party) => own.has(String(party.account))).map((party) => {
    const items = own.get(String(party.account));
    const later = items.filter((item) => !isOlder(item));
    const { rounding, balance } = balanceOf(party, items);
    return {
      ...base(party),
      openingDebit: sum(billed(items).filter(isOlder)), openingCredit: -sum(unadjusted(items).filter(isOlder)),
      periods: periods.map((period) => sum(billed(later).filter((item) => inPeriod(item, period)))),
      outside: sum(billed(later).filter((item) => !periods.some((period) => inPeriod(item, period)))),
      unadjusted: sum(unadjusted(later)), rounding, total: balance,
    };
  });
  const totalOf = (list) => ({
    ...Object.fromEntries(['openingDebit', 'openingCredit', 'outside', 'unadjusted', 'rounding', 'total'].map((key) => [key, total(list, (row) => row[key])])), periods: periods.map((_, index) => total(list, (row) => row.periods[index])),
  });
  const [debtors, creditors] = [rows.filter((row) => row.total > 0), rows.filter((row) => row.total < 0)];
  return {
    periods, rows,
    footer: rows.length ? [
      { _id: 'total', bold: true, name: 'Total', ...totalOf(rows) },
      { _id: 'credit', bold: true, name: 'Credit total', periods: [], total: totalOf(creditors).total },
      { _id: 'debit', bold: true, name: 'Debit total', periods: [], total: totalOf(debtors).total },
    ] : [],
  };
}

// ---------- Each invoice, and what settled it ----------
const SETTLED = ['original', 'refund', 'money', 'adjustment', 'balance'];
export async function invoiceAgeing(parties, { branches, from, to, showZero }) {
  const accounts = parties.map((party) => party.account);
  const side = billedSide(parties);
  // What settles a document may be in a branch that the user does not report on, so all of them are read.
  const everything = await openItems({ accounts, to, settled: true });
  const allocations = await activeAllocations({ account: { $in: accounts } }, to).lean();
  const keyOf = (account, { document, branch }) => `${account} ${document} ${branch}`;
  const kinds = new Map(everything.map((item) => [item.key, item.kind]));
  const settledBy = groupBy(allocations, (one) => keyOf(one.account, one[side]));

  const wanted = everything.filter((item) => branches.some((branch) => branch.equals(item.branch)));
  const items = groupBy(await withVoucherDetails(wanted), (item) => String(item.account));
  return parties.flatMap((party) => {
    const own = items.get(String(party.account)) ?? [];
    const rows = own.filter((item) => item.side === side && (item.openCompany || (showZero && item.documentDate >= from))).map((item) => {
      const row = { _id: item.key, date: item.documentDate, number: item.number, document: item.document, kind: item.kind, type: item.typeName, party: { kind: party.kind, _id: party._id }, description: [item.invoiceNumber, item.description].filter(Boolean).join(', '), original: item.originalCompany, refund: 0, money: 0, adjustment: 0, balance: item.openCompany, days: daysBetween(item.documentDate, to) };
      for (const one of settledBy.get(item.key) ?? []) {
        const amount = one[side].amount;
        const discount = one.adjustment ? share(amount, one.adjustment, one.amount) : 0; // a discount or tax is not money
        const kind = kinds.get(keyOf(one.account, one[side === 'debit' ? 'credit' : 'debit']));
        row[{ refund: 'refund', receipt: 'money' }[kind] ?? 'adjustment'] += amount - discount;
        row.adjustment += discount;
      }
      return row;
    });
    const vouchers = own.filter((item) => item.side !== side && item.openCompany).map((item) => ({
      _id: item.key, date: item.documentDate, number: item.number, document: item.document, kind: item.kind, type: item.typeName, party: { kind: party.kind, _id: party._id }, reference: item.reference || item.chequeNumber || item.invoiceNumber, description: item.description, debit: 0, credit: 0, [item.side]: item.openCompany,
    }));
    if (!rows.length && !vouchers.length) return [];
    const title = `${party.name} (${party.code})`;
    const final = total(rows, (row) => row.balance) - total(vouchers, (row) => row.debit + row.credit);
    const finalLabel = party.kind === 'supplier' ? 'Final amount payable' : 'Final receivable';
    const isOwed = final > 0;
    const finalRow = { _id: 'final', bold: true, isTotal: true, description: finalLabel, balance: final, debit: 0, credit: 0, [isOwed ? side : side === 'debit' ? 'credit' : 'debit']: Math.abs(final) };
    const invoices = { key: `${party._id}-invoices`, title, table: 'invoices', rows, footer: [{ _id: 'total', bold: true, isTotal: true, description: 'Total', ...Object.fromEntries(SETTLED.map((key) => [key, total(rows, (row) => row[key])])) }] };
    if (!vouchers.length) return [{ ...invoices, footer: [...invoices.footer, finalRow] }];
    return [
      ...(rows.length ? [invoices] : []),
      {
        key: `${party._id}-vouchers`, title: `${title}, un-adjusted vouchers`, table: 'vouchers', rows: vouchers,
        footer: [{ _id: 'total', bold: true, isTotal: true, description: 'Total', debit: total(vouchers, (row) => row.debit), credit: total(vouchers, (row) => row.credit) }, finalRow],
      },
    ];
  });
}
