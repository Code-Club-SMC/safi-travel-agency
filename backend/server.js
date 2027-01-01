import { setTimeout as wait } from 'node:timers/promises';
import mongoose from 'mongoose';
import { config } from './src/config.js';
import { connectDatabase } from './src/database.js';
import { createApp } from './src/app.js';
import { createMissingBooks } from './src/ledger/books.js';
import { startNightlyCheck } from './src/ledger/selfCheck.js';
import { createMissingCharges } from './src/ledger/standardCharges.js';
import { createMissingMessages, createStarterLists } from './src/starterLists.js';

// MongoDB may start later than this server, or be restarted while it runs. Neither may stop the server.
while (mongoose.connection.readyState !== 1) {
  try {
    await connectDatabase(config.mongoUrl);
  } catch (error) {
    if (error.name !== 'MongooseServerSelectionError') throw error;
    console.error('MongoDB does not answer. Check that it is running and that MONGO_URL in .env is right. Trying again in 5 seconds.');
    await wait(5000);
  }
}
mongoose.connection.on('disconnected', () => console.error('The connection to MongoDB was lost. It is restored by itself when MongoDB runs again.'));
mongoose.connection.on('reconnected', () => console.log('Connected to MongoDB again.'));
await createStarterLists(); // first, because the standard charges need the ticket types
await createMissingBooks();
await createMissingCharges();
await createMissingMessages();
await startNightlyCheck();
createApp().listen(config.port, () => console.log(`Server ready on http://localhost:${config.port}`));
