import mongoose from 'mongoose';
import { appendOnly } from './appendOnly.js';

const line = new mongoose.Schema({
  account: { type: mongoose.ObjectId, ref: 'Account', required: true },
  debit: { type: Number, default: 0 },
  credit: { type: Number, default: 0 },
  currency: { type: String, required: true }, // the account's currency, with the amount and rate in it
  foreignAmount: { type: Number, default: null },
  rate: { type: Number, default: null },
  description: { type: String, default: '' },
  invoiceNumber: { type: String, default: '' },
  adjustment: { type: Boolean, default: false }, // the discount or tax on a receipt, on the party's side: it is not money
  costCentre: { type: mongoose.ObjectId, ref: 'CostCentre', default: null }, // a label for reports
}, { _id: false });

// One balanced entry of one branch. Written only by ledger/posting.js, and never changed afterwards.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  branch: { type: mongoose.ObjectId, ref: 'Branch', required: true },
  number: { type: Number, required: true },
  date: { type: String, required: true }, // the adjustment date: it drives every balance
  documentDate: { type: String, required: true },
  kind: { type: String, required: true },
  typeName: { type: String, required: true }, // such as "Journal voucher", for reports
  document: { type: mongoose.ObjectId, required: true },
  documentNumber: { type: String, required: true },
  version: { type: Number, required: true },
  service: { type: String, default: '' }, // of an invoice or refund: Ticket, Hotel and so on, for reports
  part: { type: String, default: '' }, // for a document that posts several entries
  reverses: { type: mongoose.ObjectId, ref: 'JournalEntry', default: null },
  reason: { type: String, default: '' },
  returned: { type: Boolean, default: false }, // a cheque from before go-live that bounced: it counts as a minus among the receipts
  otherBranch: { type: mongoose.ObjectId, ref: 'Branch', default: null }, // the other side of a branch settlement
  branchRate: { type: Number, required: true }, // for reports in the branch's or the group's currency
  groupRate: { type: Number, required: true },
  lines: [line],
  at: { type: Date, default: Date.now },
  user: { type: mongoose.ObjectId, ref: 'User', required: true },
});
schema.index({ company: 1, number: 1 }, { unique: true });
// The same version of a document can never post twice, and an entry can be reversed only once.
schema.index({ document: 1, branch: 1, version: 1, part: 1, reverses: 1 }, { unique: true });
schema.index({ reverses: 1 }, { unique: true, partialFilterExpression: { reverses: { $type: 'objectId' } } });
schema.index({ company: 1, date: 1 });
schema.index({ 'lines.account': 1, date: 1 });
appendOnly(schema, 'Ledger entries cannot be changed. Reverse them instead.');

export const JournalEntry = mongoose.model('JournalEntry', schema);
