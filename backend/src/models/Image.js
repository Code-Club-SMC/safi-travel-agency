import mongoose from 'mongoose';

// Logos and signatures. Kept in the database so that one backup covers everything.
const schema = new mongoose.Schema({
  type: { type: String, enum: ['image/png', 'image/jpeg'], required: true },
  data: { type: Buffer, required: true },
}, { timestamps: true });

export const Image = mongoose.model('Image', schema);
