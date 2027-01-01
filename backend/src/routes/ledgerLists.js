// The small lists of the ledger. Each one says only what its form holds and what must be checked.
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { companyOf, openBooks } from '../ledger/books.js';
import { closePeriod, closingChecklist, reopeningWarnings, splitPeriod } from '../ledger/closing.js';
import { chequesOf, inBook } from '../ledger/cheques.js';
import { closeBooks } from '../ledger/moneyCheck.js';
import { isUnder, postDocument, whyClosed } from '../ledger/posting.js';
import { mustBeFreePrefix } from '../ledger/prefixes.js';
import { recordChange } from '../lib/audit.js';
import { dateText, today } from '../lib/dates.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { MAX_RATE, moneyText, rateText } from '../lib/money.js';
import { amount, day, id, optionalDay, optionalText, text } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { Books } from '../models/Books.js';
import { Branch } from '../models/Branch.js';
import { ChequeBook } from '../models/ChequeBook.js';
import { Company } from '../models/Company.js';
import { CompanyGroup } from '../models/CompanyGroup.js';
import { JournalEntry } from '../models/JournalEntry.js';
import { BudgetPeriod, CalendarPeriod, CostCentre, Currency, ExchangeRate, PeriodClosing, VOUCHER_KINDS, VoucherType } from '../models/lists.js';
import { OPENING_CHEQUE_STATUSES, OpeningCheque } from '../models/OpeningCheque.js';
import { Party } from '../models/Party.js';
import { Receipt } from '../models/Receipt.js';
import { User } from '../models/User.js';
import { Voucher } from '../models/Voucher.js';
import { needsReason, recordRoutes } from './records.js';

const dates = { startDate: day('Start date'), endDate: day('End date') };
const inOrder = [(input) => input.startDate <= input.endDate, { path: ['endDate'], message: 'The end date must be the same as or after the start date.' }];
const yes = (value) => (value ? 'Yes' : 'No');
const inUse = (message) => { throw new AppError(409, message); };
const currencyCode = (label) => z.string(`${label} is required.`).regex(/^[A-Z]{3}$/, `${label} is required.`);

const periodText = (period) => ({
  'Calendar period': period.name, Description: period.description, 'Start date': dateText(period.startDate), 'End date': dateText(period.endDate), Closed: yes(period.closed),
  ...(period.closing && {
    'Net profit when closed': moneyText(period.closing.profit), 'Assets when closed': moneyText(period.closing.assets), 'Liabilities when closed': moneyText(period.closing.liabilities), 'Capital when closed': moneyText(period.closing.capital),
    'Warnings accepted': period.closing.warnings.join(' '),
  }),
});
const calendarPeriods = recordRoutes({
  right: 'calendar-periods',
  what: 'calendar period',
  model: CalendarPeriod,
  schema: z.object({ name: text('Calendar period', 50), description: optionalText('Description', 500), ...dates, closed: z.boolean(), accepted: z.boolean().default(false) }).refine(...inOrder), // `accepted`: the warnings of the checklist were read
  text: periodText,
  reference: 'name',
  searchIn: ['name', 'description'],
  sort: { startDate: -1 },
  async prepare({ session, request, books, input, record, reason }) {
    const { startDate, endDate, closed } = input;
    const other = await CalendarPeriod.findOne({ company: books.company, _id: { $ne: record?._id }, startDate: { $lte: endDate }, endDate: { $gte: startDate } }).session(session);
    if (other) throw fieldError('startDate', `These dates overlap ${other.name}, which runs from ${dateText(other.startDate)} to ${dateText(other.endDate)}.`);
    if (record && (record.startDate !== startDate || record.endDate !== endDate)) {
      if (record.closed) throw fieldError('startDate', `${record.name} is closed, so its dates cannot change. Reopen it first.`);
      if (await hasEntries(session, record)) throw fieldError('startDate', 'Entries are already posted in this period, so its dates cannot change.');
    }
    const wasClosed = Boolean(record?.closed);
    if (closed === wasClosed) return;
    const right = closed ? 'calendar-periods:lock' : 'calendar-periods:unlock';
    if (!request.rights.includes(right)) throw new AppError(403, `You do not have the right to ${closed ? 'close' : 'reopen'} a period. Ask your administrator if you need it.`);
    if (closed) {
      input.closing = await closePeriod(books, { _id: record?._id, startDate, endDate }, input.accepted);
      return;
    }
    needsReason(reason);
    input.closing = null;
    return reopeningWarnings(session, record);
  },
  async canDelete({ session, record }) {
    if (record.closed) inUse(`${record.name} is closed, so it cannot be deleted. Reopen it first.`);
    if (await hasEntries(session, record)) inUse(`Entries are posted in ${record.name}, so it cannot be deleted. Close it instead.`);
  },
});
// What to look at before closing a period, or before reopening one.
calendarPeriods.get('/:id/checklist', requireRight('calendar-periods:lock', 'calendar-periods:unlock'), async (request, response) => {
  const period = await CalendarPeriod.findOne({ _id: request.params.id, company: companyOf(request) }).lean();
  if (!period) throw notFound('calendar period');
  if (period.closed) response.json({ refusals: [], warnings: (await reopeningWarnings(null, period)).map((text) => ({ text })) });
  else response.json(await closingChecklist(await Books.findOne({ company: period.company }).lean(), period));
});
calendarPeriods.post('/:id/split', requireRight('calendar-periods:update'), async (request, response) => {
  response.json({ count: await inTransaction(async (session) => {
    const books = await openBooks(session, request);
    const period = await loadForEdit(session, CalendarPeriod, request.params.id, request.body?.version, 'calendar period');
    if (!period.company.equals(books.company)) throw notFound('calendar period');
    return splitPeriod(session, request, period, periodText);
  }) });
});
const hasEntries = (session, { company, startDate, endDate }) => JournalEntry.exists({ company, date: { $gte: startDate, $lte: endDate } }).session(session);

const periodClosing = recordRoutes({
  right: 'period-closing',
  what: 'period closing',
  model: PeriodClosing,
  schema: z.object({ account: id('Subsidiary account'), title: text('Period title', 100), ...dates }).refine(...inOrder),
  async text(closing, session) {
    const account = await Account.findById(closing.account).session(session);
    return { 'Subsidiary account': account && `${account.code} ${account.title}`, 'Period title': closing.title, 'Start date': dateText(closing.startDate), 'End date': dateText(closing.endDate) };
  },
  reference: 'title',
  searchIn: ['title'],
  sort: { startDate: -1, title: 1 },
  populate: { path: 'account', select: 'code title' },
  async prepare({ session, books, input, record, reason }) {
    if (!await Account.exists({ _id: input.account, company: books.company, isControl: false }).session(session)) throw fieldError('account', 'Choose a subsidiary account from the list.');
    if (record) needsReason(reason);
  },
  canDelete: ({ reason }) => needsReason(reason), // this opens the dates again
});

const budgetPeriods = recordRoutes({
  right: 'budget-periods',
  what: 'budget period',
  model: BudgetPeriod,
  schema: z.object({ name: text('Budget period', 50), ...dates, fiscalYear: z.boolean() }).refine(...inOrder),
  text: (period) => ({ 'Budget period': period.name, 'Start date': dateText(period.startDate), 'End date': dateText(period.endDate), 'Fiscal year': yes(period.fiscalYear) }),
  reference: 'name',
  searchIn: ['name'],
  sort: { startDate: -1, name: 1 },
  async canDelete({ session, record }) {
    const used = await Account.countDocuments({ 'budgets.period': record._id }).session(session);
    if (used) inUse(`${used} ${used === 1 ? 'account has a budget' : 'accounts have budgets'} for ${record.name}. Remove those budgets first.`);
  },
});

const costCentres = recordRoutes({
  right: 'cost-centres',
  what: 'cost centre',
  model: CostCentre,
  schema: z.object({ code: text('Code', 20), title: text('Title'), description: optionalText('Description', 500) }),
  text: (centre) => ({ Code: centre.code, Title: centre.title, Description: centre.description }),
  reference: 'code',
  searchIn: ['code', 'title', 'description'],
  sort: { code: 1 },
  async canDelete({ session, record }) {
    if (await Receipt.exists({ costCentre: record._id }).session(session)) inUse(`${record.title} is used by saved receipts, so it cannot be deleted.`);
  },
});

const typeUsed = async (session, record) => await Voucher.exists({ type: record._id }).session(session) || Receipt.exists({ type: record._id }).session(session);
const typeFields = { title: text('Title', 100), prefix: text('Prefix', 6).toUpperCase().regex(/^[A-Z]+$/, 'Use letters only, such as JV.') };
const typeText = (type) => ({ Title: type.title, Prefix: type.prefix, 'Voucher type': type.kind });
const voucherType = {
  what: 'voucher type',
  model: VoucherType,
  reference: 'title',
  searchIn: ['title', 'prefix', 'kind'],
  sort: { title: 1 },
  async prepare({ session, books, input, record }) {
    await mustBeFreePrefix(session, books, input.prefix, 'prefix', { type: record?._id });
    if (!record) return;
    const used = record.standard || await typeUsed(session, record);
    if (used && record.kind !== input.kind) throw fieldError('kind', `${record.title} is already in use, so its voucher type cannot change. Add a new one instead.`);
    if (used && input.bank !== undefined && record.bank !== input.bank) throw fieldError('bank', `${record.title} is already in use, so this cannot change. Add a new one instead.`);
  },
  async canDelete({ session, record }) {
    if (record.standard) inUse(`The system uses ${record.title} itself, so it cannot be deleted. You can change its title and prefix.`);
    if (await typeUsed(session, record)) inUse(`${record.title} is used by saved vouchers, so it cannot be deleted.`);
    if (await User.exists({ voucherTypes: record._id }).session(session)) inUse(`${record.title} is assigned to a user. Remove it on the user's page first.`);
  },
};
const voucherTypes = recordRoutes({
  ...voucherType,
  right: 'voucher-types',
  schema: z.object({ ...typeFields, kind: z.enum(VOUCHER_KINDS, 'Voucher type is required.'), ticket: z.boolean() }),
  text: (type) => ({ ...typeText(type), Ticket: yes(type.ticket) }),
});
// The types of receipts and payments. WizPK calls them allocation vouchers.
const allocationVoucherTypes = recordRoutes({
  ...voucherType,
  right: 'allocation-voucher-types',
  schema: z.object({ ...typeFields, kind: z.enum(['Payment', 'Receipt'], 'Allocation type is required.'), bank: z.boolean() }),
  text: (type) => ({ ...typeText(type), 'Bank voucher': yes(type.bank) }),
  limit: () => ({ kind: { $in: ['Payment', 'Receipt'] } }),
});

const chequeNumber = (label) => text(label, 15).regex(/^\d+$/, 'Use digits only, such as 000101.');
const chequeBooks = recordRoutes({
  right: 'cheque-books',
  what: 'cheque book',
  model: ChequeBook,
  schema: z.object({ date: optionalDay, account: id('Subsidiary account'), from: chequeNumber('From'), to: chequeNumber('To'), current: z.boolean() })
    .refine((input) => Number(input.from) <= Number(input.to), { path: ['to'], message: 'The last number must be the same as or above the first one.' }),
  async text(book, session) {
    const account = await Account.findById(book.account).session(session);
    return { Date: dateText(book.date), 'Subsidiary account': `${account?.code} ${account?.title}`, From: book.from, To: book.to, 'Current cheque book': yes(book.current) };
  },
  reference: 'from',
  searchIn: ['from', 'to'],
  sort: { current: -1, date: -1, _id: -1 },
  populate: { path: 'account', select: 'code title' },
  async prepare({ session, request, books, input, record }) {
    const account = await Account.findOne({ _id: input.account, company: books.company, isControl: false }).session(session);
    if (!account || !isUnder(account, books.accounts.bank)) throw fieldError('account', 'Choose a bank account from the list.');
    const others = await ChequeBook.find({ account: account._id, _id: { $ne: record?._id } }).session(session);
    const overlap = others.find((book) => Number(book.from) <= Number(input.to) && Number(book.to) >= Number(input.from));
    if (overlap) throw fieldError('from', `These numbers overlap the book from ${overlap.from} to ${overlap.to}.`);
    if (record) {
      const lost = (await chequesOf(session, record)).find((number) => !record.account.equals(account._id) || !inBook(input, number));
      if (lost) throw fieldError('from', `Cheque ${lost} of this book is already used, so the book must keep it.`);
    }
    const old = input.current && others.find((book) => book.current);
    if (!old) return;
    await old.set({ current: false }).save({ session });
    await recordChange(session, request, { module: 'Cheque book', reference: old.from, document: old._id, before: { 'Current cheque book': 'Yes' }, after: { 'Current cheque book': 'No' }, reason: 'Another book became the current one' });
  },
  async canDelete({ session, record }) {
    const [used] = await chequesOf(session, record);
    if (used) inUse(`Cheque ${used} of this book is already used, so the book cannot be deleted.`);
  },
});

// The cheques that the bank had not cleared at go-live. The opening balance already counts them, so only a bounce posts something.
const openingCheques = recordRoutes({
  right: 'opening-cheques',
  what: 'cheque from before go-live',
  model: OpeningCheque,
  schema: z.object({
    branch: id('Branch'), account: id('Bank account'), party: id('Customer or supplier'), out: z.boolean(), number: text('Cheque number', 50), date: day('Cheque date'),
    amount: amount('Amount').min(1, 'Enter an amount above zero.'), status: z.enum(OPENING_CHEQUE_STATUSES, 'Cheque status is required.'), statusDate: optionalDay, description: optionalText('Description', 500),
  }),
  async text(cheque, session) {
    const [branch, account, party] = [await Branch.findById(cheque.branch).session(session), await Account.findById(cheque.account).session(session), await Party.findById(cheque.party).session(session)];
    return {
      Branch: branch?.name, 'Bank account': `${account?.code} ${account?.title}`, [cheque.out ? 'Paid to' : 'Received from']: party?.name, 'Cheque number': cheque.number, 'Cheque date': dateText(cheque.date),
      Amount: moneyText(cheque.amount), 'Cheque status': cheque.status, 'Cleared or bounced on': dateText(cheque.statusDate), Description: cheque.description,
    };
  },
  reference: 'number',
  searchIn: ['number', 'description'],
  sort: { date: 1, _id: 1 },
  populate: [{ path: 'account', select: 'code title' }, { path: 'party', select: 'name' }],
  async prepare({ session, request, books, input, record, reason }) {
    if (!books.goLive) throw new AppError(422, 'Set the go-live date on the Account setup page first.');
    if (record?.status === 'Bounced') throw new AppError(409, `Cheque ${record.number} bounced, so it can only be viewed.`);
    if (record?.status === 'Cleared') {
      const fixed = ['branch', 'account', 'party', 'out', 'number', 'date', 'amount'].some((field) => String(record[field]) !== String(input[field]));
      if (fixed) throw new AppError(409, `Cheque ${record.number} was marked as cleared by the bank. Set its status back first.`);
      if (input.status !== 'Cleared') needsReason(reason);
    }
    if (record && record.amount !== input.amount) needsReason(reason);
    if (!request.branches.some((branch) => branch._id.equals(input.branch) && branch.company._id.equals(books.company))) throw fieldError('branch', 'Choose a branch from the list.');
    const account = await Account.findOne({ _id: input.account, company: books.company, isControl: false }).session(session);
    if (!account || !isUnder(account, books.accounts.bank)) throw fieldError('account', 'Choose a bank account from the list.');
    const party = await Party.findOne({ _id: input.party, company: books.company, kind: { $in: ['customer', 'supplier'] } }).session(session);
    if (!party) throw fieldError('party', 'Choose a customer or supplier from the list.');
    // shortcut: only cheques in company currency, add the rate of the bank account when a foreign one has old cheques
    const { currency } = request.branch.company;
    if (account.currency !== currency) throw fieldError('account', `Only cheques of accounts in ${currency} can be entered here.`);
    if ((await Account.findById(party.account).session(session)).currency !== currency) throw fieldError('party', `Only customers and suppliers in ${currency} can be entered here.`);
    if (input.date >= books.goLive) throw fieldError('date', `This date must be before go-live, ${dateText(books.goLive)}. Enter later cheques as receipts.`);
    const twin = await OpeningCheque.findOne({ account: account._id, number: input.number, out: input.out, _id: { $ne: record?._id } }).session(session);
    if (twin) throw fieldError('number', `Cheque ${input.number} of this account is already in the list.`);
    const isDone = ['Cleared', 'Bounced'].includes(input.status);
    if (!isDone) input.statusDate = '';
    else if (!input.statusDate || input.statusDate < books.goLive || input.statusDate > today()) throw fieldError('statusDate', `Enter the day of the bank statement, from ${dateText(books.goLive)} to today.`);
    if (input.status !== 'Bounced') return;
    if (!record) throw fieldError('status', 'Save the cheque as Processing first. After that it can bounce.');
    needsReason(reason);
    const closed = await whyClosed(session, books, 'receipt', input.statusDate, [account._id, party.account]);
    if (closed) throw fieldError('statusDate', closed);
  },
  // What the cheque settled is owed again: P25 and P26 in the rulebook.
  async finish({ session, request, books, reason, saved }) {
    if (saved.status !== 'Bounced') return {};
    const { account: partyAccount } = await Party.findById(saved.party).session(session);
    const description = `Cheque ${saved.number} from before go-live bounced`;
    const side = (account, balance) => ({ account, debit: Math.max(0, balance), credit: Math.max(0, -balance), description });
    const balance = saved.out ? -saved.amount : saved.amount;
    const entries = await postDocument(session, request, books, {
      kind: 'receipt', returned: true, typeName: 'Bounced cheque', document: saved._id, documentNumber: `CHQ-${saved.number}`, documentDate: saved.statusDate, date: saved.statusDate, version: 1, reason,
      entries: [{ branch: request.branches.find((branch) => branch._id.equals(saved.branch)), lines: [side(partyAccount, balance), side(saved.account, -balance)] }],
    });
    return { warnings: await closeBooks(session, books), version: 1, entries: entries.map((entry) => entry.number) };
  },
  canDelete({ record }) {
    if (['Cleared', 'Bounced'].includes(record.status)) inUse(`Cheque ${record.number} is ${record.status.toLowerCase()}, so it cannot be deleted.`);
  },
});

// Where a currency is the main one, or null.
async function mainCurrencyOf(session, code) {
  for (const model of [CompanyGroup, Company, Branch]) {
    const found = await model.findOne({ currency: code }).session(session);
    if (found) return found.name;
  }
  return null;
}

const currencies = recordRoutes({
  right: 'currencies',
  what: 'currency',
  model: Currency,
  shared: true,
  schema: z.object({
    name: text('Name', 100),
    code: text('Code', 3).toUpperCase().regex(/^[A-Z]{3}$/, 'Enter the three-letter code, like PKR.'),
    symbol: text('Symbol', 10),
    precision: z.number('Precision is required.').int('Enter 0, 1, 2 or 3.').min(0, 'Enter 0, 1, 2 or 3.').max(3, 'Enter 0, 1, 2 or 3.'),
    decimalSeparator: optionalText('Decimal separator', 1),
    thousandSeparator: optionalText('Thousand separator', 1),
    effectiveDate: day('Effective date'),
    active: z.boolean(),
    description: optionalText('Description', 500),
  }),
  text: (currency) => ({
    Name: currency.name, Code: currency.code, Symbol: currency.symbol, Precision: currency.precision, 'Decimal separator': currency.decimalSeparator,
    'Thousand separator': currency.thousandSeparator, 'Effective date': dateText(currency.effectiveDate), Active: yes(currency.active), Description: currency.description,
  }),
  reference: 'code',
  searchIn: ['name', 'code'],
  sort: { active: -1, name: 1 },
  async prepare({ session, input, record }) {
    if (!record) return;
    if (record.code !== input.code) throw fieldError('code', 'The code cannot change after saving. Add a new currency instead.');
    if (record.precision !== input.precision && await Account.exists({ currency: record.code }).session(session)) {
      throw fieldError('precision', `Accounts are already kept in ${record.code}, so its precision cannot change.`);
    }
    const owner = !input.active && await mainCurrencyOf(session, record.code);
    if (owner) throw fieldError('active', `${record.code} is the currency of ${owner}, so it must stay active.`);
  },
  async canDelete({ session, record: { code } }) {
    const owner = await mainCurrencyOf(session, code);
    if (owner) inUse(`${code} is the currency of ${owner}, so it cannot be deleted.`);
    if (await Account.exists({ currency: code }).session(session)) inUse(`Accounts are kept in ${code}, so it cannot be deleted. Make it inactive instead.`);
    if (await ExchangeRate.exists({ $or: [{ from: code }, { to: code }] }).session(session)) inUse(`${code} has exchange rates. Delete them first, or make the currency inactive instead.`);
  },
});

const exchangeRates = recordRoutes({
  right: 'exchange-rates',
  what: 'exchange rate',
  model: ExchangeRate,
  shared: true,
  schema: z.object({
    from: currencyCode('From currency'),
    to: currencyCode('To currency'),
    rate: z.number('Factor is required.').int('Enter a number with at most 6 decimals.').min(1, 'The factor must be above zero.').max(MAX_RATE, 'This factor is too large.'),
    startDate: day('Start date'),
  }).refine((input) => input.from !== input.to, { path: ['to'], message: 'Choose a different currency from the first one.' }),
  text: (rate) => ({ 'From currency': rate.from, 'To currency': rate.to, Factor: rateText(rate.rate), 'Starts on': dateText(rate.startDate) }),
  reference: 'from',
  searchIn: ['from', 'to'],
  sort: { from: 1, to: 1, startDate: -1 },
  async prepare({ session, input }) {
    for (const field of ['from', 'to']) {
      if (!await Currency.exists({ code: input[field], active: true }).session(session)) throw fieldError(field, `${input[field]} is not an active currency. Activate it on the Currencies page first.`);
    }
  },
});

export const LEDGER_LISTS = {
  'calendar-periods': calendarPeriods,
  'period-closing': periodClosing,
  'budget-periods': budgetPeriods,
  'cost-centres': costCentres,
  'voucher-types': voucherTypes,
  'allocation-voucher-types': allocationVoucherTypes,
  'cheque-books': chequeBooks,
  'opening-cheques': openingCheques,
  currencies,
  'exchange-rates': exchangeRates,
};
