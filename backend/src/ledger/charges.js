// Works out a booking from its charges, by the rules in section 4 of ACCOUNTING.md: the amount of each
// charge, the totals of both sides, the margin and the ledger lines. It only calculates, and saves nothing.
import { AppError } from '../lib/errors.js';
import { convert, foreignText, MAX_AMOUNT, MAX_PERCENT, moneyText, percentOf } from '../lib/money.js';

const SIDES = ['customer', 'supplier'];
// Whose settings decide a charge on each side: the first one with a row for that side wins.
const LEVELS = {
  customer: ['customer', 'supplier', 'officer', 'vendor', 'template'],
  supplier: ['supplier', 'customer', 'officer', 'vendor', 'template'],
};
const same = (one, other) => String(one ?? '') === String(other ?? '');
const refuse = (message) => { throw new AppError(422, message); };

// The customer is debited for a charge that adds to a sale, and the supplier is credited. Taking away and refunding each turn it round.
export const partyIsDebited = (side, effect, refund) => ((side === 'customer') === (effect === 'adds')) !== refund;

function findRow({ mappings, refund, vendor, ticketType }, field, side) {
  const fits = (wanted, actual) => !wanted || same(wanted, actual);
  // The most exact row comes first: for this vendor and type, for this vendor, for this type, and then for all.
  const exactness = (row) => (row.vendor ? 2 : 0) + (row.ticketType ? 1 : 0);
  for (const level of LEVELS[side]) {
    const rows = (mappings[level] ?? []).filter((row) => same(row.field, field._id) && row[side].active && fits(row.vendor, vendor) && fits(row.ticketType, ticketType))
      .sort((a, b) => exactness(b) - exactness(a));
    // A refund without a row of its own uses the invoice row with its sides swapped.
    const row = rows.find((item) => item.refund === refund) ?? (refund && rows.find((item) => !item.refund));
    if (row) return { row, level };
  }
  return { row: null };
}

// Typed amounts first, then what the rates of a hotel or a visa come to, then percentages, then the tax on the commission, because each one needs those before it.
const TURN = { '': 0, PERCENTAGE: 1, 'WHT AIRLINE': 2 };
function amountsOf(input, side) {
  const unit = input[side].rate ? 1 : 100; // a percentage rounds to the whole rupee, or to the smallest unit of a foreign currency
  const byRole = {};
  const found = input.fields.filter((field) => field[side] && (input.refund || !field.refundOnly)).map((field) => {
    const { row, level } = findRow(input, field, side);
    // A fixed value is in company currency, except on the party's own row. In another currency than this side's, staff type the amount.
    const isKnown = !input[side].rate || level === side;
    const typed = input.amounts[field._id]?.[side] ?? null;
    const percent = input.amounts[field._id]?.[`${side}Percent`] ?? null; // staff can type a percentage in place of an amount
    const shown = input.shown.some((id) => same(id, field._id));
    const worked = input.worked[side]?.[field.role]?.amount ?? null;
    const starts = field.active && shown; // staff must see an amount that they did not type
    const formula = percent === null ? row?.formula ?? '' : row?.formula || 'PERCENTAGE';
    return {
      field, row, level, isKnown, typed: typed ?? worked, starts: starts || percent !== null, shown, formula, value: percent ?? row?.[side].value ?? null,
      typedAs: typed !== null ? 'amount' : worked !== null ? 'rate' : percent !== null ? 'percent' : '', turn: (typed ?? worked) === null ? TURN[formula] : 0,
    };
  });
  for (const item of found.toSorted((a, b) => a.turn - b.turn)) {
    const value = item.value ?? 0;
    if (item.typed !== null) item.amount = item.typed;
    else if (!item.starts) item.amount = 0;
    else if (item.turn === 0) item.amount = item.isKnown ? value : 0;
    else item.amount = percentOf(byRole[item.turn === 1 ? 'main' : 'commission'] ?? 0, value, unit);
    if (item.field.role) byRole[item.field.role] = item.amount;
  }
  return found;
}

// Amounts come from staff, so nothing about them is taken for granted.
function checkAmounts({ fields, amounts, cityTaxes, refund, ticketType, worked }) {
  const check = (name, amount) => {
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_AMOUNT) refuse(`${name} must be an amount of zero or more.`);
  };
  if (fields.some((field) => field.service === 'Ticket') && !ticketType) refuse('Choose the ticket type first. It decides which accounts the ticket uses.');
  for (const [id, typed] of Object.entries(amounts)) {
    const field = fields.find((item) => same(item._id, id)) ?? refuse('A charge on this booking no longer exists. Reload the page and try again.');
    for (const side of SIDES) {
      const percent = typed[`${side}Percent`] ?? null;
      if (percent !== null && (!Number.isSafeInteger(percent) || percent < 0 || percent > MAX_PERCENT)) refuse(`The percentage of ${field.name} must be from 0 to 100.`);
      if (percent && ['main', 'extraBed'].includes(field.role)) refuse(`${field.name} is a main charge, so it needs an amount and not a percentage.`);
      if (percent && !field[side]) refuse(`${field.name} has no ${side} side, so it cannot have a ${side} percentage.`);
      const amount = typed[side] ?? null;
      if (amount === null) continue;
      check(field.name, amount);
      if (amount && !field[side]) refuse(`${field.name} has no ${side} side, so it cannot have a ${side} amount.`);
      if (amount && field.refundOnly && !refund) refuse(`${field.name} is for refunds only.`);
    }
  }
  for (const side of SIDES) {
    for (const [role, { amount }] of Object.entries(worked[side] ?? {})) {
      if (amount && !fields.some((field) => field.role === role && field[side])) refuse(`There is no charge field for ${role === 'main' ? 'this charge' : 'the extra bed'} on the ${side} side. Add it on the Charge fields page, or empty its rate.`);
    }
  }
  for (const { tax, ...typed } of cityTaxes) SIDES.forEach((side) => check(tax.name, typed[side] ?? tax.amount));
}

// Each charge with its amount and its two accounts, also those of zero. An empty account in a row means the party.
export function chargesOf(input, side) {
  const { refund } = input;
  const party = input[side];
  const place = ({ name, effect, amount, debit, credit, turned, excluded = false, payable = null, ...more }) => {
    const isParty = !excluded && !payable;
    const accounts = [debit, credit].map((account) => account ?? payable ?? party.account);
    const others = [debit, credit].filter(Boolean);
    if (amount && others.some((account) => SIDES.some((one) => same(account, input[one].account)))) refuse(`${name} posts to the customer's or supplier's own account. Correct its charge settings.`);
    if (turned) accounts.reverse();
    const companyAmount = party.rate ? convert(amount, party.rate, party.precision) : amount;
    if (amount && !companyAmount) refuse(`${name}: ${foreignText({ foreignAmount: amount, rate: party.rate }, party.currency ?? '', party.precision)} is worth less than half a paisa. Correct the amount or the rate.`);
    return { ...more, name, side, effect, amount, companyAmount, debit: accounts[0], credit: accounts[1], isParty, payable: Boolean(payable) };
  };
  const charges = amountsOf(input, side).map(({ field, row, level = '', amount, shown, formula, value, typedAs }) => {
    const turned = refund && !row?.refund; // the row is kept as it was used, so for a refund already turned round
    // What is kept with the booking, so that a later correction works from the same settings.
    const kept = { field: field._id, role: field.role, refundOnly: field.refundOnly, shown, level, formula, value, typedAs, owed: field.payable ?? null, row: { debit: row?.[side][turned ? 'credit' : 'debit'] ?? null, credit: row?.[side][turned ? 'debit' : 'credit'] ?? null, exclude: row?.[side].exclude ?? false } };
    if (!row && !amount) return { ...kept, name: field.name, side, effect: field[side], amount, companyAmount: 0, debit: null, credit: null, isParty: true, payable: false };
    if (!row) refuse(`${field.name} has no accounts for the ${side} side${field.service === 'Ticket' ? ' of this ticket type' : ''}. Add them on the Service templates page.`);
    const { debit, credit, exclude } = row[side];
    return place({ ...kept, name: field.name, effect: field[side], amount, debit, credit, excluded: exclude, payable: side === 'supplier' ? field.payable : null, turned });
  });
  if (!input.cityTaxes.length) return charges;

  // A city tax without its own account uses the fare's account on the service template.
  const fare = input.fields.find((field) => field.role === 'main');
  const { row } = fare ? findRow({ ...input, mappings: { template: input.template ?? input.mappings.template }, refund: false }, fare, side) : {};
  const taxes = input.cityTaxes.map(({ tax, ...typed }) => {
    const account = side === 'customer' ? tax.customerCredit ?? row?.customer.credit : tax.supplierDebit ?? row?.supplier.debit;
    if (!account) refuse(`${tax.name} has no account for the ${side} side. Choose one on the City taxes page.`);
    return place({ tax: tax._id, typedAs: typed[side] === undefined || typed[side] === null ? '' : 'amount', name: tax.name, effect: 'adds', amount: typed[side] ?? tax.amount, debit: side === 'customer' ? null : account, credit: side === 'customer' ? account : null, turned: refund });
  });
  return [...charges, ...taxes];
}

const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);
const signed = (charge, amount) => (charge.effect === 'adds' ? amount : -amount);

// `fields` are the charge fields of the service, and `shown` the ids of those on the booking form. `mappings` holds the rows of the
// `customer`, the `supplier`, the sales `officer`, the `vendor` and the `template`. `vendor` is the id of the vendor.
// `amounts` is { [field id]: { customer, supplier, customerPercent, supplierPercent } } as staff typed them: an empty one is worked out from the row.
// `worked` holds what the rates of a hotel or a visa come to, from rates.js.
// `template` holds the rows that city taxes use, when `mappings` holds the settings that an older booking kept.
// `cityTaxes` is a list of { tax, customer, supplier }. `customer` and `supplier` are { account }, with a rate and
// precision when the party has a foreign currency. `officer` is { amount, expense, account }.
// `typeOf` gives the type of an account, such as 'Income'.
export function workOutBooking({ refund = false, ticketType = null, amounts = {}, worked = {}, cityTaxes = [], officer = null, typeOf, ...rest }) {
  const input = { ...rest, refund, ticketType, amounts, worked, cityTaxes };
  checkAmounts(input);
  return sumUp(SIDES.flatMap((side) => chargesOf(input, side)), { ...input, officer, typeOf });
}

// The totals, the ledger lines and the margin of charges that have their accounts. `input` has the customer, the supplier, the officer, whether it is a refund, and `typeOf`.
export function sumUp(charges, input) {
  const { refund, officer, typeOf } = input;
  const totals = Object.fromEntries(SIDES.map((side) => {
    const own = charges.filter((charge) => charge.side === side && charge.isParty);
    const net = sum(own, (charge) => signed(charge, charge.amount));
    if (net < 0) refuse(`The ${side} total would be ${moneyText(net, input[side].precision)}, and it cannot be below zero. Check the charges that take away from it.`);
    return [side, { gross: sum(own.filter((charge) => charge.effect === 'adds'), (charge) => charge.amount), net, companyNet: sum(own, (charge) => signed(charge, charge.companyAmount)) }];
  }));

  // One line for each account. A party in a foreign currency keeps a line for each charge, because each one was converted and rounded by itself.
  const balances = new Map(); // debits less credits
  const partyLines = [];
  const add = (account, amount) => balances.set(String(account), (balances.get(String(account)) ?? 0) + amount);
  for (const charge of charges.filter((one) => one.amount)) {
    const party = input[charge.side];
    for (const [column, account] of [['debit', charge.debit], ['credit', charge.credit]]) {
      if (party.rate && same(account, party.account)) partyLines.push({ account: String(account), debit: 0, credit: 0, [column]: charge.companyAmount, foreignAmount: charge.amount, rate: party.rate });
      else add(account, column === 'debit' ? charge.companyAmount : -charge.companyAmount);
    }
  }
  if (officer?.amount) {
    add(officer.expense, refund ? -officer.amount : officer.amount);
    add(officer.account, refund ? officer.amount : -officer.amount);
  }
  const lines = [...partyLines, ...[...balances].filter(([, balance]) => balance).map(([account, balance]) => ({ account, debit: Math.max(balance, 0), credit: Math.max(-balance, 0) }))];

  const balanceOf = (list) => sum(list, (line) => line.debit - line.credit);
  const direction = refund ? -1 : 1;
  const isRight = !balanceOf(lines) && SIDES.every((side) => balanceOf(lines.filter((line) => same(line.account, input[side].account))) === direction * (side === 'customer' ? 1 : -1) * totals[side].companyNet);
  if (!isRight) throw new Error('The lines of a booking do not agree with its totals');

  // What is charged to an asset, such as withholding tax, is not a cost. What is owed to someone else is.
  const onBalanceSheet = lines.filter((line) => !SIDES.some((side) => same(line.account, input[side].account)) && !['Income', 'Expense'].includes(typeOf(line.account)));
  return {
    charges,
    lines,
    totals: {
      ...totals,
      excluded: sum(charges.filter((charge) => !charge.isParty && !charge.payable), (charge) => charge.companyAmount),
      otherPayable: sum(charges.filter((charge) => charge.payable), (charge) => charge.companyAmount),
      officer: officer?.amount ?? 0,
      margin: direction * (totals.customer.companyNet - totals.supplier.companyNet) + balanceOf(onBalanceSheet),
    },
  };
}
