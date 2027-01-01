// WhatsApp messages. We have no WhatsApp API: the page opens WhatsApp with the text ready, staff press send there, and then say here that it was sent.
import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { companyOf, openBooks } from '../ledger/books.js';
import { chequeNotes, KINDS, owedNow } from '../ledger/notifications.js';
import { recordChange } from '../lib/audit.js';
import { dateText, today } from '../lib/dates.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { listPage } from '../lib/list.js';
import { moneyText } from '../lib/money.js';
import { whatsAppNumber } from '../lib/phone.js';
import { check, id, optionalId, optionalText, text } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { Books } from '../models/Books.js';
import { Currency } from '../models/lists.js';
import { Message, MESSAGE_USES, MessageTemplate } from '../models/Message.js';
import { Party } from '../models/Party.js';
import { invoicePapers } from './invoicePrints.js';
import { hiddenParties } from './receipts.js';
import { recordRoutes } from './records.js';

export const messageRoutes = Router();
const [VIEW, WRITE, CLOSE] = ['view', 'create', 'update'].map((action) => `whatsapp-messages:${action}`);

export const messageTemplates = recordRoutes({
  right: 'message-templates',
  what: 'ready-made message',
  model: MessageTemplate,
  schema: z.object({ name: text('Name', 100), use: z.enum(MESSAGE_USES, 'Used for is required.'), text: text('Text', 1000), active: z.boolean() }),
  text: ({ name, use, text: words, active }) => ({ Name: name, 'Used for': use, Text: words, Active: active ? 'Yes' : 'No' }),
  reference: 'name',
  searchIn: ['name', 'text', 'use'],
  sort: { use: 1, name: 1 },
});

// The messages of the branches and parties that the user may work with.
const mine = async (request) => ({ company: companyOf(request), branch: { $in: request.assignedBranches.map((branch) => branch._id) }, party: { $nin: await hiddenParties(request) } });
async function partyFor(request, _id) {
  const party = await Party.findOne({ company: companyOf(request), kind: { $in: ['customer', 'supplier'] }, $and: [{ _id }, { _id: { $nin: await hiddenParties(request) } }] }).lean();
  if (!party) throw fieldError('party', 'Choose a customer or supplier from the list.');
  return party;
}

messageRoutes.get('/', requireRight(VIEW), async (request, response) => {
  const state = ['waiting', 'sent', 'cancelled'].includes(request.query.state) ? { state: request.query.state } : {};
  response.json(await listPage(Message, request.query, { filter: { $and: [await mine(request), state] }, searchIn: ['title', 'receiver', 'number', 'text'], sort: { createdAt: -1 } }));
});

// What the form chooses from.
messageRoutes.get('/options', requireRight(VIEW), async (request, response) => {
  const company = companyOf(request);
  const [templates, parties] = await Promise.all([
    MessageTemplate.find({ company, active: true }).sort('_id').select('name use').lean(),
    Party.find({ company, kind: { $in: ['customer', 'supplier'] }, _id: { $nin: await hiddenParties(request) } }).sort('name').select('kind code name').lean(),
  ]);
  response.json({ templates, parties });
});

const kindOf = (use) => Object.keys(KINDS).find((key) => KINDS[key].use === use);
const branchIds = (request, branch) => (branch ? [branch] : request.assignedBranches.map((one) => one._id));
const currencyOf = async (party) => (await Account.findById(party.account).select('currency').lean()).currency;
async function amountText(code, amount) {
  const { precision } = await Currency.findOne({ code }).select('precision').lean();
  return `${code} ${moneyText(amount, precision)}`;
}
// What is open now for the money that a message asks for or promises. Null when the message is not about money.
async function openNow(request, use, party, branches) {
  const kind = kindOf(use);
  if (!kind || !party) return null;
  if (!request.rights.includes(`${KINDS[kind].page}:view`)) throw new AppError(403, 'You do not have the right to see this amount. Ask your administrator if you need it.');
  return await owedNow(await Books.findOne({ company: companyOf(request) }).lean(), party, kind, branches) ?? { amount: 0 };
}
const NOTHING_OPEN = { 'Customer payment': 'does not owe anything now', 'Supplier payment': 'has nothing to be paid now', 'Money to give back': 'has nothing to be given back now' };
const nothingOpen = (use, party) => `${party.name} ${NOTHING_OPEN[use]}.`;

async function invoiceFor(request, _id) {
  const [paper] = await invoicePapers(request, [_id], { branches: request.assignedBranches });
  if (!paper) throw new AppError(422, 'Only a posted invoice can be sent to a customer. Post it first.');
  return paper;
}

// The text of a ready-made message with the words filled in, and the numbers of the receiver.
messageRoutes.get('/draft', requireRight(WRITE), async (request, response) => {
  const query = check(z.object({ template: id('Message'), party: optionalId, invoice: optionalId }), request.query);
  const company = companyOf(request);
  const template = await MessageTemplate.findOne({ _id: query.template, company }).lean();
  if (!template) throw notFound('ready-made message');
  const paper = query.invoice && await invoiceFor(request, query.invoice);
  const partyId = paper?.customer._id ?? query.party;
  const party = partyId && await partyFor(request, partyId);
  const branches = request.assignedBranches.map((one) => one._id);
  const owed = await openNow(request, template.use, party, branches);
  if (owed && !owed.amount) throw fieldError('party', nothingOpen(template.use, party));

  const branch = paper?.branch ?? request.branch;
  const words = { agency: request.branch.company.name, branch: branch.name, date: dateText(today()), name: party?.name };
  if (template.use === 'Invoice' && paper) Object.assign(words, { invoice: paper.number, date: dateText(paper.date), amount: await amountText(paper.currency, paper.bookings.reduce((sum, booking) => sum + booking.totals.customer.net, 0)) });
  if (owed) {
    const currency = await currencyOf(party);
    Object.assign(words, { amount: await amountText(currency, owed.amount), overdue: owed.overdue ? await amountText(currency, owed.overdue) : undefined, due: owed.due && dateText(owed.due) });
  }
  const numbers = (party ? [...party.contacts.map((contact) => [contact.name, contact.phone]), ['Phone 1', party.phone1], ['Phone 2', party.phone2]] : [])
    .map(([label, phone]) => ({ label, number: whatsAppNumber(phone) })).filter(({ number }) => number);
  response.json({
    receiver: party?.name ?? '', numbers, amount: owed?.amount ?? null, notes: owed && template.use === 'Customer payment' ? await chequeNotes(await Books.findOne({ company }).lean(), party, branches) : [],
    text: template.text.replace(/\{(\w+)\}/g, (word, key) => words[key] ?? word),
  });
});

// One message, with what changed since it was written.
messageRoutes.get('/:id', requireRight(VIEW), async (request, response) => {
  const message = await Message.findOne({ $and: [{ _id: request.params.id }, await mine(request)] }).lean();
  if (!message) throw notFound('message');
  let warning = '';
  let current = null;
  if (message.amount !== null && message.state === 'waiting') {
    const party = await partyFor(request, message.party);
    const { amount } = await openNow(request, message.use, party, message.coveredBranches);
    current = amount;
    if (!amount) warning = `${nothingOpen(message.use, party)} Cancel this message, unless you still want to send it.`;
    else if (amount !== message.amount) warning = `The amount is now ${await amountText(message.currency, amount)}. It was ${await amountText(message.currency, message.amount)} when this was written. Correct the text before you send it.`;
  }
  response.json({ ...message, current, warning });
});

const STATES = { waiting: 'To send', sent: 'Sent', cancelled: 'Cancelled' };
const readable = async (message) => ({
  Message: message.title, Receiver: message.receiver, 'WhatsApp number': `+${message.number}`, Text: message.text, ...(message.amount !== null && { Amount: await amountText(message.currency, message.amount) }), Status: STATES[message.state],
});
const record = (session, request, message, more) => recordChange(session, request, {
  module: 'WhatsApp message', reference: `${message.title} to ${message.receiver}`, document: message._id, branch: request.assignedBranches.find((one) => one._id.equals(message.branch)), ...more,
});
const editable = {
  receiver: text('Send to', 100),
  number: text('WhatsApp number', 30).transform(whatsAppNumber).refine(Boolean, 'Enter a full number, like 0300 1234567, or +971 50 1234567 for another country.'),
  text: text('Text', 2000).refine((value) => !/\{\w+\}/.test(value), 'Replace the words in braces, such as {amount}, with the right text.'),
};

// `amount` is the one that the form was filled in with, so a text never goes out with an amount that has changed since.
messageRoutes.post('/', requireRight(WRITE), async (request, response) => {
  const { template: templateId, amount: expected, party: partyId, invoice, ...input } = check(z.object({ template: id('Message'), party: optionalId, invoice: optionalId, amount: z.number().int().nullable(), ...editable }), request.body);
  const company = companyOf(request);
  const template = await MessageTemplate.findOne({ _id: templateId, company }).lean();
  if (!template) throw fieldError('template', 'Choose a message from the list.');
  const paper = invoice && await invoiceFor(request, invoice);
  const party = paper ? await partyFor(request, paper.customer._id) : partyId && await partyFor(request, partyId);
  const branches = request.assignedBranches.map((one) => one._id);
  const owed = await openNow(request, template.use, party, branches);
  if (kindOf(template.use) && !party) throw fieldError('party', 'Choose the customer or supplier that this message is about.');
  const currency = owed && await currencyOf(party);
  if (owed && !owed.amount) throw fieldError('party', nothingOpen(template.use, party));
  if (owed && owed.amount !== expected) throw fieldError('text', `The amount is now ${await amountText(currency, owed.amount)}. Choose the message again to get the right text.`);
  const saved = await inTransaction(async (session) => {
    await openBooks(session, request); // so that the notifications are worked out again
    const [message] = await Message.create([{
      ...input, company, branch: paper?.branch._id ?? request.branch._id, party: party?._id ?? null, invoice: paper?._id ?? null, title: template.name, use: template.use, preparedBy: request.user.displayName,
      ...(owed && { amount: owed.amount, currency, coveredBranches: branches }),
    }], { session });
    await record(session, request, message, { before: null, after: await readable(message) });
    return message;
  });
  response.status(201).json({ _id: saved._id, version: saved.__v, number: saved.number, text: saved.text });
});

// Changes one message that was not sent yet.
async function change(request, work) {
  const allowed = await mine(request);
  return inTransaction(async (session) => {
    await openBooks(session, request);
    const message = await loadForEdit(session, Message, request.params.id, request.body?.version, 'message');
    if (!await Message.exists({ $and: [{ _id: message._id }, allowed] }).session(session)) throw notFound('message');
    if (message.state !== 'waiting') throw new AppError(409, `This message was already ${message.state} by ${message.closedBy}.`);
    const before = await readable(message);
    const more = work(message);
    await message.save({ session });
    await record(session, request, message, { before, after: await readable(message), ...more });
    return { _id: message._id, version: message.__v, number: message.number, text: message.text };
  });
}
messageRoutes.put('/:id', requireRight(CLOSE), async (request, response) => {
  const { current, ...input } = check(z.object({ ...editable, current: z.number().int().nullable() }), request.body);
  // A new text was written with the amount of now in view. An old text keeps its amount, and so its warning.
  const saved = await Message.findById(request.params.id).lean();
  const now = saved && saved.amount !== null && saved.text !== input.text && await openNow(request, saved.use, await partyFor(request, saved.party), saved.coveredBranches);
  if (now && now.amount !== current) throw fieldError('text', `The amount is now ${await amountText(saved.currency, now.amount)}. Close this and open the message again to see it.`);
  response.json(await change(request, (message) => { message.set({ ...input, ...(now?.amount && { amount: now.amount }) }); }));
});
// Staff say that they sent it, or that it is not needed any more.
for (const [address, state, action] of [['sent', 'sent', 'Sent'], ['cancel', 'cancelled', 'Cancelled']]) {
  messageRoutes.post(`/:id/${address}`, requireRight(CLOSE), async (request, response) => {
    const { reason } = check(z.object({ reason: optionalText('Reason') }), request.body);
    await change(request, (message) => { message.set({ state, closedBy: request.user.displayName, closedAt: new Date() }); return { action, reason }; });
    response.status(204).end();
  });
}
