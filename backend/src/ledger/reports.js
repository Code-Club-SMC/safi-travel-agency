// The figures of the finance reports. Section 10 of ACCOUNTING.md has their formulas.
import { addDays } from '../lib/dates.js';
import { moneyText } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { OpeningCheque } from '../models/OpeningCheque.js';
import { Receipt } from '../models/Receipt.js';
import { Voucher } from '../models/Voucher.js';
import { accountBalances, ledgerLines, net, restartsEachYear, sides, yearsOf } from './balances.js';

const under = (account, control) => account._id.equals(control) || account.path.some((id) => id.equals(control));
const addSides = (a, b) => ({ debit: a.debit + b.debit, credit: a.credit + b.credit });
const NOTHING = { debit: 0, credit: 0 };

// ---------- Trial balance ----------
export async function trialBalance(books, { branches, from, to, account, control, accountType, showZero, grossActivity, grossClosing }) {
  const { controls, rows, earlier } = await accountBalances({ company: books.company, branches, from, to });
  // The calculated line sits under the same control account as Opening balance equity.
  const equity = rows.find((row) => row.account._id.equals(books.accounts.openingEquity)).account;
  const earlierRow = { ...earlier, account: { _id: 'earlier', code: '', title: 'Earlier years\' profit (calculated)', path: equity.path, type: equity.type } };
  const all = [...rows, earlierRow];

  const figures = ({ opening, activity, closing }) => ({
    opening: sides(opening),
    activity: grossActivity ? activity : sides(net(activity)),
    closing: grossClosing ? addSides(sides(opening), activity) : sides(closing),
  });
  const totalOf = (list) => list.map(figures).reduce((sum, row) => ({
    opening: addSides(sum.opening, row.opening), activity: addSides(sum.activity, row.activity), closing: addSides(sum.closing, row.closing),
  }), { opening: NOTHING, activity: NOTHING, closing: NOTHING });

  const filtered = Boolean(account || control);
  const isShown = (row) => (!account || row.account._id === account || String(row.account._id) === account) && (!control || row.account.path.some((id) => String(id) === control));
  const chosen = all.filter(isShown);
  const isEmpty = (row) => !row.opening && !row.activity.debit && !row.activity.credit && !row.closing;
  const visible = chosen.filter((row) => (row === earlierRow ? !isEmpty(row) : showZero || !isEmpty(row)));

  const lines = visible.map((row) => ({ ...figures(row), account: row.account }));
  // A filter shows only some accounts, so a heading above them would show a part as if it were the whole.
  const headings = account ? [] : controls.filter((item) => !control || String(item._id) === control || item.path.some((id) => String(id) === control));
  for (const item of headings) {
    const children = chosen.filter((row) => row.account.path.some((id) => id.equals(item._id)));
    const sum = children.reduce((so, row) => ({ opening: so.opening + row.opening, activity: addSides(so.activity, row.activity), closing: so.closing + row.closing }), { opening: 0, activity: NOTHING, closing: 0 });
    const keep = filtered ? children.length > 0 : showZero || children.some((row) => !isEmpty(row));
    if (keep) lines.push({ ...figures(sum), account: item });
  }
  // Tree order: codes sort that way by themselves. The calculated line comes last under its control account.
  const place = (item) => item.code || `${equity.code.slice(0, 4)}999999`;
  lines.sort((a, b) => (place(a.account) < place(b.account) ? -1 : 1));

  const balance = totalOf(all);
  const wrong = Object.entries(balance).filter(([, side]) => side.debit !== side.credit);
  const hidden = books.hiddenHeadings;
  return {
    rows: lines
      .filter((line) => !hidden.includes(line.account.type))
      .filter((line) => !accountType || (accountType === 'Control') === Boolean(line.account.isControl))
      .map(({ account: item, ...rest }) => ({ _id: item._id, code: item.code, title: item.title, type: item.type, bold: Boolean(item.isControl), level: item.isControl ? 0 : 1, ...rest })),
    footer: [{ _id: 'total', title: filtered ? 'Total of accounts shown' : 'Grand total', bold: true, ...totalOf(filtered ? visible : all) }],
    error: wrong.length ? `This trial balance does not balance: ${wrong.map(([part, side]) => `${part} debits ${moneyText(side.debit)}, credits ${moneyText(side.credit)}`).join('; ')}. Tell your accountant.` : '',
    note: hidden.length ? `Hidden on the Financial report setup page: ${hidden.join(', ')}. The totals still include them.` : '',
  };
}

// ---------- Ledger of one account ----------
export async function accountLedger(books, { branches, account, from, to, dateType = 'Adjustment date', currency, includeOpening = true }) {
  const scope = { company: books.company, branches, accounts: [account._id], currency };
  const { yearFrom, newYears } = yearsOf(from, to);
  const start = restartsEachYear(account) ? yearFrom : '';
  const earlier = start === from ? [] : await ledgerLines({ ...scope, from: start, to: addDays(from, -1) });
  const beginning = net(sum(earlier));
  // Movement only means without opening balances, also when the period includes the day they count from.
  const wanted = (lines) => (includeOpening ? lines : lines.filter((line) => line.kind !== 'opening'));
  const posted = wanted(await ledgerLines({ ...scope, from, to }));

  // At each new year an income or expense account goes back to zero. This is calculated, never posted.
  const transfers = [];
  if (restartsEachYear(account)) {
    let [yearBegan, balance] = [from, beginning];
    for (const newYear of newYears) {
      balance += net(sum(posted.filter((line) => line.date >= yearBegan && line.date < newYear)));
      if (balance) transfers.push({ _id: `year-${newYear}`, date: addDays(newYear, -1), documentDate: addDays(newYear, -1), typeName: 'Year end', description: 'Moved to earlier years\' profit', ...sides(-balance) });
      [yearBegan, balance] = [newYear, 0];
    }
  }
  const change = sum([...posted, ...transfers]);
  const byDocumentDate = dateType === 'Document date';
  const dates = byDocumentDate ? 'documentDate' : 'date';
  const listed = byDocumentDate ? wanted(await ledgerLines({ ...scope, from, to, dates })) : posted;
  const rows = [...listed, ...transfers].map((line, index) => ({ line, index }))
    .sort((a, b) => (a.line[dates] === b.line[dates] ? a.index - b.index : a.line[dates] < b.line[dates] ? -1 : 1))
    .map(({ line }) => ({ ...line, shownDate: line[dates] }));

  // Without the opening balance the report shows movement only, and starts at zero.
  let running = includeOpening ? beginning : 0;
  const ending = running + net(change);
  for (const row of rows) {
    running += net(row);
    row.balance = running;
  }
  return { rows: await withVoucherDetails(rows), beginning: includeOpening ? beginning : 0, change: sum(rows), ending, datedDifferently: ending - running };
}
const sum = (lines) => lines.reduce(addSides, NOTHING);

// The reference, cheque and ticket numbers stay on the voucher or receipt, so the report always shows the current ones.
export async function withVoucherDetails(rows) {
  const filter = { _id: { $in: rows.map((row) => row.document).filter(Boolean) } };
  const [vouchers, receipts, cheques] = await Promise.all([
    Voucher.find(filter).select('type reference chequeNumber chequeStatus ticketNumber remarks').lean(),
    Receipt.find(filter).select('type purpose reference chequeNumber chequeStatus remarks state clearedOn targetClearedOn statusByHand targetStatusByHand account target').lean(),
    OpeningCheque.find(filter).select('party out number status').populate({ path: 'party', select: 'kind' }).lean(),
  ]);
  const details = [
    ...vouchers.map(({ type, ...rest }) => ({ ...rest, voucherType: type })),
    ...receipts.map(({ type, account, target, ...rest }) => ({ ...rest, voucherType: type, moneyAccount: account, targetAccount: target, ...(rest.state === 'bounced' && { chequeStatus: 'Bounced' }) })),
    // A cheque from before go-live that bounced: it takes back a receipt or payment that is not in these books.
    ...cheques.map(({ _id, party, out, number, status }) => ({ _id, purpose: `${party.kind}-${out ? 'payment' : 'receipt'}`, chequeNumber: number, chequeStatus: status })),
  ];
  const byId = new Map(details.map(({ _id, ...rest }) => [String(_id), rest]));
  return rows.map((row) => ({
    ...row,
    ...byId.get(String(row.document)),
    description: row.reverses ? `Reversed. ${row.reason}`.trim() : row.description,
  }));
}

// ---------- Expenses ----------
const expenseLines = (books, accounts, { branches, from, to, currency }) => ledgerLines({ company: books.company, branches, accounts: accounts.map((item) => item._id), from, to, currency });

const nextMonth = (month) => (month.endsWith('12') ? `${Number(month.slice(0, 4)) + 1}-01` : `${month.slice(0, 5)}${String(Number(month.slice(5)) + 1).padStart(2, '0')}`);
// A month and the ones after it: ['2027-07', '2027-08', ...].
export function monthsFrom(first, count) {
  const months = [first];
  while (months.length < count) months.push(nextMonth(months.at(-1)));
  return months;
}

// Expenses under each control account, month by month. After twelve months the rest goes in "Over".
export async function monthWiseExpenditure(books, { account, control, showZero, onlyControl, ...scope }) {
  const all = await Account.find({ company: books.company, type: 'Expense', isControl: false }).sort('code').lean();
  const accounts = all.filter((item) => (!account || String(item._id) === account) && (!control || under(item, control)));
  const lines = await expenseLines(books, accounts, scope);
  const months = monthsFrom(scope.from.slice(0, 7), 12);

  const empty = () => ({ months: months.map(() => 0), over: 0, total: 0 });
  const add = (into, from) => {
    from.months.forEach((value, index) => { into.months[index] += value; });
    into.over += from.over;
    into.total += from.total;
  };
  const figures = new Map(accounts.map((item) => [String(item._id), empty()]));
  for (const line of lines) {
    const row = figures.get(String(line.account));
    const index = months.indexOf(line.date.slice(0, 7));
    if (index >= 0) row.months[index] += net(line); else row.over += net(line);
    row.total += net(line);
  }

  const grand = empty();
  const rows = [];
  const parents = await Account.find({ _id: { $in: accounts.map((item) => item.parent) } }).sort('code').lean();
  for (const parent of parents) {
    const group = empty();
    const children = accounts.filter((item) => item.parent.equals(parent._id)).map((item) => ({ item, row: figures.get(String(item._id)) }))
      .filter(({ row }) => showZero || row.total || row.over || row.months.some(Boolean));
    children.forEach(({ row }) => add(group, row));
    add(grand, group);
    if (onlyControl) {
      if (showZero || children.length) rows.push({ _id: parent._id, no: rows.length + 1, title: parent.title, ...group });
    } else if (children.length) {
      rows.push({ _id: parent._id, heading: parent.title });
      children.forEach(({ item, row }, index) => rows.push({ _id: item._id, no: index + 1, title: item.title, ...row }));
      rows.push({ _id: `total-${parent._id}`, bold: true, title: 'Total', ...group });
    }
  }
  return { months, rows, footer: [{ _id: 'grand', bold: true, title: 'Grand total', ...grand }] };
}

// Expenses of each branch. The reference branch is the other side of a branch settlement.
export async function branchWiseExpenditure(books, scope, branchList) {
  const accounts = await Account.find({ company: books.company, type: 'Expense', isControl: false }).sort('code').lean();
  const lines = await expenseLines(books, accounts, scope);
  const name = (id) => branchList.find((branch) => branch._id.equals(id))?.name ?? '';
  const rows = [];
  let grand = 0;
  for (const branch of scope.branches) {
    const own = lines.filter((line) => line.branch.equals(branch));
    const amounts = new Map();
    for (const line of own) {
      const key = `${line.account} ${line.otherBranch ?? ''}`;
      amounts.set(key, (amounts.get(key) ?? 0) + net(line));
    }
    const shown = accounts.flatMap((account) => [...amounts].filter(([key, value]) => key.startsWith(String(account._id)) && value)
      .map(([key, value]) => ({ _id: `${branch} ${key}`, title: account.title, branch: name(branch), otherBranch: name(key.split(' ')[1]), amount: value })));
    if (!shown.length) continue;
    const total = shown.reduce((so, row) => so + row.amount, 0);
    grand += total;
    rows.push({ _id: String(branch), heading: `Branch: ${name(branch)}` }, ...shown, { _id: `total ${branch}`, bold: true, title: 'Total', amount: total });
  }
  return { rows, footer: [{ _id: 'grand', bold: true, title: 'Grand total', amount: grand }] };
}

// ---------- Fixed assets ----------
// Debits add to a cost account and credits take away. A depreciation account works the other way round and shows as a minus.
// A reversal goes back to the column of the entry it cancels, so correcting a purchase never looks like a sale.
export async function fixedAssets(books, { account, from, to, ...scope }) {
  const accounts = (await Account.find({ company: books.company, path: books.accounts.fixedAssets, isControl: false }).sort('code').lean())
    .filter((item) => !account || String(item._id) === account);
  const lines = await ledgerLines({ company: books.company, accounts: accounts.map((item) => item._id), to, ...scope });
  const rows = accounts.map((item) => {
    const isDepreciation = under(item, books.accounts.accumulatedDepreciation);
    const row = { _id: item._id, title: item.title, opening: 0, additions: 0, deletions: 0, closing: 0 };
    for (const line of lines.filter((one) => one.account.equals(item._id))) {
      row.closing += net(line);
      const wasDebit = Boolean(line.debit) !== Boolean(line.reverses);
      if (line.date < from) row.opening += net(line);
      else if (wasDebit !== isDepreciation) row.additions += net(line);
      else row.deletions -= net(line);
    }
    return row;
  }).filter((row) => row.opening || row.additions || row.deletions || row.closing);
  const total = (field) => rows.reduce((so, row) => so + row[field], 0);
  return { rows, footer: [{ _id: 'total', bold: true, title: 'Total', opening: total('opening'), additions: total('additions'), deletions: total('deletions'), closing: total('closing') }] };
}

// ---------- Chart of accounts ----------
export async function chartOfAccounts(books, { type, activeOnly }) {
  const accounts = await Account.find({ company: books.company, ...(type && { type }), ...(activeOnly && { active: true }) }).sort('code').lean();
  return { rows: accounts.map((item) => ({ _id: item._id, code: item.code, title: item.title, kind: item.isControl ? 'Control' : 'Subsidiary', type: item.type, active: item.active ? 'Yes' : 'No', bold: item.isControl, level: item.isControl ? 0 : 1 })) };
}
