import { inTransaction } from './database.js';
import { createBooks } from './ledger/books.js';
import { recordChange } from './lib/audit.js';
import { hashPassword } from './lib/secrets.js';
import { Branch } from './models/Branch.js';
import { Company } from './models/Company.js';
import { CompanyGroup } from './models/CompanyGroup.js';
import { User } from './models/User.js';
import { createStarterLists } from './starterLists.js';

export async function createFirstRecords({ company: name, username, email, password }) {
  if (await User.exists({})) return false;
  await createStarterLists(); // the charges of the new company need the ticket types
  const passwordHash = await hashPassword(password);
  await inTransaction(async (session) => {
    await CompanyGroup.create([{ name }], { session });
    const [company] = await Company.create([{ name }], { session });
    const [branch] = await Branch.create([{ name, code: 'HO', company: company._id }], { session });
    await createBooks(session, company);
    const [user] = await User.create([{ username, email, passwordHash, displayName: 'Administrator', role: 'admin', branches: [branch._id] }], { session });
    await recordChange(session, { user, branch }, {
      module: 'User', reference: user.username, before: null, after: { Username: user.username, 'User role': 'Agency admin' }, reason: 'First setup',
    });
  });
  return true;
}
