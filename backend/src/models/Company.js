import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  currency: { type: String, required: true, default: 'PKR' },
  licenceNumber: { type: String, default: '' },
  ntn: { type: String, default: '' },
  phone: { type: String, default: '' },
  address: { type: String, default: '' },
  messagesReady: { type: Boolean, default: false }, // it was given the first ready-made messages
}, { timestamps: true, optimisticConcurrency: true });

export const Company = mongoose.model('Company', schema);
