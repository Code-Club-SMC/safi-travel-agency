import mongoose from 'mongoose';

const image = { type: mongoose.ObjectId, ref: 'Image', default: null };

const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  code: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  currency: { type: String, required: true, default: 'PKR' },
  phone: { type: String, default: '' },
  address: { type: String, default: '' },
  iataNumber: { type: String, default: '' },
  active: { type: Boolean, default: true },
  settlementAccount: { type: mongoose.ObjectId, ref: 'Account' }, // what the other branches owe this one
  logo1: image,
  logo2: image,
  signature1: image,
  signature2: image,
  signature3: image,
}, { timestamps: true, optimisticConcurrency: true });

export const Branch = mongoose.model('Branch', schema);
