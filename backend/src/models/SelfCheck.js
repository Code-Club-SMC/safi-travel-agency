import mongoose from 'mongoose';

// The result of each nightly check of a company's books. `failures` need the accountant, `warnings` are things to finish.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true, index: true },
  at: { type: Date, default: Date.now },
  failures: [String],
  warnings: [String],
});

export const SelfCheck = mongoose.model('SelfCheck', schema);
