import mongoose from 'mongoose';

const words = { type: String, default: '' };
const refTo = (ref) => ({ type: mongoose.ObjectId, ref, default: null });
const need = (ref) => ({ type: mongoose.ObjectId, ref, required: true });

// What a ready-made message is for. The words in braces are filled in from the books when it is written.
export const MESSAGE_USES = ['Customer payment', 'Supplier payment', 'Money to give back', 'Invoice', 'General'];
const template = new mongoose.Schema({
  company: need('Company'),
  name: { type: String, required: true },
  use: { type: String, enum: MESSAGE_USES, required: true },
  text: { type: String, required: true },
  active: { type: Boolean, default: true },
}, { timestamps: true, optimisticConcurrency: true });
template.index({ company: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
export const MessageTemplate = mongoose.model('MessageTemplate', template);

// A WhatsApp message. Staff send it in WhatsApp themselves, so it waits until one of them says that it was sent.
// It is never removed: a cancelled one stays in the list.
const message = new mongoose.Schema({
  company: need('Company'),
  branch: need('Branch'),
  party: refTo('Party'),
  invoice: refTo('Invoice'),
  title: { type: String, required: true }, // the name of the ready-made message
  use: { type: String, enum: MESSAGE_USES, required: true },
  receiver: { type: String, required: true },
  number: { type: String, required: true }, // digits only, with the country code
  text: { type: String, required: true },
  amount: { type: Number, default: null }, // what was open when it was written, in the currency of the party
  currency: words,
  coveredBranches: [{ type: mongoose.ObjectId, ref: 'Branch' }], // the branches whose balance the amount counts
  state: { type: String, enum: ['waiting', 'sent', 'cancelled'], default: 'waiting' },
  preparedBy: { type: String, required: true },
  closedBy: words, // who sent or cancelled it
  closedAt: { type: Date, default: null },
}, { timestamps: true, optimisticConcurrency: true });
message.index({ company: 1, state: 1, createdAt: -1 });
message.index({ party: 1, state: 1, closedAt: -1 });
export const Message = mongoose.model('Message', message);
