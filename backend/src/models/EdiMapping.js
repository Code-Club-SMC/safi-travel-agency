import mongoose from 'mongoose';

// Which charge field or city tax each code of a MIR file belongs to.
const schema = new mongoose.Schema({
  company: { type: mongoose.ObjectId, ref: 'Company', required: true },
  kind: { type: String, enum: ['charge', 'cityTax'], required: true },
  code: { type: String, required: true },
  field: { type: mongoose.ObjectId, ref: 'ChargeField', default: null },
  tax: { type: mongoose.ObjectId, ref: 'CityTax', default: null },
}, { timestamps: true, optimisticConcurrency: true });
// A code has one meaning, so it cannot be a charge field and a city tax at the same time.
schema.index({ company: 1, code: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

export const EdiMapping = mongoose.model('EdiMapping', schema);
