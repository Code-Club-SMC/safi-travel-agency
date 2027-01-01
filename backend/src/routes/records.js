import { Router } from 'express';
import { inTransaction } from '../database.js';
import { companyOf, openBooks } from '../ledger/books.js';
import { recordChange } from '../lib/audit.js';
import { loadForEdit } from '../lib/edit.js';
import { fieldError, notFound } from '../lib/errors.js';
import { listPage } from '../lib/list.js';
import { check, optionalText, readReason } from '../lib/validate.js';
import { requireRight } from '../middleware/access.js';
import { AuditLog } from '../models/AuditLog.js';

export const needsReason = (reason) => { if (!reason) throw fieldError('reason', 'Write the reason. It is kept in the audit trail.'); };

// The addresses of a page that is a list with a small form: list, add, edit and delete.
//   right      its name in the resource list        what       its name in messages, such as "cost centre"
//   text       the readable values for the audit    reference  the field that names a record
//   prepare    checks before saving, and may return warnings to show afterwards (optional)
//   finish     work after saving, for what needs the saved record. It returns { warnings, version, entries } (optional)
//   canDelete  throws when a record is in use (optional)
//   limit      more conditions that a record must meet for this user, such as { _id: { $in: [...] } } (optional)
//   only       values that every record of this page has, such as { service: 'Hotel' } (optional)
//   listSelect the fields that the list needs, when a record is large (optional)
//   details    more to send with one record, for its page (optional)
export function recordRoutes({ right, what, model, schema, text, reference, searchIn, sort, populate = [], shared = false, only = {}, listSelect, details, prepare, finish, canDelete, limit = () => ({}) }) {
  const router = Router();
  const module = what[0].toUpperCase() + what.slice(1);
  const scope = (request) => ({ ...only, ...(!shared && { company: companyOf(request) }) });
  const mustBeHere = async (session, request, record) => {
    if (!await model.exists({ $and: [{ _id: record._id }, scope(request), limit(request)] }).session(session)) throw notFound(what);
  };
  const fullSchema = schema.safeExtend({ reason: optionalText('Reason') });

  // `work` gets the checked form, the company's books and, when editing, the record.
  async function saveIn(session, request, record, version, reason, input) {
    const books = await openBooks(session, request);
    const context = { session, request, books, reason };
    const saved = record ? await loadForEdit(session, model, record, version, what) : new model(scope(request));
    if (record) await mustBeHere(session, request, saved);
    const before = record ? await text(saved, session) : null;
    const warnings = await prepare?.({ ...context, input, record: record ? saved : null }) ?? [];
    await saved.set(input).save({ session });
    const { warnings: more = [], ...posting } = await finish?.({ ...context, input, saved, isNew: !record }) ?? {};
    await recordChange(session, request, { module, reference: saved[reference], document: saved._id, before, after: await text(saved, session), reason, ...posting });
    return { _id: saved._id, warnings: [...warnings, ...more] };
  }
  const save = (request, ...form) => inTransaction((session) => saveIn(session, request, ...form));
  // Adds one record inside a transaction that is already open, for the imports.
  router.add = (session, request, body) => {
    const { reason, ...input } = check(fullSchema, body);
    return saveIn(session, request, null, null, reason, input);
  };

  router.get('/', requireRight(`${right}:view`), async (request, response) => {
    const list = await listPage(model, request.query, { filter: { $and: [scope(request), limit(request)] }, searchIn, sort, select: listSelect });
    await model.populate(list.rows, populate);
    response.json(list);
  });
  router.get('/:id', requireRight(`${right}:view`), async (request, response) => {
    const record = await model.findOne({ $and: [{ _id: request.params.id }, scope(request), limit(request)] }).lean();
    if (!record) throw notFound(what);
    const more = await details?.(record, request);
    response.json({ ...record, history: await AuditLog.find({ document: { $in: [record._id, ...more?.historyOf ?? []] } }).sort('at _id').lean(), ...more });
  });
  router.post('/', requireRight(`${right}:create`), async (request, response) => {
    const { reason, ...input } = check(fullSchema, request.body);
    response.status(201).json(await save(request, null, null, reason, input));
  });
  router.put('/:id', requireRight(`${right}:update`), async (request, response) => {
    const { reason, ...input } = check(fullSchema, request.body);
    const { warnings } = await save(request, request.params.id, request.body.version, reason, input);
    if (warnings.length) response.json({ warnings });
    else response.status(204).end();
  });
  router.delete('/:id', requireRight(`${right}:delete`), async (request, response) => {
    const reason = readReason(request.body);
    await inTransaction(async (session) => {
      const books = await openBooks(session, request);
      const record = await loadForEdit(session, model, request.params.id, request.body?.version, what);
      await mustBeHere(session, request, record);
      const before = await text(record, session);
      await canDelete?.({ session, request, books, reason, record });
      await recordChange(session, request, { module, reference: record[reference], document: record._id, before, after: null, reason });
      await record.deleteOne({ session });
    });
    response.status(204).end();
  });
  return router;
}
