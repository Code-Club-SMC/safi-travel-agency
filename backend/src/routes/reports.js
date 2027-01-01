import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';
import { escapeRegex } from '../lib/list.js';
import { check, day, optionalId, optionalText } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { AuditLog } from '../models/AuditLog.js';
import { User } from '../models/User.js';

export const reportRoutes = Router();

const MAX_EXPORT_ROWS = 5000;

const startOfDay = (date) => new Date(`${date}T00:00:00${config.timeZone}`);
const endOfDay = (date) => new Date(startOfDay(date).getTime() + 24 * 60 * 60 * 1000);

// Every report has these. `all` is sent by print, Excel and PDF, which need every row.
export const paging = {
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(25),
  all: z.stringbool().default(false),
};
export const period = { from: day('From date'), to: day('To date'), ...paging };
export const inOrder = [(input) => input.from <= input.to, { path: ['to'], message: 'The To date must be the same as or after the From date.' }];

export function checkExportSize(total) {
  if (total > MAX_EXPORT_ROWS) {
    throw new AppError(422, `This report has ${total.toLocaleString('en')} rows, and at most ${MAX_EXPORT_ROWS.toLocaleString('en')} can be printed or exported at once. Choose a shorter period.`);
  }
}

const auditSchema = z.object({ ...period, user: optionalId, reference: optionalText('Reference number') }).refine(...inOrder);

reportRoutes.get('/audit-trail', requireRight('audit-trail:view'), async (request, response) => {
  const input = check(auditSchema, request.query);
  const filter = {
    branch: { $in: request.reportingBranches.map((branch) => branch._id) },
    at: { $gte: startOfDay(input.from), $lt: endOfDay(input.to) },
    ...(input.user && { user: input.user }),
    ...(input.reference && { reference: new RegExp(escapeRegex(input.reference), 'i') }),
  };
  const total = await AuditLog.countDocuments(filter);
  if (input.all) checkExportSize(total);
  const query = AuditLog.find(filter).sort({ at: 1, _id: 1 });
  if (!input.all) query.skip((input.page - 1) * input.size).limit(input.size);
  response.json({ total, rows: await query.lean() });
});

// The user filter of the audit trail, for people who may not open the users page.
reportRoutes.get('/audit-trail/users', requireRight('audit-trail:view'), async (request, response) => {
  response.json(await User.find().sort('username').select('username').lean());
});
