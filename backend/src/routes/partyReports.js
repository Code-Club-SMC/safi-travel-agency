// The reports about customers and suppliers. A user who is limited to certain ones sees only those.
import { z } from 'zod';
import { companyOf } from '../ledger/books.js';
import { customerBalance, customerSupplierStatement, multiCurrency } from '../ledger/partyReports.js';
import { moneyControls } from '../ledger/posting.js';
import { fieldError } from '../lib/errors.js';
import { id, optionalId } from '../lib/validate.js';
import { ownParties, requireRight } from '../middleware/access.js';
import { Account } from '../models/Account.js';
import { Books } from '../models/Books.js';
import { ChargeField, CityTax } from '../models/charges.js';
import { Party } from '../models/Party.js';
import { BookingCategory, CustomerType, FlightClass, IataNumber, Room, TicketType, VisaType, VisitType } from '../models/sharedLists.js';
import { Vendor } from '../models/Vendor.js';
import { PARTY_CHOICE_RIGHTS } from '../resources.js';
import { beginningRow, currency, ledger, report, summaryByType, tick, withDates } from './financeReports.js';
import { paging, reportRoutes } from './reports.js';

// ---------- What the filters, and the customer batch policy, choose from ----------
reportRoutes.get('/party-options', requireRight(...PARTY_CHOICE_RIGHTS), async (request, response) => {
  const company = companyOf(request);
  const parties = (kind) => Party.find({ company, kind, ...ownParties(request, kind) }).sort('name').select('code name account customerType').lean();
  const list = (Model, filter = {}, select = 'name') => Model.find(filter).sort('name').select(select).lean();
  const [customers, suppliers, officers, customerTypes, vendors, iataNumbers, visaTypes, ticketTypes, visitTypes, categories, flightClasses, staff, cityTaxes, chargeFields, rooms, accounts] = await Promise.all([
    parties('customer'), parties('supplier'), parties('officer'), list(CustomerType),
    Vendor.find({ company }).sort('name').select('code name service').lean(), list(IataNumber), list(VisaType), list(TicketType),
    list(VisitType, { company }), list(BookingCategory), list(FlightClass), list(Party, { company, kind: 'staff' }, 'code name'), list(CityTax, { company }, 'code name'), list(ChargeField, { company, active: true, refundOnly: false }, 'name service'), list(Room),
    Account.find({ company, isControl: false, path: { $in: await moneyControls(null, await Books.findOne({ company }).lean()) } }).sort('code').select('code title').lean(),
  ]);
  response.json({ customers, suppliers, officers, customerTypes, vendors, iataNumbers, visaTypes, ticketTypes, visitTypes, categories, flightClasses, staff, cityTaxes, chargeFields, rooms, moneyAccounts: accounts.map(({ _id, code, title }) => ({ _id, code, name: title })) });
});

export async function findParty(books, request, kind, partyId) {
  const party = await Party.findOne({ $and: [{ _id: partyId, company: books.company, kind }, ownParties(request, kind)] }).lean();
  if (!party) throw fieldError(kind, `Choose a ${kind} from the list.`);
  return party;
}
export const findCustomers = (books, request, { customer, customerType }) => Party.find({
  $and: [{ company: books.company, kind: 'customer', ...(customer && { _id: customer }), ...(customerType && { customerType }) }, ownParties(request, 'customer')],
}).sort('name').populate({ path: 'customerType', select: 'name' }).populate({ path: 'city', select: 'name' }).populate({ path: 'country', select: 'name' }).lean();

// ---------- Lists ----------
const listRow = (party, index) => ({
  _id: party._id, no: index + 1, code: party.code, name: party.name, party: { kind: party.kind, _id: party._id },
  address: [party.address1, party.address2, party.city?.name, party.state, party.postalCode, party.country?.name].filter(Boolean).join(', '),
  phone: [party.phone1, party.phone2].filter(Boolean).join(', '),
  contact: party.contacts.map(({ name, designation, phone }) => [`${name} (${designation})`, phone].filter(Boolean).join(', ')).join('; '),
});

report('customer-list', z.object({ ...paging, customerType: optionalId }), async (books, input, request) => {
  const customers = await findCustomers(books, request, input);
  const typeOf = (customer) => customer.customerType?.name ?? 'No customer type';
  // Types in the order of their names, and customers without one last.
  const types = [...new Set(customers.map(typeOf))].sort((a, b) => (a === 'No customer type') - (b === 'No customer type') || a.localeCompare(b));
  const ordered = types.flatMap((type) => customers.filter((customer) => typeOf(customer) === type));
  const rows = ordered.flatMap((customer, index) => [
    ...(index && typeOf(ordered[index - 1]) === typeOf(customer) ? [] : [{ _id: `type-${customer.customerType?._id}`, heading: typeOf(customer) }]),
    listRow(customer, index),
  ]);
  return { rows, note: `${customers.length} ${customers.length === 1 ? 'customer' : 'customers'}.` };
});
report('supplier-list', z.object(paging), async (books, input, request) => {
  const suppliers = await Party.find({ company: books.company, kind: 'supplier', ...ownParties(request, 'supplier') }).sort('name').populate('city country', 'name').lean();
  return { rows: suppliers.map(listRow) };
});

// ---------- Balances and ledgers ----------
report('customer-balance', withDates({ customer: optionalId, customerType: optionalId, currency }), async (books, input, request) => ({
  ...await customerBalance(books, await findCustomers(books, request, input), input),
  note: input.currency === 'Company' ? 'An empty credit line means that the customer has no limit.' : 'Credit limits are in company currency, so they show only when the currency type is Company.',
}));

report('customer-general-ledger', withDates({ customer: id('Account'), includeOpening: tick(false), showSummary: tick(false) }), async (books, input, request) => {
  const customer = await findParty(books, request, 'customer', input.customer);
  const { rows, change, ending, beginning, subtitle } = await ledger(books, { ...input, account: String(customer.account) }, request);
  // This report has no type column, so the summary names the type in the description.
  const summary = () => summaryByType(rows, beginning).map((row) => ({ ...row, description: `${row.type}, ${row.description}` }));
  return {
    subtitle,
    rows: [beginningRow(input, beginning), ...(input.showSummary ? summary() : rows)],
    footer: [{ _id: 'total', bold: true, description: 'Total', ...change, balance: ending }],
  };
});

report('customer-multi-currency', withDates({ customer: id('Customer'), includeOpening: tick(false) }), async (books, input, request) => multiCurrency(books, await findParty(books, request, 'customer', input.customer), input));

export const dateType = z.enum(['Invoice date', 'Adjustment date'], 'Date type is required.').default('Adjustment date');
report('customer-supplier-statement', withDates({
  dateType, customer: id('Customer'), supplier: id('Supplier'), sort: z.enum(['Ascending', 'Descending']).default('Ascending'), currency,
  showFlightClass: tick(false), showPnr: tick(false), showRemarks: tick(false), includeOpening: tick(false),
}), async (books, input, request) => customerSupplierStatement(books, await findParty(books, request, 'customer', input.customer), await findParty(books, request, 'supplier', input.supplier), input));
