import mongoose from 'mongoose';
import { config } from './config.js';
import { connectDatabase } from './database.js';
import { createMissingBooks } from './ledger/books.js';
import { createMissingCharges } from './ledger/standardCharges.js';
import { createMissingMessages, createStarterLists } from './starterLists.js';

let initialized = false;
let initialization;

async function initialize() {
  if (mongoose.connection.readyState !== 1) await connectDatabase(config.mongoUrl);
  await createStarterLists();
  await createMissingBooks();
  await createMissingCharges();
  await createMissingMessages();
}

export async function ensureInitialized() {
  if (initialized && mongoose.connection.readyState === 1) return;
  if (!initialization) {
    initialization = initialize()
      .then(() => { initialized = true; })
      .catch((error) => {
        initialized = false;
        throw error;
      })
      .finally(() => { initialization = null; });
  }
  await initialization;
}
