import { Branch } from '../models/Branch.js';
import { Session } from '../models/Session.js';
import { AppError } from '../lib/errors.js';
import { hashToken } from '../lib/secrets.js';
import { ALL_RIGHTS } from '../resources.js';

export const COOKIE = 'safi_session';

export function sessionToken(request) {
  return new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(request.headers.cookie ?? '')?.[1];
}

export function rightsOf(user) {
  if (user.role === 'admin') return ALL_RIGHTS;
  return [...new Set([...user.rights, ...user.groups.flatMap((group) => group.rights)])];
}

export async function requireLogin(request, response, next) {
  const token = sessionToken(request);
  const session = token && await Session.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } })
    .populate({ path: 'user', populate: 'groups' });
  const user = session?.user;
  if (!user?.active) throw new AppError(401, 'Your session has ended. Sign in again.');

  // Administrators work in every branch, other users only in the branches assigned to them.
  const assigned = await Branch.find(user.role === 'admin' ? {} : { _id: { $in: user.branches } }).sort('name').populate('company').lean();
  const branches = assigned.filter((branch) => branch.active);
  const isOwn = (list) => (branch) => list.some((item) => branch._id.equals(item));
  const chosen = assigned.filter(isOwn(user.reportingBranches));
  // New records are saved in the branch the user chose, or else in their oldest one. When that branch is switched off,
  // they stay in its company, because every figure they see belongs to one company.
  const home = assigned.find(isOwn([user.currentBranch])) ?? [...assigned].sort((a, b) => String(a._id).localeCompare(String(b._id)))[0];
  const sameCompany = branches.filter((branch) => branch.company._id.equals(home.company._id));

  request.user = user;
  request.session = session;
  request.rights = rightsOf(user);
  request.assignedBranches = assigned; // with those switched off, whose records can still be seen
  request.branches = branches;
  request.branch = home?.active ? home : sameCompany[0] ?? branches[0];
  request.reportingBranches = chosen.length ? chosen : assigned; // reports cover these
  next();
}

// Everything in the ledger belongs to a company, which is known from the branch the user works in.
export function requireBranch(request, response, next) {
  if (request.branch) return next();
  throw new AppError(422, 'You have no active branch to work in. Ask your administrator to assign one to you.');
}

// Whether the user may work with a voucher type. Users with none ticked may use every type.
export function mayUseType({ user }, type) {
  return user.role === 'admin' || !user.voucherTypes.length || user.voucherTypes.some((one) => one.equals(type));
}

// The same for the visit types of invoices.
export function mayUseVisitType({ user }, type) {
  return user.role === 'admin' || !user.visitTypes?.length || user.visitTypes.some((one) => one.equals(type));
}

// A filter for the customers or suppliers that the user may work with. Users with none ticked may use all of them.
export function ownParties({ user }, kind) {
  const list = (user.role !== 'admin' && { customer: user.customers, supplier: user.suppliers }[kind]) || [];
  return list.length ? { _id: { $in: list } } : {};
}

export function requireRight(...rights) {
  return (request, response, next) => {
    if (rights.some((right) => request.rights.includes(right))) return next();
    throw new AppError(403, 'You do not have the right to do this. Ask your administrator if you need it.');
  };
}

// Nobody can hand out, or take over, rights that they do not have themselves.
export function mustHoldRights(request, rights) {
  if (rights.every((right) => request.rights.includes(right))) return;
  throw new AppError(403, 'This includes rights that you do not have yourself. Ask an administrator to make this change.');
}
