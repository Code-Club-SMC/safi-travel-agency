import mongoose from 'mongoose';

// When something had to be done, and when it was done. Only a history: what is open now, and for how much, is always worked out
// from the books in ledger/notifications.js. `amount` is what it was when it was last open.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  key: { type: String, required: true }, // the kind and the record that it is about
  kind: { type: String, required: true },
  right: { type: String, required: true }, // to the page where the work is done
  branch: { type: mongoose.ObjectId, ref: 'Branch', default: null }, // empty when it is about all branches
  party: { type: mongoose.ObjectId, ref: 'Party', default: null },
  title: { type: String, required: true },
  detail: { type: String, default: '' },
  amount: { type: Number, default: null },
  currency: { type: String, default: '' },
  openedAt: { type: Date, required: true },
  doneAt: { type: Date, default: null },
});
schema.index({ company: 1, key: 1 }, { unique: true });
schema.index({ company: 1, doneAt: -1 });

export const Notification = mongoose.model('Notification', schema);
