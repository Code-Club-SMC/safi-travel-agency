import mongoose from 'mongoose';
import { appendOnly } from './appendOnly.js';

const schema = new mongoose.Schema({
  at: { type: Date, default: Date.now, immutable: true },
  branch: { type: mongoose.ObjectId, ref: 'Branch' },
  branchName: String,
  module: { type: String, required: true },
  document: { type: mongoose.ObjectId, index: true }, // the record it is about, for the history on its page
  reference: { type: String, required: true },
  action: { type: String, enum: ['Created', 'Modified', 'Deleted', 'Posted', 'Corrected', 'Unposted', 'Locked', 'Unlocked', 'Allocated', 'Allocation released', 'Cheque status', 'Bounced', 'Bounce undone', 'Unallocated', 'Seats given back', 'Seats written off', 'Seats taken back', 'Edit permission given', 'Edit permission taken back', 'Voided', 'Void undone', 'Refunded', 'Refund corrected', 'Refund cancelled', 'Sent', 'Cancelled', 'Emailed'], required: true },
  user: { type: mongoose.ObjectId, ref: 'User', required: true },
  username: { type: String, required: true },
  reason: { type: String, default: '' },
  version: Number, // the posting this change made, and its ledger entry numbers
  entries: { type: [Number], default: undefined },
  changes: [{ _id: false, field: String, old: String, new: String }],
});
schema.index({ branch: 1, at: 1 });

appendOnly(schema, 'The audit trail cannot be changed.');

export const AuditLog = mongoose.model('AuditLog', schema);
