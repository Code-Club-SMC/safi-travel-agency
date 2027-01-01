// Checks the golden rules of ACCOUNTING.md on everything posted so far. It only reads the ledger and reports what it finds.
import { accountingYear, addDays, dateText, today } from '../lib/dates.js';
import { moneyText } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Allocation } from '../models/Allocation.js';
import { Books } from '../models/Books.js';
import { Branch } from '../models/Branch.js';
import { CalendarPeriod } from '../models/lists.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { OpeningCheque } from '../models/OpeningCheque.js';
import { Party } from '../models/Party.js';
import { PartyOpening } from '../models/PartyOpening.js';
import { Receipt } from '../models/Receipt.js';
import { SelfCheck } from '../models/SelfCheck.js';
import { Voucher } from '../models/Voucher.js';
import { accountBalances, ledgerLines, net, restartsEachYear } from './balances.js';
import { balanceSheetFigures, periodFigures } from './financialStatements.js';
import { dailyBalances } from './moneyCheck.js';
import { headingOf } from './parties.js';
import { duplicateKey, isOwedToUs } from './partyOpenings.js';
import { isUnder, moneyControls } from './posting.js';
import { checkMoneyKinds, checkSales } from './salesCheck.js';

export async function checkBooks(books) {
  const { company } = books;
  const branches = await Branch.find({ company }).lean();
  const failures = [
    ...await checkEntries(company),
    ...await checkBranches(company, branches),
    ...await checkSettlements(company, branches),
    ...await checkReversals(company),
    ...await checkVouchers(company, branches),
    ...await checkReceipts(company),
    ...await checkAllocations(company),
    ...await checkMoney(books),
    ...await checkOpenings(company),
    ...await checkPartyOpenings(company),
    ...await checkOpeningDates(books),
    ...await checkParties(books),
    ...await checkAccounts(company),
    ...await checkReports(books, branches),
    ...await checkClosedPeriods(books, branches),
    ...await checkSales(books, await liveOf(company, ['invoice', 'refund'])),
    ...await checkMoneyKinds(books),
  ];
  return { failures, warnings: [...await checkOpeningEquity(books, branches), ...await checkNextPeriod(company)] };
}

// Rules 1 and 2: every entry balances, and every line has one side with a whole amount above zero.
async function checkEntries(company) {
  const wrong = await JournalEntry.aggregate([
    { $match: { company } },
    { $set: { debit: { $sum: '$lines.debit' }, credit: { $sum: '$lines.credit' }, count: { $size: '$lines' }, bad: { $size: { $filter: { input: '$lines', as: 'line', cond: { $or: [
      { $eq: [{ $gt: ['$$line.debit', 0] }, { $gt: ['$$line.credit', 0] }] }, { $lt: ['$$line.debit', 0] }, { $lt: ['$$line.credit', 0] },
      { $ne: [{ $trunc: '$$line.debit' }, '$$line.debit'] }, { $ne: [{ $trunc: '$$line.credit' }, '$$line.credit'] },
    ] } } } } } },
    { $match: { $expr: { $or: [{ $ne: ['$debit', '$credit'] }, { $lt: ['$count', 2] }, { $gt: ['$bad', 0] }] } } },
    { $project: { number: 1, documentNumber: 1 } },
  ]);
  return wrong.map((entry) => `Ledger entry ${entry.number} (${entry.documentNumber}) does not balance.`);
}

const daily = (company, match, group) => JournalEntry.aggregate([
  { $match: { company } }, { $unwind: '$lines' }, { $match: match },
  { $group: { _id: { date: '$date', ...group }, balance: { $sum: { $subtract: ['$lines.debit', '$lines.credit'] } } } },
  { $sort: { '_id.date': 1 } },
]);

// Rule 8: each branch balances alone, on every date.
async function checkBranches(company, branches) {
  const wrong = (await daily(company, {}, { branch: '$branch' })).filter((row) => row.balance);
  return wrong.map(({ _id, balance }) => `${branches.find((branch) => branch._id.equals(_id.branch))?.name} does not balance on ${dateText(_id.date)}. The difference is ${moneyText(Math.abs(balance))}.`);
}

// Rule 9: on every date, what one branch's books say about another is the exact opposite of what the other's say.
async function checkSettlements(company, branches) {
  const accounts = branches.map((branch) => branch.settlementAccount).filter(Boolean);
  const rows = await daily(company, { 'lines.account': { $in: accounts } }, { branch: '$branch', account: '$lines.account' });
  const running = new Map();
  const failures = new Map();
  for (const { _id: { date, branch, account }, balance } of rows) {
    const other = branches.find((one) => one.settlementAccount?.equals(account));
    const pair = [String(branch), String(other._id)].sort().join(' ');
    const day = running.get(pair);
    // A date is complete when the next one begins, so it is judged then.
    if (day && day.date !== date && day.balance) failures.set(pair, day.date);
    running.set(pair, { date, balance: (day?.balance ?? 0) + balance });
  }
  for (const [pair, day] of running) if (day.balance) failures.set(pair, day.date);
  return [...failures].map(([pair, date]) => {
    const names = pair.split(' ').map((id) => branches.find((branch) => String(branch._id) === id).name);
    return `The settlement accounts of ${names.join(' and ')} do not cancel out on ${dateText(date)}.`;
  });
}

// Rule 4: every reversal is the exact mirror of the entry it cancels, and until its date no other version counts.
async function checkReversals(company) {
  const failures = [];
  const side = (lines, a, b) => JSON.stringify(lines.map((line) => [String(line.account), line[a], line[b]]));
  for await (const mirror of JournalEntry.find({ company, reverses: { $ne: null } }).populate('reverses').lean().cursor()) {
    if (!mirror.reverses || side(mirror.lines, 'debit', 'credit') !== side(mirror.reverses.lines, 'credit', 'debit')) {
      failures.push(`Ledger entry ${mirror.number} (${mirror.documentNumber}) is not an exact reversal.`);
    } else if (mirror.date > mirror.reverses.date && await hasOtherVersion(mirror)) {
      failures.push(`${mirror.documentNumber} counts twice before ${dateText(mirror.date)}, the date it was cancelled.`);
    }
  }
  return failures;
}

// Whether another version of the document was in force between an entry's date and the later date of its reversal.
async function hasOtherVersion({ document, branch, part, date, reverses: old }) {
  const others = await JournalEntry.find({ document, branch, part, reverses: null, version: { $ne: old.version }, date: { $lt: date } }).lean();
  for (const other of others) {
    const end = (await JournalEntry.findOne({ reverses: other._id }).lean())?.date;
    if (!end || end > (other.date > old.date ? other.date : old.date)) return true;
  }
  return false;
}

// The entries of some kinds that are still in force.
async function liveOf(company, kinds) {
  const reversed = await JournalEntry.distinct('reverses', { company, reverses: { $ne: null } });
  return JournalEntry.find({ company, kind: { $in: kinds }, reverses: null, _id: { $nin: reversed } }).select('number document documentNumber documentDate branch part service date lines').lean();
}
const rowText = (branch, date, { account, debit, credit }) => `${branch} ${date} ${account} ${debit} ${credit}`;

// Rules 3 to 5: a posted voucher has one entry in force in each of its branches, with exactly its rows. Others have none.
async function checkVouchers(company, branches) {
  const settlement = new Set(branches.map((branch) => String(branch.settlementAccount))); // the system adds these rows itself
  const posted = new Map();
  for (const { document, branch, date, lines } of await liveOf(company, ['journal', 'closing', 'settlement'])) {
    const rows = lines.filter((line) => !settlement.has(String(line.account))).map((line) => rowText(branch, date, line));
    posted.set(String(document), [...(posted.get(String(document)) ?? []), ...rows]);
  }
  const failures = [];
  for await (const voucher of Voucher.find({ company }).select('number state adjustmentDate lines').lean().cursor()) {
    const wanted = voucher.state === 'posted' ? voucher.lines.map((line) => rowText(line.branch, voucher.adjustmentDate, line)) : [];
    const found = posted.get(String(voucher._id)) ?? [];
    if (wanted.sort().join() !== found.sort().join()) failures.push(`${voucher.number} and its ledger entries do not match.`);
  }
  return failures;
}

// The same for receipts: a posted one has its entries in force, with its own amount and discounts. Others have none.
async function checkReceipts(company) {
  const failures = [];
  const live = new Map();
  for (const entry of await liveOf(company, ['receipt'])) live.set(String(entry.document), [...(live.get(String(entry.document)) ?? []), entry]);
  const inForce = { released: null };
  for await (const receipt of Receipt.find({ company }).lean().cursor()) {
    const entries = live.get(String(receipt._id)) ?? [];
    live.delete(String(receipt._id));
    const lines = entries.flatMap((entry) => entry.lines);
    const sign = receipt.out ? 1 : -1;
    const of = (account, isAdjustment, value) => lines.filter((line) => line.account.equals(account) && line.adjustment === isAdjustment).reduce((sum, line) => sum + (line.debit ? 1 : -1) * value(line), 0);
    const amountOf = (line) => line.debit + line.credit;
    const inOwn = (line) => line.foreignAmount ?? amountOf(line);
    const settled = await Allocation.find({ company, ...inForce, [receipt.out ? 'debit.document' : 'credit.document']: receipt._id, adjustment: { $gt: 0 } }).lean();
    const isRight = receipt.state !== 'posted' ? !entries.length && !settled.length
      : entries.length === (receipt.targetBranch && !receipt.targetBranch.equals(receipt.branch) ? 2 : 1)
        && entries.every((entry) => entry.date === receipt.adjustmentDate)
        && of(receipt.target, false, amountOf) === sign * receipt.amount
        && lines.some((line) => line.account.equals(receipt.account) && Boolean(line.credit) === receipt.out && (receipt.currency || amountOf(line) === receipt.amount))
        && of(receipt.target, true, inOwn) === sign * settled.reduce((sum, one) => sum + one.adjustment, 0);
    if (!isRight) failures.push(`${receipt.number} and its ledger entries do not match.`);
  }
  const bounced = new Set((await OpeningCheque.find({ company, status: 'Bounced' }).distinct('_id')).map(String));
  for (const [document, [entry]] of live) if (!bounced.has(document)) failures.push(`Ledger entry ${entry.number} (${entry.documentNumber}) moves money without a receipt.`);

  const twice = await Receipt.aggregate([
    { $match: { company, out: true, chequeNumber: { $ne: '' }, $or: [{ state: { $ne: 'deleted' } }, { postings: { $gt: 0 } }] } },
    { $group: { _id: { account: '$account', number: '$chequeNumber' }, numbers: { $push: '$number' } } }, { $match: { 'numbers.1': { $exists: true } } },
  ]);
  return [...failures, ...twice.map(({ _id, numbers }) => `Cheque ${_id.number} was used for ${numbers.join(' and ')}.`)];
}

// On every date: nothing is settled for more than it is worth, and what is open adds up to the balance, in each branch and both currencies.
// It walks through the days of each account that has allocations.
async function checkAllocations(company) {
  const failures = [];
  const worth = (line) => [line.debit - line.credit, (line.debit ? 1 : -1) * (line.foreignAmount ?? line.debit + line.credit)];
  for (const id of await Allocation.distinct('account', { company })) {
    const { title } = await Account.findById(id).lean();
    const days = new Map();
    const on = (day, event) => days.set(day, [...(days.get(day) ?? []), event]);
    for (const { date, kind, document, documentNumber, branch, lines } of await JournalEntry.find({ company, 'lines.account': id }).select('date kind document documentNumber branch lines').lean()) {
      for (const line of lines.filter((one) => one.account.equals(id))) {
        const [amount, own] = worth(line);
        on(date, { branch, balance: [amount, own], ...(kind !== 'allocation' && { item: `${document} ${branch}`, number: documentNumber, original: [amount, own] }) });
      }
    }
    for (const { debit, credit, amount, date, released } of await Allocation.find({ account: id }).lean()) {
      for (const [side, sign] of [[debit, -1], [credit, 1]]) {
        const event = (undo) => ({ branch: side.branch, item: `${side.document} ${side.branch}`, number: side.number, settled: [undo * sign * side.amount, undo * sign * amount] });
        on(date, event(1));
        if (released) on(released.date, event(-1));
      }
    }
    const [items, branches] = [new Map(), new Map()];
    const add = (map, key, field, change) => {
      if (!map.has(key)) map.set(key, { balance: [0, 0], original: [0, 0], settled: [0, 0] });
      if (change) map.get(key)[field] = map.get(key)[field].map((value, index) => value + change[index]);
      return map.get(key);
    };
    for (const [date, events] of [...days].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const touched = new Map();
      for (const { branch, item, number, balance, original, settled } of events) {
        add(branches, String(branch), 'balance', balance);
        for (const [field, change] of [['original', original], ['settled', settled]]) if (change) { add(branches, String(branch), field, change); touched.set(item, [number, add(items, item, field, change)]); }
      }
      for (const [number, { original, settled }] of touched.values()) {
        const [open, was] = [original[1] + settled[1], original[1]];
        if (Math.sign(open) * Math.sign(was) < 0 || Math.abs(open) > Math.abs(was) || (!open && original[0] + settled[0])) failures.push(`${number} of ${title} is settled for another amount than it is worth on ${dateText(date)}.`);
      }
      for (const { balance, original, settled } of branches.values()) {
        if (balance.some((value, index) => value !== original[index] + settled[index])) failures.push(`The open documents of ${title} do not add up to its balance on ${dateText(date)}.`);
      }
    }
  }
  return [...new Set(failures)];
}

// Cash and foreign money are never below zero at the end of a day.
async function checkMoney(books) {
  const failures = [];
  const { currency } = await Account.findById(books.accounts.cash).lean();
  for (const account of await Account.find({ company: books.company, isControl: false, path: { $in: await moneyControls(null, books) } })) {
    const isForeign = account.currency !== currency;
    if (!isForeign && isUnder(account, books.accounts.bank)) continue;
    const wrong = (await dailyBalances(null, account._id)).find((day) => (isForeign ? day.foreign < 0 || (!day.foreign && day.balance) : day.balance < 0));
    if (wrong) failures.push(`${account.title} holds ${moneyText(wrong.balance)} on ${dateText(wrong.date)}${isForeign ? `, for ${account.currency} ${moneyText(wrong.foreign)}` : ''}.`);
  }
  return failures;
}

// The opening balances saved on an account are the ones in the ledger. Those of customers and suppliers are documents of their own.
async function checkOpenings(company) {
  const accounts = await Account.find({ company, isControl: false }).select('code title openings').lean();
  const live = await liveOf(company, ['opening']);
  const text = (branch, side, amount, date) => `${branch} ${side} ${amount} ${date}`;
  return accounts.filter((account) => {
    const wanted = (account.openings ?? []).map((item) => text(item.branch, item.side, item.amount, item.date));
    const found = live.filter((entry) => entry.document.equals(account._id)).map(({ branch, lines, date }) => {
      const { debit, credit } = lines.find((line) => line.account.equals(account._id));
      return text(branch, debit ? 'debit' : 'credit', debit || credit, date);
    });
    return wanted.sort().join() !== found.sort().join();
  }).map((account) => `The opening balance of ${account.code} ${account.title} and its ledger entries do not match.`);
}

// Each opening item of a customer or supplier is one entry in force with the same figures, and a deleted one has none.
// Every other opening entry belongs to the opening balance of an account.
async function checkPartyOpenings(company) {
  const failures = [];
  const items = await PartyOpening.find({ company }).populate({ path: 'party', select: 'kind name account' }).lean();
  const live = await liveOf(company, ['opening']);
  for (const item of items) {
    const found = live.filter((entry) => entry.document.equals(item._id));
    const wanted = item.deleted ? [] : [[item.branch, item.date, item.invoiceDate || found[0]?.documentDate, item.number, isOwedToUs(item.party.kind, item.type) ? item.amount : -item.amount, item.foreignAmount, item.rate].join(' ')];
    const posted = found.map((entry) => {
      const line = entry.lines.find((one) => one.account.equals(item.party.account));
      return [entry.branch, entry.date, entry.documentDate, entry.documentNumber, line && line.debit - line.credit, line?.foreignAmount, line?.rate].join(' ');
    });
    if (wanted.join() !== posted.join()) failures.push(`The opening item ${item.number} of ${item.party.name} and its ledger entries do not match.`);
  }
  const owners = new Set([...items.map((item) => item._id), ...await Account.find({ company, 'openings.0': { $exists: true } }).distinct('_id')].map(String));
  for (const entry of live) if (!owners.has(String(entry.document))) failures.push(`Ledger entry ${entry.number} (${entry.documentNumber}) is an opening balance that belongs to no account.`);

  const seen = new Map();
  for (const item of items.filter((one) => !one.deleted)) {
    const party = String(item.party._id);
    const { ways = new Set(), keys = new Set() } = seen.get(party) ?? {};
    ways.add(item.form === 'amount');
    const key = item.form === 'invoice' ? duplicateKey(item) : `${item.form} ${item.branch}`;
    if (keys.has(key)) failures.push(`${item.party.name} has the opening item ${item.number} twice.`);
    seen.set(party, { ways, keys: keys.add(key), name: item.party.name });
  }
  for (const { ways, name } of seen.values()) if (ways.size > 1) failures.push(`${name} has one opening amount and a list of invoices. Only one of them can be right.`);
  return failures;
}

// After an opening balance was cancelled on a later date, no new one of that account may count from before it.
async function checkOpeningDates({ company, accounts }) {
  const entries = await JournalEntry.find({ company, kind: 'opening' }).sort('number').populate('reverses', 'date').select('number documentNumber date reverses lines').lean();
  const free = new Map();
  return entries.flatMap((entry) => {
    const account = String(entry.lines.find((line) => !line.account.equals(accounts.openingEquity))?.account);
    if (!entry.reverses) return entry.date < (free.get(account) ?? '') ? [`Ledger entry ${entry.number} (${entry.documentNumber}) counts from before ${dateText(free.get(account))}, when an older opening balance of the same account was cancelled.`] : [];
    if (entry.date > entry.reverses.date && entry.date > (free.get(account) ?? '')) free.set(account, entry.date);
    return [];
  });
}

// Each party has one account of its own, under the right heading, and together they are all that is posted under it.
async function checkParties(books) {
  const { company } = books;
  const failures = [];
  const parties = await Party.find({ company }).select('kind name account').lean();
  const accounts = await Account.find({ company, isControl: false }).select('code title path').lean();
  const owner = new Map();
  for (const party of parties) {
    const account = accounts.find((one) => one._id.equals(party.account));
    if (!account?.path.some((id) => id.equals(headingOf(books, party.kind)))) failures.push(`${party.name} has no ledger account under the right heading.`);
    if (owner.has(String(party.account))) failures.push(`${party.name} and ${owner.get(String(party.account))} share one ledger account.`);
    owner.set(String(party.account), party.name);
  }
  const posted = new Set((await JournalEntry.distinct('lines.account', { company })).map(String));
  for (const kind of ['customer', 'supplier']) {
    const lost = accounts.filter((one) => one.path.some((id) => id.equals(headingOf(books, kind))) && posted.has(String(one._id)) && !owner.has(String(one._id)));
    failures.push(...lost.map((one) => `${one.code} ${one.title} has postings, but it belongs to no ${kind}.`));
  }
  return failures;
}

// Rule 6: every line is on a subsidiary account of this company.
async function checkAccounts(company) {
  const own = await Account.find({ company, isControl: false }).distinct('_id');
  const wrong = await JournalEntry.find({ company, lines: { $elemMatch: { account: { $nin: own } } } }).select('number documentNumber').lean();
  return wrong.map((entry) => `Ledger entry ${entry.number} (${entry.documentNumber}) uses a control account, or an account of another company.`);
}

// Rules 10 and 21: the reports agree with the raw lines, and assets equal liabilities plus capital and profit.
async function checkReports(books, branches) {
  const { company } = books;
  const failures = [];
  const first = (await JournalEntry.findOne({ company }).sort('date').lean())?.date;
  if (!first) return failures;
  const monthEnds = [];
  for (let day = addDays(`${today().slice(0, 7)}-01`, -1); day >= first; day = addDays(`${day.slice(0, 7)}-01`, -1)) monthEnds.push(day);
  const everyBranch = branches.map((branch) => branch._id);
  const yearly = await Account.find({ company, isControl: false, type: { $in: ['Income', 'Expense'] } }).distinct('_id');
  const profitLines = await ledgerLines({ company, branches: everyBranch, accounts: yearly, to: today() });
  for (const [name, ids] of [['The company', everyBranch], ...branches.map((branch) => [branch.name, [branch._id]])]) {
    const ownLines = profitLines.filter((line) => ids.some((id) => id.equals(line.branch)));
    for (const to of [today(), ...monthEnds]) {
      const sheet = await balanceSheetFigures(books, { branches: ids, to });
      if (sheet.difference) failures.push(`${name}: assets differ from liabilities plus capital by ${moneyText(Math.abs(sheet.difference))} on ${dateText(to)}.`);
      const profit = -ownLines.filter((line) => line.date <= to && line.date >= accountingYear(to).startDate).reduce((sum, line) => sum + net(line), 0) || 0;
      if (profit !== sheet.netIncome) failures.push(`${name}: the net income on the balance sheet of ${dateText(to)} differs from the income statement by ${moneyText(Math.abs(profit - sheet.netIncome))}.`);
      failures.push(...notOnceOnSheet(books, sheet).map((code) => `${name}: account ${code} is not on the balance sheet of ${dateText(to)} exactly once.`));
    }
  }

  const last = (await JournalEntry.findOne({ company }).sort('-date').lean()).date;
  const { rows, earlier } = await accountBalances({ company, branches: branches.map((branch) => branch._id), from: last, to: last });
  const raw = new Map((await JournalEntry.aggregate([
    { $match: { company } }, { $unwind: '$lines' }, { $group: { _id: '$lines.account', debit: { $sum: '$lines.debit' }, credit: { $sum: '$lines.credit' } } },
  ])).map((row) => [String(row._id), net(row)]));
  let [profit, shown] = [0, earlier.closing];
  for (const { account, closing } of rows) {
    const balance = raw.get(String(account._id)) ?? 0;
    if (restartsEachYear(account)) { profit += balance; shown += closing; } else if (balance !== closing) failures.push(`${account.code} ${account.title}: the trial balance shows ${moneyText(closing)}, and its lines add up to ${moneyText(balance)}.`);
  }
  if (profit !== shown) failures.push(`Profit in the trial balance differs from the ledger by ${moneyText(Math.abs(profit - shown))}.`);
  return failures;
}

// Rule 22: from go-live, Opening balance equity is zero in every branch.
export async function checkOpeningEquity({ company, accounts, goLive }, branches, to = today()) {
  if (!goLive || goLive > to) return [];
  const rows = await JournalEntry.aggregate([
    { $match: { company, date: { $lte: to }, 'lines.account': accounts.openingEquity } }, { $unwind: '$lines' }, { $match: { 'lines.account': accounts.openingEquity } },
    { $group: { _id: '$branch', debit: { $sum: '$lines.debit' }, credit: { $sum: '$lines.credit' } } },
  ]);
  const { title } = await Account.findById(accounts.openingEquity).lean();
  return rows.filter(net).map((row) => `${title} still holds ${moneyText(Math.abs(net(row)))} ${net(row) > 0 ? 'debit' : 'credit'} in ${branches.find((branch) => branch._id.equals(row._id)).name}. The accountant clears it with a closing voucher.`);
}

// Every account with a balance is on the balance sheet once, with that balance. The settlement accounts of the branches are one line together.
function notOnceOnSheet({ accounts: { branchSettlement } }, sheet) {
  const placed = new Map();
  for (const { sign, groups } of [sheet.assets, sheet.liabilities, sheet.capital]) {
    const rows = groups.flatMap((group) => [...group.rows, ...group.moved.flatMap((part) => part.rows)]).filter((row) => row.account);
    for (const { account, amount } of rows) placed.set(String(account._id), [...(placed.get(String(account._id)) ?? []), sign * amount]);
  }
  return sheet.balances.filter(({ account, closing }) => closing && !restartsEachYear(account) && !account.path.some((id) => id.equals(branchSettlement)))
    .filter(({ account, closing }) => { const found = placed.get(String(account._id)) ?? []; return found.length !== 1 || found[0] !== closing; }).map(({ account }) => account.code);
}

// The figures of a closed period are still those that it was closed with.
async function checkClosedPeriods(books, branches) {
  const failures = [];
  const NAMES = { profit: 'net profit', assets: 'assets', liabilities: 'liabilities', capital: 'capital' };
  for (const period of await CalendarPeriod.find({ company: books.company, closed: true, closing: { $ne: null } }).sort('startDate').lean()) {
    const now = await periodFigures(books, branches.map((branch) => branch._id), period);
    for (const [key, name] of Object.entries(NAMES)) if (now[key] !== period.closing[key]) failures.push(`${period.name} is closed, but its ${name} changed from ${moneyText(period.closing[key])} to ${moneyText(now[key])}. If something was posted in an earlier period, reopen ${period.name}, then close the periods again in order.`);
  }
  return failures;
}

// Without a period nothing can be posted, so the next one must be there in time.
async function checkNextPeriod(company) {
  const last = await CalendarPeriod.findOne({ company }).sort('-endDate').lean();
  return last && last.endDate <= addDays(today(), 30) ? [`The last calendar period ends on ${dateText(last.endDate)}. Add the next one, or nothing can be posted after that day.`] : [];
}

export async function runSelfCheck(company) {
  const books = await Books.find(company ? { company } : {}).lean();
  const results = [];
  for (const one of books) results.push(await SelfCheck.create({ company: one.company, ...await checkBooks(one) }));
  return results;
}

// Runs every night at 2 o'clock in Pakistan, and at the start when the last check is more than a day old.
export async function startNightlyCheck() {
  const run = () => runSelfCheck().catch((error) => console.error('The nightly check of the books failed to run.', error));
  const day = 24 * 60 * 60 * 1000;
  const untilTwo = (Date.parse(`${addDays(today(), 1)}T02:00:00+05:00`) - Date.now()) % day;
  setTimeout(() => { run(); setInterval(run, day).unref(); }, untilTwo).unref();
  if (!await SelfCheck.exists({ at: { $gt: new Date(Date.now() - day) } })) await run();
}
