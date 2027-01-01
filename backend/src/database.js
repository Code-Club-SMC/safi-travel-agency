import mongoose from 'mongoose';

// Unknown fields in a query are an error, so a typing mistake can never match every record.
mongoose.set('strictQuery', 'throw');

export async function connectDatabase(url) {
  await mongoose.connect(url, { serverSelectionTimeoutMS: 5000 });
  // Build the indexes now: usernames and emails must be unique before the first request.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

// Everything inside `work` is saved together, or not at all.
export function inTransaction(work) {
  return mongoose.connection.transaction(work);
}
