import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  priority: { type: Number, required: true },
  description: { type: String, default: '' },
  rights: [String],
}, { timestamps: true, optimisticConcurrency: true });

export const UserGroup = mongoose.model('UserGroup', schema);
