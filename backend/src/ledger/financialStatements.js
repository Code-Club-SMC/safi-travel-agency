// The financial statements: income statement, balance sheets, financial position, and cash in and out.
// Section 10 of ACCOUNTING.md has their formulas.
import { dateText } from '../lib/dates.js';
import { moneyText } from '../lib/money.js';
import { Account, ACCOUNT_TYPES } from '../models/Account.js';
import { Receipt } from '../models/Receipt.js';
import { accountBalances, ledgerLines, net, restartsEachYear, sides, yearsOf } from './balances.js';
import { groupBy, total } from './partyReports.js';
import { moneyControls } from './posting.js';
import { monthsFrom, trialBalance } from './reports.js';

const EARLIER = 'Earlier years\' profit (calculated)';
const hiddenNote = (hidden) => (hidden.length ? `Hidden on the Financial report setup page: ${hidden.join(', ')}. The totals still include them.` : '');

// ---------- Balance sheet ----------
// The accounts of the balance sheet on one day, in groups: the control accounts directly under each top heading.
// Both balance sheets, the closing of a period and the nightly check use it. Every amount is above zero on its own side.
export async function balanceSheetFigures(books, { branches, to }) {
  const { controls, rows, earlier } = await accountBalances({ company: books.company, branches, from: to, to });
  const byId = new Map(controls.map((control) => [String(control._id), control]));
  const isUnder = (account, key) => account._id.equals(books.accounts[key]) || account.path.some((id) => id.equals(books.accounts[key]));

  const sheet = {};
  for (const [side, type, sign] of [['assets', 'Assets', 1], ['liabilities', 'Liability', -1], ['capital', 'Capital', -1]]) {
    const [top] = controls.filter((control) => control.type === type && !control.path.length);
    const groups = controls.filter((control) => control.type === type && control.path.length === 1).map((control) => ({ _id: String(control._id), title: control.title, rows: [], moved: [], total: 0 }));
    // An account directly under the top heading has no group of its own.
    sheet[side] = { type, sign, groups: [...groups, { _id: `other-${side}`, title: `Other ${top.title}`, isOther: true, rows: [], moved: [], total: 0 }] };
  }
  const groupOf = (side, account) => sheet[side].groups.find((group) => group._id === String(account.path[1] ?? account._id)) ?? sheet[side].groups.at(-1);
  const put = (side, group, list, row, balance) => {
    const amount = sheet[side].sign * balance || 0;
    group[list].push({ ...row, amount });
    group.total += amount;
  };

  // Money that customers paid too much is owed to them, and an advance to a supplier is owed to us, so these change side.
  const holding = (side, key) => groupOf(side, byId.get(String(books.accounts[key])));
  const [currentAssets, shortTerm] = [holding('assets', 'currentAssets'), holding('liabilities', 'shortTermLiabilities')];
  let [settlement, netIncome] = [0, 0];
  for (const { account, closing } of rows) {
    const row = { account, code: account.code, title: account.title };
    if (restartsEachYear(account)) netIncome -= closing;
    else if (isUnder(account, 'branchSettlement')) settlement += closing;
    else if (account.type === 'Assets' && closing < 0 && !isUnder(account, 'fixedAssets')) put('liabilities', shortTerm, 'moved', row, closing);
    else if (account.type === 'Liability' && closing > 0) put('assets', currentAssets, 'moved', row, closing);
    else {
      const side = { Assets: 'assets', Liability: 'liabilities', Capital: 'capital' }[account.type];
      put(side, groupOf(side, account), 'rows', row, closing);
    }
  }
  // What the branches owe each other is one line: for the whole company it is zero.
  if (settlement) {
    const { code, title } = byId.get(String(books.accounts.branchSettlement));
    const row = { _id: 'settlement', code, title };
    if (settlement > 0) put('assets', currentAssets, 'rows', row, settlement); else put('liabilities', shortTerm, 'rows', row, settlement);
  }
  const equity = rows.find((row) => row.account._id.equals(books.accounts.openingEquity)).account;
  if (earlier.closing) put('capital', groupOf('capital', equity), 'rows', { _id: 'earlier', code: '', title: EARLIER }, earlier.closing);

  const totalOf = (side) => total(sheet[side].groups, (group) => group.total);
  const totals = { assets: totalOf('assets'), liabilities: totalOf('liabilities'), capital: totalOf('capital') + netIncome };

  // Moved rows stand under the control account that they came from. A note shows how it still agrees with the trial balance.
  const notes = [];
  for (const [side, words] of [['liabilities', 'We owe'], ['assets', 'They owe us']]) {
    for (const group of sheet[side].groups) {
      group.moved = [...groupBy(group.moved, (row) => String(row.account.parent))].map(([id, moved]) => {
        const control = byId.get(id);
        const own = rows.filter(({ account }) => account.path.some((one) => one.equals(control._id)));
        const isDebit = control.type === 'Assets';
        const [stay, left] = [own.filter(({ closing }) => (isDebit ? closing > 0 : closing < 0)), own.filter(({ closing }) => (isDebit ? closing < 0 : closing > 0))].map((list) => Math.abs(total(list, (row) => row.closing)));
        const balance = total(own, (row) => row.closing);
        notes.push(`${control.title} on the trial balance: ${moneyText(stay)} less ${moneyText(left)} = ${moneyText(Math.abs(balance))}${balance ? ` ${balance > 0 ? 'debit' : 'credit'}` : ''}.`);
        return { _id: `moved-${id}`, title: `${words}: ${control.title}`, rows: moved };
      });
    }
  }
  return { ...sheet, balances: rows, netIncome, totals, difference: totals.assets - totals.liabilities - totals.capital, notes };
}

const sheetError = ({ difference, totals }) => (difference
  ? `This balance sheet does not balance: assets ${moneyText(totals.assets)}, liabilities and capital ${moneyText(totals.liabilities + totals.capital)}. The difference is ${moneyText(Math.abs(difference))}. Tell your accountant.` : '');
const totalRow = (title, amount) => ({ _id: `total ${title}`, bold: true, title, amount });

export async function balanceSheet(books, input) {
  const sheet = await balanceSheetFigures(books, input);
  const hidden = books.hiddenHeadings.filter((type) => ['Assets', 'Liability', 'Capital'].includes(type));
  const table = (key, title) => {
    const { groups, type } = sheet[key];
    const listed = (row) => ({ _id: row.account?._id ?? row._id, code: row.code, title: row.title, amount: row.amount, level: 1 });
    const shown = groups.flatMap((group) => {
      const own = group.rows.filter((row) => row.amount || input.showZero);
      if (!own.length && !group.moved.length) return [];
      return [
        { _id: group._id, heading: group.title }, ...own.map(listed),
        ...group.moved.flatMap((part) => [{ _id: part._id, bold: true, title: part.title, amount: null }, ...part.rows.map(listed)]),
        { ...totalRow(`Total ${group.title}`, group.total), _id: `total-${group._id}` },
      ];
    });
    return { key, title, rows: hidden.includes(type) ? [] : shown };
  };
  const { assets, liabilities, capital } = sheet.totals;
  const equity = table('capital', 'Capital');
  if (!hidden.includes('Capital')) equity.rows.push({ _id: 'net-income', bold: true, title: 'Net income', amount: sheet.netIncome });
  return {
    subtitle: `As at ${dateText(input.to)}`, error: sheetError(sheet), note: [...sheet.notes, hiddenNote(hidden)].filter(Boolean).join(' '),
    sections: [
      { ...table('assets', 'Assets'), footer: [totalRow('Total assets', assets)] },
      { ...table('liabilities', 'Liabilities'), footer: [totalRow('Total liabilities', liabilities)] },
      { ...equity, footer: [totalRow('Total capital', capital), totalRow('Total liabilities and capital', liabilities + capital)] },
    ],
  };
}

// The same figures without the accounts, on two sides.
export async function balanceSheetSummary(books, input) {
  const sheet = await balanceSheetFigures(books, input);
  const { assets, liabilities, capital } = sheet.totals;
  const groups = (side) => sheet[side].groups.filter((group) => !group.isOther || group.total).map((group) => ({ _id: group._id, title: group.title, amount: group.total }));
  return {
    subtitle: `As at ${dateText(input.to)}`, error: sheetError(sheet), note: '',
    sections: [
      {
        key: 'funding', title: 'Share capital and reserves',
        rows: [
          { _id: 'capital', heading: 'Capital' }, ...groups('capital'), { _id: 'profit', title: 'Profit to date', amount: sheet.netIncome }, totalRow('Total capital', capital),
          { _id: 'liabilities', heading: 'Liabilities' }, ...groups('liabilities'), totalRow('Total liabilities', liabilities),
        ],
        footer: [totalRow('Total capital and liabilities', capital + liabilities)],
      },
      { key: 'assets', title: 'Assets', rows: groups('assets'), footer: [totalRow('Total assets', assets)] },
    ],
  };
}

// ---------- Income and expenses ----------
// What was posted to the income and expense accounts. The yearly restart is calculated, never posted, so it is not in here.
// Income is above zero as a credit, so the cost of sales is a minus. Expenses are above zero as a debit.
async function profitLines(books, { branches, from, to, currency, dates }) {
  const accounts = await Account.find({ company: books.company, isControl: false, type: { $in: ['Income', 'Expense'] } }).sort('code').lean();
  const typeOf = new Map(accounts.map((account) => [String(account._id), account.type]));
  const lines = (await ledgerLines({ company: books.company, branches, accounts: accounts.map((account) => account._id), from, to, currency, dates }))
    .map((line) => { const type = typeOf.get(String(line.account)); return { ...line, type, amount: (type === 'Income' ? -1 : 1) * net(line) }; });
  return { accounts, lines };
}
const profitIn = (lines) => total(lines, (line) => (line.type === 'Income' ? line.amount : -line.amount));
export const profitOf = async (books, input) => profitIn((await profitLines(books, input)).lines);

async function profitNotes(books, input, dates) {
  return [
    dates === 'documentDate' && `Listed by invoice date. By adjustment date, as in the ledger, the profit is ${moneyText(await profitOf(books, input))}.`,
    yearsOf(input.from, input.to).newYears.length && 'This period covers more than one accounting year. The trial balance starts income and expenses again on 1 July.',
  ].filter(Boolean).join(' ');
}
const datesOf = (input) => (input.dateType === 'Invoice date' ? 'documentDate' : 'date');

export async function incomeStatement(books, input) {
  const dates = datesOf(input);
  const { accounts, lines } = await profitLines(books, { ...input, dates });
  const table = (type) => {
    const rows = accounts.filter((account) => account.type === type)
      .map(({ _id, code, title }) => ({ _id, code, title, amount: total(lines.filter((line) => line.account.equals(_id)), (line) => line.amount) })).filter((row) => row.amount);
    return { rows, sum: total(rows, (row) => row.amount) };
  };
  const [income, expense] = [table('Income'), table('Expense')];
  return {
    note: await profitNotes(books, input, dates),
    sections: [
      { key: 'income', title: 'Generating revenue', rows: income.rows, footer: [totalRow('Total generated revenue', income.sum)] },
      { key: 'expense', title: 'Expenses', rows: expense.rows, footer: [totalRow('Total expenses', expense.sum), totalRow('Total profit and loss', income.sum - expense.sum)] },
    ],
  };
}

// Income and expenses month by month. After twelve months the rest goes in "Over".
export async function profitByMonth(books, input) {
  const dates = datesOf(input);
  const { accounts, lines } = await profitLines(books, { ...input, dates });
  const months = monthsFrom(input.from.slice(0, 7), 12);
  const figures = (list, amountOf) => {
    const within = (test) => total(list.filter((line) => test(line[dates].slice(0, 7))), amountOf);
    return { months: months.map((month) => within((one) => one === month)), over: within((one) => !months.includes(one)), total: total(list, amountOf) };
  };
  const own = (line) => line.amount;
  // Both ticks together are the same as none.
  const wanted = input.onlyIncome === input.onlyExpense ? ['Income', 'Expense'] : [input.onlyIncome ? 'Income' : 'Expense'];
  const rows = wanted.flatMap((type) => {
    const listed = accounts.filter((account) => account.type === type).map(({ _id, code, title }) => ({ _id, code, title, own: lines.filter((line) => line.account.equals(_id)) }))
      .map(({ own: list, ...row }) => ({ ...row, ...figures(list, own) })).filter((row) => input.showZero || row.total || row.over || row.months.some(Boolean))
      .map((row, index) => ({ ...row, no: index + 1 }));
    return [{ _id: type, heading: type }, ...listed, { _id: `total ${type}`, bold: true, title: `Total ${type.toLowerCase()}`, ...figures(lines.filter((line) => line.type === type), own) }];
  });
  return {
    months, rows, note: await profitNotes(books, input, dates),
    footer: wanted.length === 2 ? [{ _id: 'grand', bold: true, title: 'Grand total', ...figures(lines, (line) => (line.type === 'Income' ? line.amount : -line.amount)) }] : [],
  };
}

// ---------- Financial position ----------
// The trial balance by type of account, with a total and a net below each. No account changes side here.
export async function financialPosition(books, { accountType, ...input }) {
  const { rows, footer: [grand], error } = await trialBalance({ ...books, hiddenHeadings: [] }, input);
  const PARTS = ['opening', 'activity', 'closing'];
  const sum = (list) => Object.fromEntries(PARTS.map((part) => [part, { debit: total(list, (row) => row[part].debit), credit: total(list, (row) => row[part].credit) }]));
  const netOf = (figures) => Object.fromEntries(PARTS.map((part) => [part, sides(net(figures[part]))]));
  const shown = ACCOUNT_TYPES.filter((type) => !accountType || type === accountType).flatMap((type) => {
    const own = rows.filter((row) => row.type === type);
    const totals = sum(own.filter((row) => !row.bold)); // without the headings, which hold the same amounts again
    return [
      ...(books.hiddenHeadings.includes(type) ? [] : own),
      { _id: `total ${type}`, bold: true, title: `${type}: total`, ...totals }, { _id: `net ${type}`, bold: true, title: `${type}: net`, ...netOf(totals) },
    ];
  });
  return {
    rows: shown, error, note: hiddenNote(books.hiddenHeadings),
    footer: accountType ? [] : [grand, { _id: 'net', bold: true, title: 'Grand net', ...netOf(grand) }],
  };
}

// ---------- Cash in and out ----------
// Every line on a cash or bank account, with its column. A bounced or corrected receipt is a minus in the column of the original,
// and money that moves between our own accounts is neither in nor out.
export async function cashLines(books, { branches, from, to }) {
  const accounts = await Account.find({ company: books.company, isControl: false, path: { $in: await moneyControls(null, books) } }).sort('code').lean();
  const lines = await ledgerLines({ company: books.company, branches, accounts: accounts.map((account) => account._id), from, to });
  const transfers = new Set((await Receipt.find({ company: books.company, purpose: 'transfer', _id: { $in: lines.map((line) => line.document).filter(Boolean) } }).distinct('_id')).map(String));
  const placed = lines.map((line) => {
    if (line.kind !== 'receipt') return { ...line, column: 'other', amount: net(line) };
    if (transfers.has(String(line.document))) return { ...line, column: 'transfers', amount: net(line) };
    const isIn = Boolean(line.debit) !== Boolean(line.reverses || line.returned);
    return isIn ? { ...line, column: 'cashIn', amount: net(line) } : { ...line, column: 'cashOut', amount: -net(line) };
  });
  return { accounts, lines: placed };
}

export async function cashInOut(books, input) {
  const [{ accounts, lines }, { rows: balances }] = await Promise.all([cashLines(books, input), accountBalances({ company: books.company, ...input })]);
  const COLUMNS = ['opening', 'cashIn', 'cashOut', 'transfers', 'other', 'closing'];
  const rows = accounts.map(({ _id, code, title }) => {
    const { opening, closing } = balances.find((row) => row.account._id.equals(_id));
    const own = lines.filter((line) => line.account.equals(_id));
    const column = (name) => total(own.filter((line) => line.column === name), (line) => line.amount);
    return { _id, code, title, opening, cashIn: column('cashIn'), cashOut: column('cashOut'), transfers: column('transfers'), other: column('other'), closing };
  }).filter((row) => COLUMNS.some((name) => row[name]));
  return { rows, footer: rows.length ? [{ _id: 'total', bold: true, title: 'Total', ...Object.fromEntries(COLUMNS.map((name) => [name, total(rows, (row) => row[name])])) }] : [] };
}

// ---------- What is kept with a closed period ----------
export async function periodFigures(books, branches, { startDate, endDate }) {
  const [profit, { totals }] = await Promise.all([profitOf(books, { branches, from: startDate, to: endDate }), balanceSheetFigures(books, { branches, to: endDate })]);
  return { profit, ...totals };
}
