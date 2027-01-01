// What has to be done now: money to collect, to pay or to give back, cheques to clear, messages to send, and faults in the books.
// Nobody marks one as read. It is open while the books say so, and it comes back when the work is undone, such as by a bounced cheque.
import { addTerm, dateText, today } from '../lib/dates.js';
import { moneyText } from '../lib/money.js';
import { Account } from '../models/Account.js';
import { Branch } from '../models/Branch.js';
import { Currency } from '../models/lists.js';
import { Message } from '../models/Message.js';
import { Notification } from '../models/Notification.js';
import { OpeningCheque } from '../models/OpeningCheque.js';
import { Party } from '../models/Party.js';
import { Receipt } from '../models/Receipt.js';
import { CreditTerm } from '../models/sharedLists.js';
import { SelfCheck } from '../models/SelfCheck.js';
import { openItems } from './allocations.js';
import { unclearedDocuments } from './closing.js';
import { groupBy, total } from './partyReports.js';
import { PURPOSES } from './purposes.js';

// `page` is where the work is done and whose right shows it, and `use` the ready-made messages that fit.
export const KINDS = {
  'customer-payment': { title: 'Customer payment', page: 'customer-receipts', use: 'Customer payment' },
  'supplier-payment': { title: 'Supplier payment', page: 'supplier-payments', use: 'Supplier payment' },
  'give-back': { title: 'Money to give back', page: 'customer-payments', use: 'Money to give back' },
  cheque: { title: 'Cheque to clear' },
  message: { title: 'WhatsApp message to send', page: 'whatsapp-messages' },
  books: { title: 'Fault in the books', page: 'self-check' },
};

// ---------- What the books say ----------
// shortcut: every open item and bank line of the company is read again after each change, keep them per party when that takes more than a second
async function readFacts(books, lastCheck) {
  const { company } = books;
  const [parties, currencies, branches, messages] = await Promise.all([
    Party.find({ company, kind: { $in: ['customer', 'supplier'] } }).select('kind code name account creditTerm').populate('creditTerm').lean(),
    Currency.find().select('code precision').lean(), Branch.find({ company }).select('name').lean(),
    Message.find({ company, state: 'waiting' }).sort('createdAt').lean(),
  ]);
  const accounts = parties.map((party) => party.account);
  const [records, items, cheques] = await Promise.all([Account.find({ _id: { $in: accounts } }).select('currency').lean(), openItems({ accounts, to: today() }), unclearedDocuments(books, branches.map((branch) => branch._id), today())]);
  const currencyOf = new Map(records.map((account) => [String(account._id), account.currency]));
  const precisions = new Map(currencies.map((one) => [one.code, one.precision]));
  const byAccount = groupBy(items, (item) => String(item.account));
  const ids = cheques.map((row) => row._id);
  const sources = new Map([...await Receipt.find({ _id: { $in: ids } }).select('purpose party').lean(), ...await OpeningCheque.find({ _id: { $in: ids } }).select('party').lean()].map((one) => [String(one._id), one]));
  const own = await Account.findById(books.accounts.cash).select('currency').lean();
  return {
    day: today(), currency: own.currency, precisions, branches,
    parties: parties.filter((party) => byAccount.has(String(party.account))).map((party) => ({ ...party, currency: currencyOf.get(String(party.account)), items: byAccount.get(String(party.account)) })),
    cheques: cheques.map((row) => ({ ...row, purpose: sources.get(row._id)?.purpose, party: sources.get(row._id)?.party ?? null })),
    messages, lastCheck,
  };
}

// ---------- The rules ----------
const isIn = (branches) => (item) => branches.some((branch) => String(branch) === String(item.branch));
const owes = (items, side) => total(items, (item) => (item.side === side ? item.open : -item.open));

// What a party owes (`side` debit) or is owed (credit), for somebody who works in `branches`: never more than it is in all branches together,
// because money that we hold in one branch counts in the other. Free credits count against the oldest documents, only to find the dates.
function standing(party, side, branches, day) {
  const own = party.items.filter(isIn(branches));
  const amount = Math.min(owes(own, side), owes(party.items, side));
  if (amount <= 0) return null;
  const documents = own.filter((item) => item.side === side).sort((a, b) => (a.documentDate < b.documentDate ? -1 : a.documentDate > b.documentDate ? 1 : 0));
  let covered = total(documents, (item) => item.open) - amount;
  const left = documents.map((item) => { const part = Math.min(covered, item.open); covered -= part; return { date: item.documentDate, open: item.open - part }; }).filter((item) => item.open);
  if (side === 'credit') return { amount, since: left[0].date };
  const dueOn = (date) => (party.creditTerm ? addTerm(date, party.creditTerm) : date);
  const due = left.map((item) => dueOn(item.date)).sort()[0];
  return { amount, since: left[0].date, due, overdue: total(left.filter((item) => dueOn(item.date) < day), (item) => item.open) };
}
// Only money from a refund has to be given back. An advance stays with us.
function toGiveBack(party, branches) {
  const own = party.items.filter(isIn(branches));
  const refunds = (items) => items.filter((item) => item.side === 'credit' && item.kind === 'refund');
  const paid = total(party.items.filter((item) => item.side === 'debit' && item.kind === 'receipt'), (item) => item.open);
  const amount = Math.min(total(refunds(own), (item) => item.open), total(refunds(party.items), (item) => item.open) - paid, owes(own, 'credit'), owes(party.items, 'credit'));
  return amount > 0 ? { amount, since: refunds(own).map((item) => item.documentDate).sort()[0] } : null;
}
const RULES = {
  'customer-payment': ['customer', (party, branches, day) => standing(party, 'debit', branches, day)],
  'supplier-payment': ['supplier', (party, branches, day) => standing(party, 'credit', branches, day)],
  'give-back': ['customer', toGiveBack],
};

// Everything that is open for somebody who works in `branches`.
function openFor(facts, branches) {
  const nameOf = (id) => facts.branches.find((branch) => branch._id.equals(id))?.name ?? '';
  const rows = [];
  for (const [kind, [partyKind, rule]] of Object.entries(RULES)) {
    for (const party of facts.parties.filter((one) => one.kind === partyKind)) {
      const found = rule(party, branches, facts.day);
      if (!found) continue;
      const side = kind === 'customer-payment' ? 'debit' : 'credit';
      const parts = branches.map((id) => ({ name: nameOf(id), amount: owes(party.items.filter(isIn([id])), side) })).filter((part) => part.amount); // below zero when that branch holds money of the party
      rows.push({ key: `${kind}:${party._id}`, kind, right: `${KINDS[kind].page}:view`, party: party._id, title: party.name, detail: '', ...found, currency: party.currency, parts: parts.length > 1 ? parts : [] });
    }
  }
  const names = new Map(facts.parties.map((party) => [String(party._id), party.name]));
  for (const cheque of facts.cheques) {
    const waits = cheque.waits.filter(isIn(branches)); // a transfer can wait at two banks, in two branches
    if (!waits.length) continue;
    const page = cheque.purpose ? PURPOSES[cheque.purpose].page : 'opening-cheques';
    rows.push({
      key: `cheque:${cheque._id}`, kind: 'cheque', right: `${page}:view`, party: cheque.party, branch: waits.length > 1 ? null : waits[0].branch, title: [cheque.number, cheque.chequeNumber && `cheque ${cheque.chequeNumber}`].filter(Boolean).join(', ') || 'Card payment',
      detail: `${waits.length > 1 ? 'Transfer' : waits[0].balance > 0 ? 'Received' : 'Paid'}${names.has(String(cheque.party)) ? `, ${names.get(String(cheque.party))}` : ''}`, amount: Math.abs(waits[0].balance), currency: facts.currency, since: cheque.date, link: cheque.purpose ? `/${page}/${cheque._id}` : '/opening-cheques', parts: [],
    });
  }
  for (const message of facts.messages.filter(isIn(branches))) rows.push({ key: `message:${message._id}`, kind: 'message', right: 'whatsapp-messages:view', party: message.party, branch: message.branch, document: message._id, title: `Message regarding "${message.title}" to ${message.receiver} on +${message.number}`, detail: `Written by ${message.preparedBy}`, since: today(message.createdAt), parts: [] });
  const faults = facts.lastCheck?.failures.length;
  if (faults) rows.push({ key: 'books', kind: 'books', right: 'self-check:view', title: `The check of the books found ${faults === 1 ? '1 fault' : `${faults} faults`}`, detail: facts.lastCheck.failures[0], since: today(facts.lastCheck.at), link: '/', parts: [] });
  const order = ({ kind, due, since }) => `${{ books: 0, message: 1 }[kind] ?? 2} ${due ?? since}`;
  return rows.map((row) => ({ ...row, precision: facts.precisions.get(row.currency) ?? 2 })).sort((a, b) => (order(a) < order(b) ? -1 : 1));
}

// ---------- Reading them ----------
const running = new Map(); // company: { stamp, facts }, where `facts` is a promise

// The facts are read again only after something was saved, on a new day, or after a new check of the books.
async function factsOf(books) {
  const key = String(books.company);
  const lastCheck = await SelfCheck.findOne({ company: books.company }).sort('-at').lean();
  const lastTerm = await CreditTerm.findOne().sort('-updatedAt').select('updatedAt').lean(); // all companies share the credit terms, and only one of them counts its turn
  const stamp = `${books._id} ${books.turn} ${today()} ${lastCheck?._id} ${lastTerm?.updatedAt.getTime()}`;
  const last = running.get(key);
  if (last?.stamp === stamp) return last.facts;
  const facts = (async () => {
    await last?.facts.catch(() => {}); // one after another, so that an older result never writes over a newer one
    const found = await readFacts(books, lastCheck);
    await keepHistory(books.company, openFor(found, found.branches.map((branch) => branch._id)));
    return found;
  })();
  running.set(key, { stamp, facts });
  facts.catch(() => { if (running.get(key)?.facts === facts) running.delete(key); });
  return facts;
}

async function keepHistory(company, open) {
  const now = new Date();
  const known = new Map((await Notification.find({ company, $or: [{ doneAt: null }, { key: { $in: open.map((row) => row.key) } }] }).lean()).map((one) => [one.key, one]));
  const writes = [];
  for (const { key, kind, right, branch = null, party = null, title, detail, amount = null, currency = '' } of open) {
    const old = known.get(key);
    known.delete(key);
    if (old && !old.doneAt && old.amount === amount && old.title === title && old.detail === detail) continue;
    writes.push({ updateOne: { filter: { company, key }, update: { $set: { kind, right, branch, party, title, detail, amount, currency, openedAt: old && !old.doneAt ? old.openedAt : now, doneAt: null } }, upsert: true } });
  }
  for (const key of known.keys()) writes.push({ updateOne: { filter: { company, key, doneAt: null }, update: { $set: { doneAt: now } } } });
  if (writes.length) await Notification.bulkWrite(writes, { ordered: false });
}

export const openNotifications = async (books, branches) => openFor(await factsOf(books), branches);

// The amount of one party for a message, or null when nothing is open: { amount, overdue, due, since }.
export async function owedNow(books, party, kind, branches) {
  const { parties, day } = await factsOf(books);
  const found = parties.find((one) => one._id.equals(party._id));
  return found ? RULES[kind][1](found, branches, day) : null;
}

// What staff must know about the cheques of a customer before they ask for money: [{ note, sentence }].
export async function chequeNotes(books, party, branches) {
  const facts = await factsOf(books);
  const text = (amount) => `${facts.currency} ${moneyText(amount)}`;
  const waiting = facts.cheques.filter((cheque) => cheque.balance > 0 && String(cheque.party) === String(party._id) && isIn(branches)(cheque));
  const later = await Receipt.find({ company: books.company, party: party._id, branch: { $in: branches }, state: 'posted', out: false, adjustmentDate: { $gt: facts.day } }).select('number amount adjustmentDate').lean();
  return [
    ...waiting.map(({ balance }) => ({ note: `The bank has not cleared a payment of ${text(balance)} yet. The amount already counts it.`, sentence: `This already counts your payment of ${text(balance)}, which the bank has not cleared yet.` })),
    ...later.map(({ number, amount, adjustmentDate }) => ({ note: `${number} for ${text(amount)} only counts from ${dateText(adjustmentDate)}. The amount does not count it yet.`, sentence: '' })),
  ];
}
