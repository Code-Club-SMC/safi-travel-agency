import mongoose from 'mongoose';

const emailSetting = new mongoose.Schema({
  username: String,
  password: String, // encrypted, and never sent to the browser
  sentFrom: String,
  host: String,
  port: Number,
  invoiceFormat: String,
  tourInvoiceFormat: String,
  subject: String,
  body: String,
}, { _id: false });

const schema = new mongoose.Schema({
  username: { type: String, required: true, unique: true, lowercase: true },
  displayName: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  phone: { type: String, default: '' },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['admin', 'user'], required: true },
  active: { type: Boolean, default: true },
  branches: [{ type: mongoose.ObjectId, ref: 'Branch' }],
  groups: [{ type: mongoose.ObjectId, ref: 'UserGroup' }],
  rights: [String],
  // Which of the branch's signatures this user may print: 1, 2 or 3.
  signatures: [Number],
  // The voucher types this user may work with. Empty means all of them.
  voucherTypes: [{ type: mongoose.ObjectId, ref: 'VoucherType' }],
  // The visit types of the invoices this user may make. Empty means all of them.
  visitTypes: [{ type: mongoose.ObjectId, ref: 'VisitType' }],
  // The customers and suppliers this user may work with. Empty means all of them.
  customers: [{ type: mongoose.ObjectId, ref: 'Party' }],
  suppliers: [{ type: mongoose.ObjectId, ref: 'Party' }],
  emailSetting: { type: emailSetting, default: null },
  // Chosen by the user on the profile page.
  currentBranch: { type: mongoose.ObjectId, ref: 'Branch' },
  reportingBranches: [{ type: mongoose.ObjectId, ref: 'Branch' }],
}, { timestamps: true, optimisticConcurrency: true });

export const User = mongoose.model('User', schema);
