// The vouchers of a guest: for staff on their own pages, and for whoever scans the QR code on a page without a login.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { bookingsOf, finishChange, invoiceText } from '../ledger/invoices.js';
import { companyOf } from '../ledger/books.js';
import { masked, voucherKeyOf, voucherOf, VOUCHERS, withNames } from '../ledger/serviceVouchers.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { check, optionalId, optionalText, text } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { Image } from '../models/Image.js';
import { Invoice } from '../models/Invoice.js';
import { loadInvoice } from './invoices.js';
import { reportRoutes } from './reports.js';

for (const kind of Object.keys(VOUCHERS)) {
  reportRoutes.get(`/${kind}`, requireRight(`${kind}:view`), async (request, response) => {
    const { invoiceNumber, branch } = check(z.object({ invoiceNumber: text('Invoice number', 50), branch: optionalId }), request.query);
    const own = ownParties(request, 'customer')._id;
    const branches = request.reportingBranches.map((one) => String(one._id)).filter((one) => !branch || one === branch);
    const invoice = await withNames(Invoice.findOne({ company: companyOf(request), number: invoiceNumber.toUpperCase(), branch: { $in: branches }, ...(own && { customer: own }) })).lean();
    if (!invoice || invoice.state === 'deleted') throw fieldError('invoiceNumber', `There is no invoice ${invoiceNumber} in ${branch ? 'this branch' : 'your reporting branches'}. Check the number.`);
    if (invoice.state !== 'posted') throw fieldError('invoiceNumber', `${invoice.number} is not posted yet. Post it first.`);
    response.json({ ...await voucherOf(invoice, kind), link: invoice.voucherOff ? '' : `/voucher/${kind}/${await voucherKeyOf(invoice._id)}`, isOff: Boolean(invoice.voucherOff) });
  });
}

// Switches the page of the QR code off, or on again.
export const voucherLinkRoutes = Router();
voucherLinkRoutes.put('/:id', requireRight('sale-invoices:update'), async (request, response) => {
  const { version, reason, off } = check(z.object({ version: z.number(), off: z.boolean(), reason: optionalText('Reason') }), request.body);
  if (!reason) throw fieldError('reason', 'Write the reason. It is kept in the history.');
  await inTransaction(async (session) => {
    const invoice = await loadInvoice(session, request, request.params.id, version);
    const bookings = await bookingsOf(session, invoice);
    const before = await invoiceText(session, invoice, bookings);
    invoice.voucherOff = off;
    await finishChange(session, request, invoice, bookings, { action: 'Modified', reason, before });
  });
  response.status(204).end();
});

// ---------- Without a login ----------
export const publicVoucherRoutes = Router();
publicVoucherRoutes.use(rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, handler: () => { throw new AppError(429, 'Too many requests. Wait a minute and try again.'); } }));
const byKey = async ({ kind, key }) => {
  const invoice = VOUCHERS[kind] && /^[\w-]{32}$/.test(key) && await withNames(Invoice.findOne({ voucherKey: key, state: 'posted', voucherOff: { $ne: true } })).lean();
  if (!invoice) throw notFound('voucher');
  return invoice;
};
publicVoucherRoutes.get('/:kind/:key', async (request, response) => {
  const invoice = await byKey(request.params);
  const { _id, version, preparedBy: _user, ...voucher } = await voucherOf(invoice, request.params.kind);
  const hide = (one) => ({ ...one, passport: masked(one.passport) });
  const { name, phone, logo1, company } = invoice.branch;
  response.json({
    ...voucher, guests: voucher.guests.map(hide), visas: voucher.visas.map((one) => ({ ...one, people: one.people.map(hide) })),
    agency: { lines: [company.name, name !== company.name && name, (phone || company.phone) && `Phone: ${phone || company.phone}`].filter(Boolean), hasLogo: Boolean(logo1) },
  });
});
publicVoucherRoutes.get('/:kind/:key/logo', async (request, response) => {
  const { branch } = await byKey(request.params);
  const image = branch.logo1 && await Image.findById(branch.logo1);
  if (!image) throw notFound('image');
  response.type(image.type).set('Cache-Control', 'private, max-age=3600').send(image.data);
});
