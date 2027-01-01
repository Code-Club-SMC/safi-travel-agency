// Creates the first company, branch and administrator. It changes nothing when a user already exists.
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { connectDatabase } from '../src/database.js';
import { createFirstRecords } from '../src/setup.js';

const { SEED_COMPANY, SEED_USERNAME, SEED_EMAIL, SEED_PASSWORD } = process.env;
if (!SEED_COMPANY || !SEED_USERNAME || !SEED_EMAIL || (SEED_PASSWORD ?? '').length < 10) {
  throw new Error('Fill in SEED_COMPANY, SEED_USERNAME, SEED_EMAIL and SEED_PASSWORD (at least 10 characters) in .env.');
}
await connectDatabase(config.mongoUrl);
const created = await createFirstRecords({ company: SEED_COMPANY, username: SEED_USERNAME, email: SEED_EMAIL, password: SEED_PASSWORD });
console.log(created ? `Created ${SEED_COMPANY} and the user ${SEED_USERNAME}.` : 'Nothing to do: the database already has users.');
await mongoose.disconnect();
