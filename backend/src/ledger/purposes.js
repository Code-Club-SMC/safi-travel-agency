// What a receipt can be for. Each purpose decides which way the money goes, which page and right it belongs to,
// and which accounts may stand on its other side. Section 7 of ACCOUNTING.md, P11 to P24, has the entries.
import { Account } from '../models/Account.js';
import { Party } from '../models/Party.js';
import { accountsInUse } from './chargeRules.js';
import { isUnder, moneyControls } from './posting.js';

const [IN, OUT] = [false, true];
const other = (title, out, more) => ({ title, out, page: 'other-receipts', ...more });
// `party` is the kind of party on the other side, and `credits` lets the form use up what is left of older documents.
export const PURPOSES = {
  'customer-receipt': { title: 'Customer receipt', out: IN, page: 'customer-receipts', party: 'customer', credits: true },
  'customer-payment': { title: 'Customer payment', out: OUT, page: 'customer-payments', party: 'customer' },
  'supplier-receipt': { title: 'Supplier receipt', out: IN, page: 'supplier-receipts', party: 'supplier' },
  'supplier-payment': { title: 'Supplier payment', out: OUT, page: 'supplier-payments', party: 'supplier', credits: true },
  expense: other('Expense, deposit or fixed asset', OUT),
  'expense-returned': other('Expense or deposit returned to us', IN),
  'staff-payment': other('Salary or advance to staff', OUT, { party: 'staff' }),
  'staff-receipt': other('Money back from staff', IN, { party: 'staff' }),
  'officer-payment': other('Commission paid to a sales officer', OUT, { party: 'officer' }),
  'owner-receipt': other('Owner puts money in', IN),
  'owner-payment': other('Owner takes money out', OUT),
  'loan-taken': other('Loan taken', IN),
  'loan-repaid': other('Loan we repay', OUT),
  'loan-given': other('Loan given', OUT),
  'loan-returned': other('Loan returned to us', IN),
  transfer: other('Transfer between our accounts', OUT),
  'other-income': other('Other income', IN),
};

// The accounts that each purpose may use, as { purpose: [account, …] }. Those of parties are left out: a party brings its own.
export async function accountsFor(session, books) {
  const { accounts } = books;
  const [all, money, parties, charges] = [
    await Account.find({ company: books.company, isControl: false, active: true }).sort('code').session(session).lean(),
    await moneyControls(session, books),
    new Set((await Party.distinct('account', { company: books.company }).session(session)).map(String)),
    await accountsInUse(session, books),
  ];
  const charged = new Set([...charges.used, ...charges.payable].map(String));
  const isMoney = (account) => money.some((control) => isUnder(account, control));
  const special = [accounts.seatBlocks, accounts.openingEquity, accounts.profitBroughtForward, accounts.exchangeDifference, accounts.voidCharge, accounts.selfCancellation].map(String);
  const free = all.filter((account) => !isMoney(account) && !parties.has(String(account._id)) && !special.includes(String(account._id)) && !isUnder(account, accounts.branchSettlement));
  const under = (...keys) => (account) => keys.some((key) => isUnder(account, accounts[key]));
  const equityHeading = all.find((account) => account._id.equals(accounts.openingEquity)).parent;

  const isExpense = (account) => (account.type === 'Expense' && !charged.has(String(account._id)) && !isUnder(account, accounts.salaryExpenses))
    || under('advances', 'otherLiabilities')(account) || (under('fixedAssets')(account) && !under('accumulatedDepreciation')(account));
  const isOwner = (account) => under('capital')(account) && !isUnder(account, equityHeading);
  const isLender = (account) => under('shortTermLiabilities', 'longTermLiabilities')(account) && !under('supplier', 'otherLiabilities')(account);
  const isBorrower = (account) => under('advances')(account) && account.personal;
  const isIncome = (account) => account.type === 'Income' && !charged.has(String(account._id));
  const rules = {
    expense: isExpense, 'expense-returned': isExpense, 'owner-receipt': isOwner, 'owner-payment': isOwner,
    'loan-taken': isLender, 'loan-repaid': isLender, 'loan-given': isBorrower, 'loan-returned': isBorrower, 'other-income': isIncome,
  };
  return {
    ...Object.fromEntries(Object.entries(rules).map(([purpose, rule]) => [purpose, free.filter(rule)])),
    transfer: all.filter(isMoney),
  };
}

// The accounts that a discount from a supplier can go to: it lowers a cost, or it is income.
export const supplierDiscountAccounts = (session, books) => Account.find({
  company: books.company, isControl: false, active: true, type: 'Income', _id: { $nin: [books.accounts.exchangeDifference, books.accounts.voidCharge, books.accounts.selfCancellation] },
}).sort('code').session(session).lean();
