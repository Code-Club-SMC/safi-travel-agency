// The bell and the page of notifications. There is no way to mark one as done: the books decide it.
import { Router } from 'express';
import { companyOf } from '../ledger/books.js';
import { KINDS, openNotifications } from '../ledger/notifications.js';
import { escapeRegex, listPage } from '../lib/list.js';
import { requireRight } from '../middleware/access.js';
import { Books } from '../models/Books.js';
import { Branch } from '../models/Branch.js';
import { Currency } from '../models/lists.js';
import { Message } from '../models/Message.js';
import { Notification } from '../models/Notification.js';
import { hiddenParties } from './receipts.js';

export const notificationRoutes = Router();
const SEARCH_IN = ['title', 'detail'];

notificationRoutes.get('/', requireRight('notifications:view'), async (request, response) => {
  const company = companyOf(request);
  const { query } = request;
  const kind = Object.hasOwn(KINDS, query.kind ?? '') ? query.kind : '';
  const branches = request.assignedBranches.filter((branch) => branch.company._id.equals(company)).map((branch) => branch._id);
  const hidden = await hiddenParties(request);

  if (query.state === 'done') {
    const list = await listPage(Notification, query, {
      filter: { company, doneAt: { $ne: null }, right: { $in: request.rights }, party: { $nin: hidden }, branch: { $in: [null, ...branches] }, ...(kind && { kind }) }, searchIn: SEARCH_IN, sort: { doneAt: -1, _id: -1 },
    });
    // The amount that was kept counts all branches, so it is only for those who may see them all.
    const seesAll = branches.length === await Branch.countDocuments({ company });
    const precisions = new Map((await Currency.find().select('code precision').lean()).map((one) => [one.code, one.precision]));
    return response.json({ ...list, rows: list.rows.map((row) => ({ ...row, precision: precisions.get(row.currency) ?? 2, amount: row.branch || seesAll ? row.amount : null })) });
  }
  // The books must be read before the ledger, so a change in between is seen the next time.
  const open = (await openNotifications(await Books.findOne({ company }).lean(), branches)).filter((row) => request.rights.includes(row.right) && !hidden.some((one) => one.equals(row.party)));
  const wanted = new RegExp(escapeRegex(String(query.search ?? '').trim()), 'i');
  const rows = open.filter((row) => (!kind || row.kind === kind) && SEARCH_IN.some((field) => wanted.test(row[field])));
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const size = Math.min(100, Math.max(1, Number.parseInt(query.size, 10) || 10));
  const shown = rows.slice((page - 1) * size, page * size);
  const sent = await Message.aggregate([
    { $match: { company, state: 'sent', party: { $in: shown.map((row) => row.party).filter(Boolean) } } },
    { $group: { _id: { party: '$party', use: '$use' }, at: { $max: '$closedAt' } } },
  ]);
  const remindedAt = (row) => sent.find(({ _id }) => _id.party.equals(row.party) && _id.use === KINDS[row.kind].use)?.at ?? null;
  return response.json({ rows: shown.map(({ right, ...row }) => ({ ...row, _id: row.key, remindedAt: row.party ? remindedAt(row) : null })), total: rows.length });
});
