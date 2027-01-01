import mongoose from 'mongoose';

// The group of companies (GOC). There is one.
const schema = new mongoose.Schema({
  name: { type: String, required: true },
  currency: { type: String, required: true, default: 'PKR' },
}, { timestamps: true, optimisticConcurrency: true });

export const CompanyGroup = mongoose.model('CompanyGroup', schema);
