import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { inTransaction } from '../database.js';
import { recordChange } from '../lib/audit.js';
import { AppError, fieldError } from '../lib/errors.js';
import { hashPassword, hashToken, newToken, passwordMatches } from '../lib/secrets.js';
import { check, email, id, password, text } from '../lib/validate.js';
import { COOKIE, requireLogin } from '../middleware/access.js';
import { Books } from '../models/Books.js';
import { CompanyGroup } from '../models/CompanyGroup.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';

export const authRoutes = Router();

const SESSION_HOURS = 12;
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: config.isProduction, path: '/' };

// Counts failed sign-ins only.
const limitFailures = (limit, keyGenerator) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit,
  keyGenerator,
  skipSuccessfulRequests: true,
  handler: () => { throw new AppError(429, 'Too many failed attempts. Wait 15 minutes, then try again.'); },
});
const perUser = limitFailures(10, (request) => `${ipKeyGenerator(request.ip)} ${String(request.body?.username).trim().toLowerCase()}`);
const perAddress = limitFailures(50, (request) => ipKeyGenerator(request.ip));

// Checked when the username is unknown, so both cases take the same time.
const unusedHash = await hashPassword(newToken());

const loginSchema = z.object({ username: text('Username'), password: z.string('Password is required.').min(1, 'Password is required.').max(200, 'Use at most 200 characters.') });

authRoutes.post('/login', perAddress, perUser, async (request, response) => {
  const input = check(loginSchema, request.body);
  const user = await User.findOne({ username: input.username.toLowerCase() });
  const correct = await passwordMatches(input.password, user?.passwordHash ?? unusedHash);
  if (!user || !correct) throw new AppError(401, 'The username or password is not correct. Check both and try again.');
  if (!user.active) throw new AppError(403, 'This user is not active. Ask your administrator to turn it on.');

  const token = newToken();
  const lifetime = SESSION_HOURS * 60 * 60 * 1000;
  await Session.create({ tokenHash: hashToken(token), user: user._id, expiresAt: new Date(Date.now() + lifetime) });
  response.cookie(COOKIE, token, { ...cookieOptions, maxAge: lifetime }).status(204).end();
});

authRoutes.use(requireLogin);

authRoutes.post('/logout', async (request, response) => {
  await request.session.deleteOne();
  response.clearCookie(COOKIE, cookieOptions).status(204).end();
});

authRoutes.get('/me', async (request, response) => {
  const { user, rights, branch, assignedBranches, reportingBranches } = request;
  const group = await CompanyGroup.findOne().lean();
  const books = await Books.findOne({ company: branch?.company._id }).select('numbering.decimals').lean();
  response.json({
    id: user._id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    rights,
    companyGroup: group?.name ?? '',
    branch: branch?._id ?? null,
    decimals: books?.numbering.decimals ?? 0, // amounts show at least this many
    // Reports print these details in their heading.
    branches: assignedBranches.map(({ _id, name, code, active, currency, phone, iataNumber, logo1, company }) => ({
      _id, name, code, active, currency, phone, iataNumber, logo1,
      company: { _id: company._id, name: company.name, currency: company.currency, phone: company.phone, licenceNumber: company.licenceNumber, ntn: company.ntn },
    })),
    reportingBranches: reportingBranches.map((item) => item._id),
  });
});

const profileSchema = z.object({
  branch: id('Branch name'),
  reportingBranches: z.array(id('Reporting branch')).min(1, 'Tick at least one branch for reports.'),
});

authRoutes.put('/profile', async (request, response) => {
  const input = check(profileSchema, request.body);
  const isIn = (branches, id) => branches.some((branch) => branch._id.equals(id));
  if (!isIn(request.branches, input.branch)) throw fieldError('branch', 'This branch is not assigned to you, or is switched off. Choose another one.');
  if (!input.reportingBranches.every((branch) => isIn(request.assignedBranches, branch))) {
    throw fieldError('reportingBranches', 'One of these branches is not assigned to you. Tick them again.');
  }
  await User.updateOne({ _id: request.user._id }, { currentBranch: input.branch, reportingBranches: input.reportingBranches });
  response.status(204).end();
});

const passwordSchema = z.object({
  email: email(),
  currentPassword: z.string('Current password is required.').min(1, 'Current password is required.').max(200, 'Use at most 200 characters.'),
  password,
  confirmPassword: z.string('Confirm the password.').min(1, 'Confirm the password.'),
}).refine((input) => input.password === input.confirmPassword, { path: ['confirmPassword'], message: 'The two passwords do not match.' });

const perSession = limitFailures(10, (request) => String(request.user._id));

authRoutes.put('/password', perSession, async (request, response) => {
  const input = check(passwordSchema, request.body);
  if (input.email.toLowerCase() !== request.user.email) throw fieldError('email', 'This is not the email address of your user.');
  if (!await passwordMatches(input.currentPassword, request.user.passwordHash)) throw fieldError('currentPassword', 'The current password is not correct.');

  const passwordHash = await hashPassword(input.password);
  await inTransaction(async (session) => {
    await User.updateOne({ _id: request.user._id }, { passwordHash }, { session });
    // Sign out everywhere else.
    await Session.deleteMany({ user: request.user._id, _id: { $ne: request.session._id } }, { session });
    await recordChange(session, request, {
      module: 'User', reference: request.user.username, before: { Password: 'Old password' }, after: { Password: 'New password' },
    });
  });
  response.status(204).end();
});
