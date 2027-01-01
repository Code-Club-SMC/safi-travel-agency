import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { recordChange } from '../lib/audit.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, notFound } from '../lib/errors.js';
import { listPage } from '../lib/list.js';
import { check, optionalText, text } from '../lib/validate.js';
import { mustHoldRights, requireRight } from '../middleware/access.js';
import { User } from '../models/User.js';
import { UserGroup } from '../models/UserGroup.js';
import { ALL_RIGHTS, describeRights, withView } from '../resources.js';

export const groupRoutes = Router();

const schema = z.object({
  version: z.number().optional(),
  reason: optionalText('Reason'),
  name: text('Group name'),
  priority: z.number('Group priority is required. Enter a whole number.').int('Enter a whole number.').min(0, 'Enter 0 or more.').max(9999, 'Enter 9999 or less.'),
  description: optionalText('Description', 500),
  rights: z.array(z.enum(ALL_RIGHTS)).min(1, 'Tick at least one right.').transform(withView),
});

const groupText = (group) => ({
  'Group name': group.name, 'Group priority': group.priority, Description: group.description, Rights: describeRights(group.rights),
});

groupRoutes.get('/', requireRight('groups:view', 'users:view'), async (request, response) => {
  response.json(await listPage(UserGroup, request.query, { searchIn: ['name', 'description'], sort: { priority: 1, name: 1 }, select: 'name description priority' }));
});

groupRoutes.get('/:id', requireRight('groups:view'), async (request, response) => {
  const group = await UserGroup.findById(request.params.id).lean();
  if (!group) throw notFound('group');
  response.json(group);
});

groupRoutes.post('/', requireRight('groups:create'), async (request, response) => {
  const { version, reason, ...input } = check(schema, request.body);
  mustHoldRights(request, input.rights);
  await inTransaction(async (session) => {
    const [group] = await UserGroup.create([input], { session });
    await recordChange(session, request, { module: 'User group', reference: group.name, before: null, after: groupText(group), reason });
  });
  response.status(201).end();
});

groupRoutes.put('/:id', requireRight('groups:update'), async (request, response) => {
  const { version, reason, ...input } = check(schema, request.body);
  await inTransaction(async (session) => {
    const group = await loadForEdit(session, UserGroup, request.params.id, version, 'group');
    mustHoldRights(request, [...group.rights, ...input.rights]);
    const before = groupText(group);
    await group.set(input).save({ session });
    await recordChange(session, request, { module: 'User group', reference: group.name, before, after: groupText(group), reason });
  });
  response.status(204).end();
});

groupRoutes.delete('/:id', requireRight('groups:delete'), async (request, response) => {
  await inTransaction(async (session) => {
    const group = await UserGroup.findById(request.params.id).session(session);
    if (!group) throw notFound('group');
    mustHoldRights(request, group.rights);
    const members = await User.countDocuments({ groups: group._id }).session(session);
    if (members) throw new AppError(409, `${members} ${members === 1 ? 'user is' : 'users are'} in this group. Remove them from the group first, then delete it.`);
    await group.deleteOne({ session });
    await recordChange(session, request, { module: 'User group', reference: group.name, before: groupText(group), after: null });
  });
  response.status(204).end();
});
