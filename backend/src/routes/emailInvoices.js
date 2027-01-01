// Sends sale and refund invoices to customers by email, with the email setting of the user.
import { z } from 'zod';
import { Router } from 'express';
import { companyOf } from '../ledger/books.js';
import { recordChange } from '../lib/audit.js';
import { dateText } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import { escapeRegex, listPage } from '../lib/list.js';
import { mailerOf, mailProblem } from '../lib/mailer.js';
import { moneyText } from '../lib/money.js';
import { check, day, id, optionalDay, optionalText } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { AuditLog } from '../models/AuditLog.js';
import { INVOICE_TYPES } from '../models/bookingChoices.js';
import { Invoice } from '../models/Invoice.js';
import { Currency } from '../models/lists.js';
import { Refund } from '../models/Refund.js';
import { SERVICE_NAMES } from '../models/serviceDetails.js';
import { invoicePapers, refundPapers } from './invoicePrints.js';

export const emailInvoiceRoutes = Router();
const MOST = 50;
export const EMAIL_FORMATS = ['Invoice net', 'Gross invoice']; // one amount for each booking, or every charge
const KINDS = ['Sale', 'Refund'];

const own = (request) => {
  const customer = ownParties(request, 'customer')._id;
  return { company: companyOf(request), branch: { $in: request.reportingBranches.map((branch) => branch._id) }, state: 'posted', ...(customer && { $and: [{ customer }] }) };
};
const emailOf = (customer) => customer.contacts.map((contact) => contact.email).find(Boolean) ?? '';

emailInvoiceRoutes.get('/', requireRight('email-invoices:view'), async (request, response) => {
  const { from, to, kind, type, number } = check(z.object({ from: day('From date'), to: optionalDay, kind: z.enum(KINDS, 'Invoice type is required.'), type: z.enum(['', ...INVOICE_TYPES]).default(''), number: optionalText('Invoice number', 50) }), { ...request.query });
  const isSale = kind === 'Sale';
  const filter = { ...own(request), date: { $gte: from, ...(to && { $lte: to }) }, ...(number && { number: new RegExp(escapeRegex(number), 'i') }), ...(isSale && type && { type }) };
  // A quotation is never posted, and it is still a paper for the customer.
  if (isSale) { delete filter.state; filter.$or = [{ state: 'posted' }, { state: 'draft', type: 'Quotation' }]; }
  const model = isSale ? Invoice : Refund;
  const { rows, total } = await listPage(model, { ...request.query, search: '' }, { filter, searchIn: ['number'], sort: { date: -1, _id: -1 }, select: 'number date customer branch total state type' });
  await model.populate(rows, [{ path: 'customer', select: 'name contacts' }, { path: 'branch', select: 'code' }]);
  const mails = await AuditLog.find({ document: { $in: rows.map((row) => row._id) }, action: 'Emailed' }).sort('at').select('document at changes').lean();
  response.json({
    total,
    rows: rows.map(({ _id, number: name, date, customer, branch, total: amount, state, type: label }) => {
      const last = mails.filter((mail) => mail.document.equals(_id)).at(-1);
      return { _id, number: name, date, customer: customer.name, email: emailOf(customer), branchCode: branch.code, amount, status: label === 'Quotation' ? 'Quotation' : { posted: 'Posted', draft: 'Draft' }[state], sentAt: last?.at ?? null, sentTo: last?.changes.find((change) => change.field === 'Sent to')?.new ?? '' };
    }),
  });
});

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
const cell = 'border:1px solid #c9d3da;padding:6px 8px;text-align:left;vertical-align:top';
const table = (heads, rows) => `<table style="border-collapse:collapse;width:100%;font-size:14px"><tr>${heads.map((head) => `<th style="${cell};background:#eef4f8">${escapeHtml(head)}</th>`).join('')}</tr>${rows.map((row) => `<tr>${row.map((value) => `<td style="${cell}">${escapeHtml(value)}</td>`).join('')}</tr>`).join('')}</table>`;

// The email of one invoice. It has the money of the customer only: what the supplier charges and what we earn never leave the office.
export function emailPaper(paper, { format, body, precision, agency }) {
  const title = paper.isRefund ? 'Refund' : paper.type === 'Quotation' ? 'Quotation' : 'Invoice';
  const money = (amount) => moneyText(amount, precision);
  const people = (booking) => [booking.pax, ...booking.paxes ?? []].filter(Boolean).map((one) => paper.passengers.find((pax) => pax._id.equals(one))?.name).filter(Boolean).join(', ');
  const chargesOf = (booking) => booking.charges.filter((charge) => charge.side === 'customer' && charge.isParty && charge.amount).map((charge) => `${charge.name} ${money(charge.effect === 'adds' ? charge.amount : -charge.amount)}`).join(', ');
  const isGross = format === 'Gross invoice';
  const rows = paper.bookings.map((booking) => [`${booking.isVoid ? 'Void charge, ' : ''}${SERVICE_NAMES[booking.service] ?? booking.service}`, people(booking), booking.number, ...(isGross ? [chargesOf(booking)] : []), money(booking.totals.customer.net)]);
  const total = paper.bookings.reduce((sum, booking) => sum + booking.totals.customer.net, 0);
  const facts = [[`${title} number`, paper.number], ['Date', dateText(paper.date)], ['Customer', paper.printName || paper.customer.name], ...(paper.isRefund ? [['Refund against', paper.against.number]] : [])];
  const html = `<div style="font-family:Arial,sans-serif;color:#0A2F4A;max-width:720px">
<p style="white-space:pre-line">${escapeHtml(body)}</p>
<h2 style="font-size:20px">${title} ${escapeHtml(paper.number)}</h2>
<p>${facts.map(([label, value]) => `<strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}`).join('<br>')}</p>
${table(['Service', 'Passenger', 'Ticket or booking no.', ...(isGross ? ['Charges'] : []), `Amount in ${paper.currency}`], rows)}
<p style="font-size:16px"><strong>Total: ${escapeHtml(paper.currency)} ${money(total)}</strong></p>
${paper.footer ? `<p style="white-space:pre-line">${escapeHtml(paper.footer)}</p>` : ''}
<p>${escapeHtml(agency)}</p></div>`;
  const plain = [body, '', ...facts.map(([label, value]) => `${label}: ${value}`), '', ...rows.map((row) => row.filter(Boolean).join(' | ')), '', `Total: ${paper.currency} ${money(total)}`, '', agency].join('\n');
  return { title, html, text: plain };
}

emailInvoiceRoutes.post('/', requireRight('email-invoices:create'), async (request, response) => {
  const { ids, kind, format } = check(z.object({ ids: z.array(id('Invoice')).min(1, 'Tick at least one invoice.').max(MOST, `Send at most ${MOST} invoices at a time.`), kind: z.enum(KINDS), format: z.enum(EMAIL_FORMATS, 'Format is required.') }), request.body);
  const setting = request.user.emailSetting;
  if (!setting?.password) throw new AppError(422, 'Your user has no email setting yet. Ask an administrator to fill in the email setting on your user form.');
  const papers = kind === 'Sale' ? await invoicePapers(request, ids, { quotations: true }) : await refundPapers(await Refund.find({ ...own(request), _id: { $in: ids } }).lean());
  if (papers.length !== new Set(ids).size) throw new AppError(409, 'One of these invoices is no longer posted. Filter the list again.');
  const precisions = new Map((await Currency.find({ code: { $in: papers.map((paper) => paper.currency) } }).select('code precision').lean()).map((one) => [one.code, one.precision]));
  const mailer = mailerOf(setting);
  const results = [];
  try {
    for (const paper of papers) {
      const to = emailOf(paper.customer);
      const result = { _id: paper._id, number: paper.number, to };
      results.push(result);
      if (!to) { result.problem = 'The customer has no email address. Add one to a contact of the customer.'; continue; }
      const { title, html, text } = emailPaper(paper, { format, body: setting.body, precision: precisions.get(paper.currency), agency: request.branch.company.name });
      try {
        await mailer.sendMail({ from: { name: request.branch.company.name, address: setting.sentFrom }, to, subject: `${setting.subject}, ${title.toLowerCase()} ${paper.number}`, html, text });
      } catch (error) {
        console.error(`Email of ${paper.number} failed.`, error);
        result.problem = mailProblem(error);
        if (['EAUTH', 'EDNS', 'ECONNECTION', 'ESOCKET', 'ETIMEDOUT', 'ETLS'].includes(error.code)) break; // the next one would fail in the same way
        continue;
      }
      await recordChange(null, request, { module: kind === 'Sale' ? 'Sale invoice' : 'Refund invoice', reference: paper.number, document: paper._id, action: 'Emailed', before: null, after: { 'Sent to': to, Format: format }, branch: request.assignedBranches.find((one) => one._id.equals(paper.branch._id)) });
    }
  } finally { mailer.close(); }
  response.json({ results, left: papers.length - results.length });
});
