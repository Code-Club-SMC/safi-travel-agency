import { Router } from 'express';
import { z } from 'zod';
import { inTransaction } from '../database.js';
import { recordChange } from '../lib/audit.js';
import { loadForEdit } from '../lib/edit.js';
import { AppError, fieldError, notFound } from '../lib/errors.js';
import { listPage } from '../lib/list.js';
import { encrypt, hashPassword } from '../lib/secrets.js';
import { check, email, id, optionalText, password, text } from '../lib/validate.js';
import { mayUseType, mayUseVisitType, mustHoldRights, ownParties, requireRight, rightsOf } from '../middleware/access.js';
import { Branch } from '../models/Branch.js';
import { VoucherType } from '../models/lists.js';
import { Party } from '../models/Party.js';
import { Session } from '../models/Session.js';
import { VisitType } from '../models/sharedLists.js';
import { User } from '../models/User.js';
import { UserGroup } from '../models/UserGroup.js';
import { ALL_RIGHTS, describeRights, withView } from '../resources.js';

export const userRoutes = Router();

const ROLES = { admin: 'Agency admin', user: 'Agency user' };

const emailSettingSchema = z.object({
  username: text('Username'),
  password: optionalText('Password'), // left empty on edit to keep the saved one
  sentFrom: email('Sent from'),
  host: text('Host'),
  port: z.number('Port is required. Enter a number, like 587.').int('Enter a whole number, like 587.').min(1, 'Enter a number from 1 to 65535.').max(65535, 'Enter a number from 1 to 65535.'),
  invoiceFormat: text('Invoice format'),
  tourInvoiceFormat: text('Tour invoice format'),
  subject: text('Mail subject'),
  body: text('Mail body', 5000),
});

const editFields = z.object({
  version: z.number().optional(),
  reason: optionalText('Reason'),
  displayName: text('Display name'),
  email: email(),
  phone: optionalText('Phone number', 50),
  password: password.optional(),
  role: z.enum(['admin', 'user'], 'Choose a user role from the list.'),
  active: z.boolean(),
  branches: z.array(id('Branch')),
  groups: z.array(id('Group')),
  rights: z.array(z.enum(ALL_RIGHTS)).transform(withView),
  signatures: z.array(z.number().int().min(1).max(3)).transform((list) => [...new Set(list)].sort()),
  voucherTypes: z.array(id('Voucher type')).default([]),
  visitTypes: z.array(id('Visit type')).default([]),
  customers: z.array(id('Customer')).default([]),
  suppliers: z.array(id('Supplier')).default([]),
  emailSetting: emailSettingSchema.nullable(),
});
const username = text('Username', 50).toLowerCase().regex(/^[a-z0-9._-]+$/, 'Use only letters, numbers, dots, dashes and underscores.');
const needsBranch = [(input) => input.role === 'admin' || input.branches.length > 0, { path: ['branches'], message: 'Assign at least one branch.' }];
const editSchema = editFields.refine(...needsBranch);
const createSchema = editFields.extend({ username, password }).refine(...needsBranch);

userRoutes.get('/', requireRight('users:view'), async (request, response) => {
  response.json(await listPage(User, request.query, {
    searchIn: ['username', 'displayName', 'email', 'phone'], sort: { username: 1 }, select: 'username displayName email phone active role',
  }));
});

// The voucher types that can be assigned, in every company of the person asking.
userRoutes.get('/voucher-types', requireRight('users:view'), async (request, response) => {
  const types = await VoucherType.find({ company: { $in: request.branches.map((branch) => branch.company._id) } }).sort('title').populate('company', 'name').lean();
  response.json(types.filter((type) => mayUseType(request, type._id)));
});

// The visit types of invoices that can be assigned.
userRoutes.get('/visit-types', requireRight('users:view'), async (request, response) => {
  const types = await VisitType.find({ company: { $in: request.branches.map((branch) => branch.company._id) } }).sort('name').populate('company', 'name').lean();
  response.json(types.filter((type) => mayUseVisitType(request, type._id)));
});

// The customers and suppliers that can be assigned.
userRoutes.get('/parties', requireRight('users:view'), async (request, response) => {
  const company = { $in: request.branches.map((branch) => branch.company._id) };
  const lists = ['customer', 'supplier'].map((kind) => Party.find({ company, kind, ...ownParties(request, kind) }).sort('name').select('code name company').populate('company', 'name').lean());
  const [customers, suppliers] = await Promise.all(lists);
  response.json({ customers, suppliers });
});

userRoutes.get('/:id', requireRight('users:view'), async (request, response) => {
  const user = await User.findById(request.params.id).select('-passwordHash -currentBranch -reportingBranches').lean();
  if (!user) throw notFound('user');
  if (user.emailSetting) user.emailSetting.password = '';
  response.json(user);
});

async function userText(session, user) {
  const [parties, branches, groups, types, visitTypes] = [
    await Party.find({ _id: { $in: [...user.customers, ...user.suppliers] } }).sort('name').session(session).lean(),
    await Branch.find({ _id: { $in: user.branches } }).sort('name').session(session).lean(),
    await UserGroup.find({ _id: { $in: user.groups } }).sort('name').session(session).lean(),
    await VoucherType.find({ _id: { $in: user.voucherTypes } }).sort('title').session(session).lean(),
    await VisitType.find({ _id: { $in: user.visitTypes } }).sort('name').session(session).lean(),
  ];
  const setting = user.emailSetting;
  const namesOf = (kind) => parties.filter((party) => party.kind === kind).map((party) => party.name).join(', ');
  return {
    Username: user.username, 'Display name': user.displayName, 'Email address': user.email, 'Phone number': user.phone,
    'User role': ROLES[user.role], Active: user.active ? 'Yes' : 'No',
    Branches: branches.map((branch) => branch.name).join(', '),
    Groups: groups.map((group) => group.name).join(', '),
    Rights: describeRights(user.rights),
    Signatures: user.signatures.join(', '),
    'Voucher types': types.map((type) => type.title).join(', '),
    'Sale invoice types': visitTypes.map((type) => type.name).join(', '),
    Customers: namesOf('customer'),
    Suppliers: namesOf('supplier'),
    'Email username': setting?.username, 'Email sent from': setting?.sentFrom, 'Email host': setting?.host, 'Email port': setting?.port,
    'Invoice format': setting?.invoiceFormat, 'Tour invoice format': setting?.tourInvoiceFormat, 'Mail subject': setting?.subject, 'Mail body': setting?.body,
  };
}

// What a user can be limited to. None ticked means all, so a person who is limited must tick at least one of their own.
const LIMITS = { voucherTypes: 'voucher type', visitTypes: 'sale invoice type', customers: 'customer', suppliers: 'supplier' };

// The person saving must hold everything they give away, and everything the user already has.
async function checkAuthority(session, request, input, existing) {
  if (request.user.role === 'admin') return;
  if (input.role === 'admin' || existing?.role === 'admin') throw new AppError(403, 'Only an administrator can create or change an administrator.');
  const own = new Set(request.branches.map((branch) => String(branch._id)));
  if (!input.branches.every((branch) => own.has(branch))) throw fieldError('branches', 'You can only assign branches that are assigned to you.');
  for (const [key, what] of Object.entries(LIMITS)) {
    const mine = request.user[key].map(String);
    if (mine.length && !(input[key].length && input[key].every((one) => mine.includes(one)))) throw fieldError(key, `Tick at least one ${what}. You can only assign the ${what}s that are assigned to you.`);
  }
  const groups = await UserGroup.find({ _id: { $in: input.groups } }).session(session).lean();
  mustHoldRights(request, [...input.rights, ...groups.flatMap((group) => group.rights), ...(existing ? rightsOf(existing) : [])]);
}

async function checkLists(session, input) {
  const [branches, groups, types] = [
    await Branch.countDocuments({ _id: { $in: input.branches } }).session(session),
    await UserGroup.countDocuments({ _id: { $in: input.groups } }).session(session),
    await VoucherType.countDocuments({ _id: { $in: input.voucherTypes } }).session(session),
  ];
  if (branches !== new Set(input.branches).size) throw fieldError('branches', 'One of these branches no longer exists. Reload the page and choose again.');
  if (groups !== new Set(input.groups).size) throw fieldError('groups', 'One of these groups no longer exists. Reload the page and choose again.');
  if (types !== new Set(input.voucherTypes).size) throw fieldError('voucherTypes', 'One of these voucher types no longer exists. Reload the page and choose again.');
  if (await VisitType.countDocuments({ _id: { $in: input.visitTypes } }).session(session) !== new Set(input.visitTypes).size) throw fieldError('visitTypes', 'One of these sale invoice types no longer exists. Reload the page and choose again.');
  for (const [key, kind] of [['customers', 'customer'], ['suppliers', 'supplier']]) {
    const found = await Party.countDocuments({ _id: { $in: input[key] }, kind }).session(session);
    if (found !== new Set(input[key]).size) throw fieldError(key, `One of these ${key} no longer exists. Reload the page and choose again.`);
  }
}

function emailSettingToSave(input, saved) {
  if (!input) return null;
  if (!input.password && !saved?.password) throw fieldError('emailSetting.password', 'Password is required.');
  return { ...input, password: input.password ? encrypt(input.password) : saved.password };
}

userRoutes.post('/', requireRight('users:create'), async (request, response) => {
  const { version, reason, password: newPassword, ...input } = check(createSchema, request.body);
  const passwordHash = await hashPassword(newPassword);
  await inTransaction(async (session) => {
    await checkAuthority(session, request, input);
    await checkLists(session, input);
    const [user] = await User.create([{ ...input, passwordHash, emailSetting: emailSettingToSave(input.emailSetting) }], { session });
    await recordChange(session, request, { module: 'User', reference: user.username, before: null, after: await userText(session, user), reason });
  });
  response.status(201).end();
});

userRoutes.put('/:id', requireRight('users:update'), async (request, response) => {
  const { version, reason, password: newPassword, ...input } = check(editSchema, request.body);
  const passwordHash = newPassword && await hashPassword(newPassword);
  await inTransaction(async (session) => {
    const user = await loadForEdit(session, User, request.params.id, version, 'user');
    await checkAuthority(session, request, input, await User.findById(user._id).populate('groups').session(session).lean());
    await checkLists(session, input);
    const isSelf = user._id.equals(request.user._id);
    if (isSelf && !input.active) throw fieldError('active', 'You cannot make your own user inactive.');
    if (isSelf && input.role !== user.role) throw fieldError('role', 'You cannot change your own role. Ask another administrator.');

    const oldEmailPassword = user.emailSetting?.password;
    const before = await userText(session, user);
    user.set({ ...input, emailSetting: emailSettingToSave(input.emailSetting, user.emailSetting) });
    if (passwordHash) user.passwordHash = passwordHash;
    await user.save({ session });

    const after = await userText(session, user);
    if (passwordHash) Object.assign(after, { Password: 'New password' });
    if (user.emailSetting && user.emailSetting.password !== oldEmailPassword) Object.assign(after, { 'Email password': 'New password' });
    await recordChange(session, request, { module: 'User', reference: user.username, before, after, reason });
    // A new password or an inactive user ends every open session, except the one making the change.
    if (passwordHash || !user.active) await Session.deleteMany({ user: user._id, _id: { $ne: request.session._id } }, { session });
  });
  response.status(204).end();
});
