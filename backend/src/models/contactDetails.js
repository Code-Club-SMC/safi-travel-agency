import mongoose from 'mongoose';

const need = { type: String, required: true };
const words = { type: String, default: '' };

// Shared by vendors, customers, suppliers and sales officers.
export const contact = new mongoose.Schema({ name: need, designation: need, email: words, phone: words, fax: words }, { _id: false });
export const address = {
  address1: words,
  address2: words,
  state: words,
  postalCode: words,
  country: { type: mongoose.ObjectId, ref: 'Country', default: null },
  city: { type: mongoose.ObjectId, ref: 'City', default: null },
  fax: words,
  phone1: words,
  phone2: words,
};
