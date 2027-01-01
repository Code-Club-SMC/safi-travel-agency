// Verifies ACCOUNTING.md: the charge mapping engine, every example entry, and the golden scenario.
// Usage, from the repo root: node specs/check-accounting.js ACCOUNTING.md   (sample data is invented)
const assert = require('assert');
const fs = require('fs');

// ---------- money: whole paisa ----------
const P100 = 100;
const toPaisa = (t) => {
  const m = /^([\d,]+)(?:\.(\d{2}))?$/.exec(String(t));
  assert(m, `bad amount: ${t}`);
  return Number(m[1].replace(/,/g, '')) * P100 + Number(m[2] || 0);
};
const fmt = (p) => {
  const a = Math.abs(p), rest = a % 100;
  return Math.floor(a / 100).toLocaleString('en-US') + (rest ? `.${String(rest).padStart(2, '0')}` : '');
};
const divHalfUp = (n, d) => { assert(n >= 0n && d > 0n); return Number((2n * n + d) / (2n * d)); };
// rate in hundredths of a percent, result to the whole rupee
const percentOf = (base, rate) => divHalfUp(BigInt(base) * BigInt(rate), 1000000n) * P100;
// exchange rate in millionths of a rupee per 1 unit, result to the paisa
const convert = (amount, rate) => divHalfUp(BigInt(amount) * BigInt(rate), 1000000n);
// company amount of part of a foreign item: worked out on what is still open, so the closing part takes the rest
const share = (openCompany, part, openForeign) => divHalfUp(BigInt(openCompany) * BigInt(part), BigInt(openForeign));
const split = (total, weights) => {
  const unit = total % P100 === 0 ? P100 : 1;
  const units = BigInt(total / unit), sum = weights.reduce((a, w) => a + BigInt(w), 0n);
  const parts = weights.map((w, i) => ({ i, n: Number((units * BigInt(w)) / sum), r: (units * BigInt(w)) % sum }));
  let left = Number(units) - parts.reduce((a, p) => a + p.n, 0);
  for (const p of [...parts].sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1))) if (left > 0) { p.n++; left--; }
  return parts.map((p) => p.n * unit);
};
assert.deepStrictEqual(split(100000, [1, 1, 1]), [33400, 33300, 33300]);
assert.deepStrictEqual(split(100001, [1, 1, 1]), [33334, 33334, 33333]);
assert.strictEqual(percentOf(toPaisa('45,250'), 500), toPaisa('2,263'));
assert.strictEqual(convert(toPaisa('300'), 278500000), toPaisa('83,550'));
{
  let c = 100001, f = 300; const parts = [];
  while (f) { const x = share(c, 100, f); parts.push(x); c -= x; f -= 100; }
  assert.deepStrictEqual(parts, [33334, 33334, 33333]); assert.strictEqual(c, 0);
}
assert.strictEqual(convert(1, 278500000), 279); // 0.01 at 278.5 = 2.785, rounds to 2.79

// ---------- chart: code, name, added by us ----------
const CHART = `
1000000000|ASSETS
1100000000|CURRENT ASSETS
1110000000|CASH & BANK ACCOUNTS
1111000000|CASH ACCOUNTS
1112000000|BANK ACCOUNTS
1120000000|RECEIVABLES
1121000000|CUSTOMERS
1130000000|PREPAID EXPENSES
1130000001|Seat blocks|added
1140000000|SHORT TERM INVESTMENTS
1150000000|ADVANCES & DEPOSITS
1150000001|Withholding tax
1160000000|BRANCH SETTLEMENT|added
1200000000|FIXED ASSETS
1210000000|FIXED ASSETS VALUE
1211000000|LONG TERM INVESTMENTS
1212000000|INTANGIBLE ASSETS
1213000000|SECURITY & LONG TERM DEPOSITS
1220000000|ACC. DEPRECIATION OF FIXED ASSETS
2000000000|LIABILITIES
2100000000|CURRENT LIABILITY
2110000000|PAYABLES
2111000000|SUPPLIERS
2120000000|SHORT TERM LOAN
2130000000|ACCRUED EXPENSES & OTHER LIABILITIES
2200000000|NON CURRENT LIABILITY
2210000000|LONG TERM LOAN
2220000000|BANK OVERDRAFTS
3000000000|CAPITAL
3100000000|OWNER INVESTMENT
3100000001|Owner capital|added
3100000002|Owner drawings|added
3200000000|RETAINED EARNING
3200000001|Opening balance equity
3200000002|Profit brought forward|added
4000000000|INCOME
4100000000|SALES
4110000000|TICKET SALE
4110000001|Ticket sale international
4110000002|Ticket sale domestic
4110000003|PSF international
4110000004|PSF domestic
4110000005|Commission international
4110000006|Commission domestic
4110000007|Ticket refund income international
4110000008|Ticket refund income domestic
4110000009|DOF international
4110000010|DOF domestic
4110000011|KBR from supplier
4200000000|COST OF SALES
4210000000|TICKET COST OF SALES
4210000001|Ticket cost of sale international
4210000002|Ticket cost of sale domestic
4210000003|KBP to customer
4300000000|OPERATING INCOME
4300000001|Void income
4300000002|Exchange difference
4300000003|Self cancellation
4300000004|Other income|added
4400000000|SERVICES INCOME
4400000001|Hotel income
4400000002|Transport income
4400000003|Visa income
4400000004|Insurance income
4400000005|Other services income
5000000000|EXPENSE
5000000001|Printing & stationery
5000000002|Tea & entertainment
5000000003|Petrol
5000000004|Office expense
5000000005|Parking
5100000000|OPERATING EXPENSES
5100000001|Discount given
5100000002|Sales officer commission|added
5100000003|Bad debts|added
5200000000|INTEREST EXPENSE & TAXES
5200000001|Bank charges|added
5300000000|ADMINISTRATIVE EXPENSES
5300000001|Office rent
5300000002|Depreciation|added
5310000000|SALARY EXPENSES
5320000000|UTILITY EXPENSES
5330000000|REPAIR & MAINTENANCE EXPENSE`.trim().split('\n').map((l) => { const [code, name, added] = l.split('|'); return { code, name, added: !!added }; });
const codes = new Set(CHART.map((a) => a.code));
const parentOf = (code) => { // the longest control prefix above this account
  if (/0{6}$/.test(code)) { const s = code.replace(/0+$/, ''); return s.length === 1 ? null : s.slice(0, -1).padEnd(10, '0'); }
  return code.slice(0, 4) + '000000';
};
for (const a of CHART) { const p = parentOf(a.code); assert(!p || codes.has(p), `${a.code} has no parent ${p}`); }

// short names used in the examples -> account code. X.. = example account opened under that control account
const NAME = {
  'Ticket sale': '4110000001', 'Ticket cost': '4210000001', PSF: '4110000003', Commission: '4110000005', 'Refund income': '4110000007', DOF: '4110000009',
  'KB received': '4110000011', 'KB paid': '4210000003', 'Void income': '4300000001', 'Exchange difference': '4300000002', 'Other income': '4300000004',
  'Hotel income': '4400000001', 'Transport income': '4400000002', 'Visa income': '4400000003', 'Insurance income': '4400000004', 'Other services income': '4400000005',
  'Office expense': '5000000004', Discount: '5100000001', 'Officer commission': '5100000002', 'Bad debts': '5100000003', 'Bank charges': '5200000001', 'Office rent': '5300000001', Depreciation: '5300000002',
  'Withholding tax': '1150000001', 'Seat blocks': '1130000001', 'Opening equity': '3200000001', 'Profit brought forward': '3200000002', 'Owner capital': '3100000001', 'Owner drawings': '3100000002',
  Cash: '1111X', 'Bank A': '1112X', 'Bank B': '1112X', Customer: '1121X', Supplier: '2111X', Officer: '2130X', Staff: '2130X', Lender: '2120X', Borrower: '1150X', 'Staff salary': '5310X', 'Acc. depreciation': '1220X',
  'Settlement Main': '1160X', 'Settlement City': '1160X', Landlord: '2130X',
};
const parse = (cell) => cell.split('; ').map((s) => { const m = /^(.+) ([\d,.]+)$/.exec(s); assert(m, `bad line: ${s}`); return { name: m[1], amount: toPaisa(m[2]) }; });
const total = (ls) => ls.reduce((a, l) => a + l.amount, 0);
const balanced = (id, dr, cr, names) => {
  const d = parse(dr), c = parse(cr);
  for (const l of [...d, ...c]) { assert(l.amount > 0 && Number.isSafeInteger(l.amount), `${id}: zero line`); assert(names[l.name], `${id}: unknown account ${l.name}`); }
  const all = [...d, ...c].map((l) => l.name);
  assert.strictEqual(new Set(all).size, all.length, `${id}: an account appears twice`);
  assert.strictEqual(total(d), total(c), `${id} does not balance: ${fmt(total(d))} / ${fmt(total(c))}`);
  return { d, c };
};

// ---------- charge fields and default mapping ----------
// side: [effect on the party total on an invoice (+ adds, - takes off), account on the other leg]
const TAXES = ['SP', 'RG', 'PK', 'YR', 'YI', 'YD', 'YQ', 'PB', 'XZ', 'City tax'];
const FIELDS = {
  FARE: { c: ['+', 'Ticket sale'], s: ['+', 'Ticket cost'] },
  ...Object.fromEntries(TAXES.map((t) => [t, { c: ['+', 'Ticket sale'], s: ['+', 'Ticket cost'] }])),
  DOF: { c: ['+', 'DOF'] }, PSF: { c: ['+', 'PSF'] }, DIS: { c: ['-', 'Discount'] },
  COM: { s: ['-', 'Commission'] }, WHT_AIRLINE: { s: ['+', 'Withholding tax'] }, 'PSF/P': { s: ['+', 'Ticket cost'] },
  KB: { c: ['-', 'KB paid'], s: ['-', 'KB received'] },
  CC: { refundOnly: true, c: ['-', 'Refund income'], s: ['-', 'Refund income'] },
  'H.CHR': { c: ['+', 'Hotel income'], s: ['+', 'Hotel income'] }, 'H.E.CHR': { c: ['+', 'Hotel income'], s: ['+', 'Hotel income'] },
  'T.CRG': { c: ['+', 'Transport income'], s: ['+', 'Transport income'] }, 'V.CHR': { c: ['+', 'Visa income'], s: ['+', 'Visa income'] },
  'I.CHR': { c: ['+', 'Insurance income'], s: ['+', 'Insurance income'] }, 'O.CHR': { c: ['+', 'Other services income'], s: ['+', 'Other services income'] },
  'SPO.COM': { x: ['Officer commission', '$OFFICER'] }, // excluded from both totals: fixed debit and credit
};
// Every charge side becomes one debit leg and one credit leg of the same amount, so an entry cannot be out of balance.
// On a refund the legs swap. CC is typed as a deduction, so it swaps back.
const legs = (field, side, refund) => {
  const f = FIELDS[field];
  if (side === 'x') { const [d, c] = f.x; return refund ? [c, d] : [d, c]; }
  const [sign, other] = f[side], party = side === 'c' ? '$CUSTOMER' : '$SUPPLIER';
  assert(!f.refundOnly || refund, `${field} is for refunds only`);
  let partyDebit = side === 'c' ? sign === '+' : sign === '-';
  if (refund) partyDebit = !partyDebit;
  return partyDebit ? [party, other] : [other, party];
};
const validateMapping = (field, side, refund, [d, c]) => {
  const [sign] = FIELDS[field][side], party = side === 'c' ? '$CUSTOMER' : '$SUPPLIER', wrong = side === 'c' ? '$SUPPLIER' : '$CUSTOMER';
  if (d === c) return 'same account on both sides';
  if ([d, c].includes(wrong)) return `${wrong} is not allowed on this side`;
  if (!([d, c].includes(party))) return `${party} is missing`;
  const other = d === party ? c : d;
  if (/^(1111|1112|1121|1160|2111)/.test(NAME[other] || '') || other === 'Opening equity') return `${other} cannot be used in a mapping`;
  const [okD] = legs(field, side, refund);
  if ((d === party) !== (okD === party)) return 'party is on the wrong side';
  return null;
};
for (const [f, def] of Object.entries(FIELDS)) for (const side of ['c', 's']) if (def[side]) for (const refund of def.refundOnly ? [true] : [false, true]) {
  const [d, c] = legs(f, side, refund);
  assert.strictEqual(validateMapping(f, side, refund, [d, c]), null);
  assert.strictEqual(validateMapping(f, side, refund, [c, d]), 'party is on the wrong side');
}
assert(validateMapping('FARE', 'c', false, ['$CUSTOMER', 'Cash']) && validateMapping('FARE', 'c', false, ['$CUSTOMER', '$SUPPLIER']) && validateMapping('FARE', 'c', false, ['Discount', 'PSF']));

// which row wins: the first level that has this side switched on (the side's own party first); inside a level, vendor + type, vendor, type, any
const LEVELS = { c: ['Customer', 'Supplier', 'Officer', 'Vendor', 'Template'], s: ['Supplier', 'Customer', 'Officer', 'Vendor', 'Template'] };
const pickRow = (rows, side, booking) => rows
  .filter((r) => r[side] && (!r.vendor || r.vendor === booking.vendor) && (!r.type || r.type === booking.type))
  .sort((a, b) => LEVELS[side].indexOf(a.level) - LEVELS[side].indexOf(b.level) || (b.vendor ? 2 : 0) + (b.type ? 1 : 0) - ((a.vendor ? 2 : 0) + (a.type ? 1 : 0)))[0];
{
  const rows = [{ level: 'Template', c: 1, s: 1, id: 'T' }, { level: 'Vendor', vendor: 'V1', type: 'Int', s: 1, id: 'V' }, { level: 'Customer', c: 1, id: 'C' }, { level: 'Customer', vendor: 'V1', c: 1, id: 'CV' }];
  assert.strictEqual(pickRow(rows, 'c', { vendor: 'V1', type: 'Int' }).id, 'CV');
  assert.strictEqual(pickRow(rows, 'c', { vendor: 'V2', type: 'Int' }).id, 'C');
  assert.strictEqual(pickRow(rows, 's', { vendor: 'V1', type: 'Int' }).id, 'V'); // customer rows have the supplier side off
  assert.strictEqual(pickRow(rows, 's', { vendor: 'V1', type: 'Dom' }).id, 'T');
  const both = [{ level: 'Customer', c: 1, s: 1, id: 'C' }, { level: 'Supplier', c: 1, s: 1, id: 'S' }];
  assert.strictEqual(pickRow(both, 'c', {}).id, 'C'); assert.strictEqual(pickRow(both, 's', {}).id, 'S');
}
// booking: { refund, customer, supplier, officer, block, charges: { FARE: { c, s, x } } } -> entry text
const totals = (b) => {
  const t = { c: 0, s: 0, x: 0 };
  for (const [f, v] of Object.entries(b.charges)) for (const side of ['c', 's', 'x']) if (v[side]) {
    if (side === 'x') t.x += v.x; else t[side] += (FIELDS[f][side][0] === '+' ? 1 : -1) * v[side];
  }
  return t;
};
const buildEntry = (b) => {
  const net = new Map(), who = { $CUSTOMER: b.customer, $SUPPLIER: b.block ? 'Seat blocks' : b.supplier, $OFFICER: b.officer };
  const add = (acc, amt) => { const n = who[acc] || acc; net.set(n, (net.get(n) || 0) + amt); };
  for (const [f, v] of Object.entries(b.charges)) for (const side of ['c', 's', 'x']) if (v[side]) {
    const [d, c] = legs(f, side, !!b.refund);
    add(d, v[side]); add(c, -v[side]);
  }
  const t = totals(b), sign = b.refund ? -1 : 1; // the party lines must equal the booking totals
  if (t.c) assert.strictEqual(net.get(who.$CUSTOMER), sign * t.c);
  if (t.s) assert.strictEqual(net.get(who.$SUPPLIER), -sign * t.s);
  const text = (s) => [...net].filter(([, a]) => a * s > 0).map(([n, a]) => `${n} ${fmt(a)}`).join('; ');
  return [text(1), text(-1)];
};
const R = toPaisa;
const ex = (charges, more = {}) => buildEntry({ customer: 'Customer', supplier: 'Supplier', officer: 'Officer', charges, ...more });
const TICKET = { FARE: { c: R('50,000'), s: R('50,000') }, PK: { c: R('12,000'), s: R('12,000') }, PSF: { c: R('1,500') }, DIS: { c: R('500') }, COM: { s: percentOf(R('50,000'), 500) }, WHT_AIRLINE: { s: percentOf(R('2,500'), 1000) } };
const BACK = (keep, penalty) => ({ FARE: TICKET.FARE, PK: TICKET.PK, DIS: TICKET.DIS, COM: TICKET.COM, WHT_AIRLINE: TICKET.WHT_AIRLINE, CC: { c: R(keep), s: R(penalty) } });
const flip = ([d, c]) => [c, d];

// hotel charges by costing option: [H.CHR, H.E.CHR]
const hotelCharge = (option, { room, bed = 0, nights, rooms = 1, pax = 1, extraBeds = 0 }) => {
  if (option === 'Pax') return [room * pax, 0];
  const h = room * nights * { Bed: pax, Room: rooms }[option];
  assert(Number.isSafeInteger(h), `unknown costing option ${option}`);
  return [h, bed * nights * extraBeds];
};
// same shape as the one saved booking we have seen: 5 nights, 1 room, 1 passenger, 1 extra bed gives the room charge once and no bed charge
assert.deepStrictEqual(hotelCharge('Pax', { room: R('9,000'), bed: R('700'), nights: 5, rooms: 1, pax: 1, extraBeds: 1 }), [R('9,000'), 0]);
const STAY = { room: R('10,000'), bed: R('2,000'), nights: 5, rooms: 2, pax: 4, extraBeds: 1 };

// ---------- posting examples ----------
const EX = [
  ['P1', ...ex(TICKET)],
  ['P2', ...ex({ 'H.CHR': { c: R('40,000'), s: R('34,000') } })],
  ['P3', ...ex({ 'H.CHR': { c: R('30,000'), s: R('34,000') } })],
  ['P4', ...ex({ 'SPO.COM': { x: percentOf(R('50,000'), 100) } })],
  ['P5', ...ex({ KB: { s: R('3,000'), c: R('2,000') } })],
  ['P6', ...ex(BACK('4,000', '3,000'), { refund: true })],
  ['P7', ...ex(BACK('1,000', '3,000'), { refund: true })],
  ['P8', ...ex({ 'H.CHR': { c: R('35,000'), s: R('30,000') } }, { refund: true })],
  ['P9', ...flip(ex(TICKET))],
  ['P10', 'Customer 1,000', 'Void income 600; Supplier 400'],
  ['P11', 'Cash 20,000', 'Customer 20,000'],
  ['P12', 'Customer 10,000', 'Cash 10,000'],
  ['P13', 'Bank A 15,000', 'Supplier 15,000'],
  ['P14', 'Supplier 50,000', 'Bank A 50,000'],
  ['P15', 'Office expense 3,000', 'Cash 3,000'],
  ['P16', 'Staff 40,000', 'Cash 40,000'],
  ['P17', 'Officer 5,000', 'Cash 5,000'],
  ['P18', 'Bank A 100,000', 'Owner capital 100,000'],
  ['P19', 'Owner drawings 20,000', 'Cash 20,000'],
  ['P20', 'Bank A 80,000', 'Lender 80,000'],
  ['P21', 'Lender 30,000', 'Bank A 30,000'],
  ['P22', 'Borrower 25,000', 'Cash 25,000'],
  ['P23', 'Bank B 60,000', 'Bank A 60,000'],
  ['P24', 'Bank A 700', 'Other income 700'],
  ['P25', 'Customer 30,000', 'Bank A 30,000'],
  ['P26', 'Bank A 45,000', 'Supplier 45,000'],
  ['P27', 'Withholding tax 500', 'Customer 500'],
  ['P28', 'Supplier 22,000', 'Customer 22,000'],
  ['P29', 'Discount 1,000', 'Customer 1,000'],
  ['P30', 'Bad debts 4,000', 'Customer 4,000'],
  ['P31', 'Customer 900', 'Ticket sale 900'],
  ['P32', 'Ticket cost 1,200', 'Supplier 1,200'],
  ['P33', 'Staff salary 50,000', 'Staff 50,000'],
  ['P34', 'Office rent 35,000', 'Landlord 35,000'],
  ['P35', 'Supplier 18,000', 'Customer 18,000'],
  ['P36', 'Depreciation 6,000', 'Acc. depreciation 6,000'],
  ['P37', 'Customer 90,000', 'Settlement City 90,000'],
  ['P38', 'Settlement Main 90,000', 'Customer 90,000'],
  ['P39', 'Settlement City 60,000', 'Bank A 60,000'],
  ['P40', 'Bank B 60,000', 'Settlement Main 60,000'],
  ['P41', 'Hotel income 83,550', 'Supplier 83,550'],
  ['P42', 'Supplier 84,375', 'Bank A 84,375'],
  ['P43', 'Exchange difference 825', 'Supplier 825'],
  ['P44', 'Seat blocks 125,000', 'Supplier 125,000'],
  ['P45', ...ex({ FARE: { c: R('47,000'), s: split(R('125,000'), [1, 1, 1])[0] } }, { block: true })],
  ['P46', 'Supplier 41,666', 'Seat blocks 41,666'],
  ['P47', 'Ticket cost 41,666', 'Seat blocks 41,666'],
];
for (const [id, d, c] of EX) balanced(id, d, c, NAME);
assert.strictEqual(convert(R('300'), 281250000), R('84,375'));

// ---------- golden scenario ----------
const G = { // account name -> [code, home currency]
  'Cash Main': '1111000001', 'Bank A': '1112000001', 'Bank B': '1112000002', Cedar: '1121000001', Walnut: '1121000002', Olive: '1121000003', 'Maple (customer)': '1121000004',
  'Seat blocks': '1130000001', 'Withholding tax': '1150000001', 'Settlement Main': '1160000001', 'Settlement City': '1160000002',
  Skyline: '2111000001', Harbour: '2111000002', 'Maple (supplier)': '2111000003', Dune: '2111000004', 'Aster (staff)': '2130000001', 'Birch (officer)': '2130000002',
  'Owner capital': '3100000001', 'Opening equity': '3200000001', 'Profit brought forward': '3200000002',
  'Ticket sale': '4110000001', PSF: '4110000003', Commission: '4110000005', 'Refund income': '4110000007', 'Ticket cost': '4210000001', 'Exchange difference': '4300000002', 'Hotel income': '4400000001', 'Visa income': '4400000003',
  'Office expense': '5000000004', Discount: '5100000001', 'Officer commission': '5100000002', 'Bank charges': '5200000001', 'Aster salary': '5310000001',
};
const isParty = (n) => /^(1121|2111|2130)/.test(G[n]);
const fares = ['45,250', '45,250', '33,950'].map(R), taxes = ['11,300', '11,300', '9,750'].map(R);
const psf = fares.map((f) => percentOf(f, 250)), com = fares.map((f) => percentOf(f, 500)), wht = com.map((c) => percentOf(c, 1000)), spo = fares.map((f) => percentOf(f, 100));
const dis = split(R('1,000'), fares);
const tickets = fares.map((f, i) => ({ customer: 'Cedar', supplier: 'Skyline', officer: 'Birch (officer)', charges: { FARE: { c: f, s: f }, PK: { c: taxes[i], s: taxes[i] }, PSF: { c: psf[i] }, DIS: { c: dis[i] }, COM: { s: com[i] }, WHT_AIRLINE: { s: wht[i] }, 'SPO.COM': { x: spo[i] } } }));
const cc = [R('5,000'), R('3,500')];
const refund3 = { refund: true, customer: 'Cedar', supplier: 'Skyline', officer: 'Birch (officer)', charges: { FARE: { c: fares[2], s: fares[2] }, PK: { c: taxes[2], s: taxes[2] }, DIS: { c: dis[2] }, COM: { s: com[2] }, WHT_AIRLINE: { s: wht[2] }, CC: { c: cc[0], s: cc[1] }, 'SPO.COM': { x: spo[2] } } };
// every hotel in the scenario uses costing option Pax with one passenger, so H.CHR is the room charge entered, whatever the nights
for (const v of ['40,000', '38,500', '34,000', '90,000', '300']) for (const nights of [1, 5]) assert.strictEqual(hotelCharge('Pax', { room: R(v), nights })[0], R(v));
const svc = (customer, supplier, field, c, s) => ({ customer, supplier, charges: { [field]: { c: R(c), s: typeof s === 'number' ? s : R(s) } } });
const si2a = svc('Walnut', 'Harbour', 'H.CHR', '40,000', '34,000'), si2b = svc('Walnut', 'Harbour', 'H.CHR', '38,500', '34,000');
const si3 = svc('Walnut', 'Maple (supplier)', 'V.CHR', '25,000', '22,000');
const usd = R('300'), billRate = 278500000, payRate = 281250000, bill = convert(usd, billRate), paid = convert(usd, payRate);
const si4 = svc('Maple (customer)', 'Dune', 'H.CHR', '90,000', bill);
const seats = split(R('125,000'), [1, 1, 1]);
const seat = (i) => ({ customer: 'Walnut', block: true, charges: { FARE: { c: R('47,000'), s: seats[i] } } });
const BOOKINGS = { 'SI-1': tickets, 'SI-2': [si2b], 'SI-3': [si3], 'SI-4': [si4], 'SI-5': [seat(0), seat(1)], 'CN-1': [refund3] };

const O = '2027-06-30', d = (n) => `2027-07-${String(n).padStart(2, '0')}`;
const E = [ // date, branch, document, event, debit, credit, foreign amount on a party line
  [O, 'Main', 'OPN-1', 'Opening cash', 'Cash Main 100,000', 'Opening equity 100,000'],
  [O, 'Main', 'OPN-2', 'Opening Bank A', 'Bank A 400,000', 'Opening equity 400,000'],
  [O, 'City', 'OPN-3', 'Opening Bank B', 'Bank B 50,000', 'Opening equity 50,000'],
  [O, 'Main', 'OPN-4', 'Cedar opening invoice, Sale, 15 Apr', 'Cedar 45,000', 'Opening equity 45,000'],
  [O, 'Main', 'OPN-5', 'Cedar opening invoice, Sale, 10 Jun', 'Cedar 15,000', 'Opening equity 15,000'],
  [O, 'Main', 'OPN-6', 'Walnut opening invoice, Refund', 'Opening equity 8,000', 'Walnut 8,000'],
  [O, 'Main', 'OPN-7', 'Olive opening invoice, Refund', 'Opening equity 5,000', 'Olive 5,000'],
  [O, 'Main', 'OPN-8', 'Maple opening balance, one amount', 'Maple (customer) 30,000', 'Opening equity 30,000'],
  [O, 'Main', 'OPN-9', 'Skyline opening balance, one amount', 'Opening equity 250,000', 'Skyline 250,000'],
  [O, 'Main', 'OPN-10', 'Harbour holds our advance', 'Harbour 5,000', 'Opening equity 5,000'],
  [O, 'Main', 'OPN-11', 'Aster holds a salary advance', 'Aster (staff) 2,000', 'Opening equity 2,000'],
  [O, 'Main', 'OPN-12', 'Owner capital', 'Opening equity 300,000', 'Owner capital 300,000'],
  [O, 'Main', 'JV-1', 'Close opening equity, Main', 'Opening equity 34,000', 'Profit brought forward 34,000'],
  [O, 'City', 'JV-2', 'Close opening equity, City', 'Opening equity 50,000', 'Profit brought forward 50,000'],
  [d(5), 'Main', 'SI-1', 'Ticket 1', ...buildEntry(tickets[0])],
  [d(5), 'Main', 'SI-1', 'Ticket 2', ...buildEntry(tickets[1])],
  [d(5), 'Main', 'SI-1', 'Ticket 3', ...buildEntry(tickets[2])],
  [d(6), 'Main', 'SI-2', 'Hotel for Walnut', ...buildEntry(si2a)],
  [d(7), 'Main', 'SI-3', 'Visa for Walnut, bought from Maple', ...buildEntry(si3)],
  [d(8), 'Main', 'BR-1', 'Cedar pays by bank', 'Bank A 100,000', 'Cedar 100,000'],
  [d(6), 'Main', 'SI-2', 'Corrected on 9 Jul: mirror', ...flip(buildEntry(si2a))],
  [d(6), 'Main', 'SI-2', 'Corrected on 9 Jul: right price', ...buildEntry(si2b)],
  [d(10), 'Main', 'CRV-1', 'Cedar pays cash, on account', 'Cash Main 50,000', 'Cedar 50,000'],
  [d(10), 'Main', 'PNR-1', 'Block of 3 seats bought', 'Seat blocks 125,000', 'Skyline 125,000'],
  [d(11), 'City', 'SI-4', 'Hotel for Maple, supplier bill USD 300 at 278.50', ...buildEntry(si4), { Dune: usd }],
  [d(12), 'Main', 'BP-1', 'Pay Skyline', 'Skyline 200,000', 'Bank A 200,000'],
  [d(13), 'Main', 'SI-5', 'Seat 1 from the block', ...buildEntry(seat(0))],
  [d(13), 'Main', 'SI-5', 'Seat 2 from the block', ...buildEntry(seat(1))],
  [d(14), 'Main', 'JV-3', 'Set off Maple customer and supplier', 'Maple (supplier) 22,000', 'Maple (customer) 22,000'],
  [d(15), 'Main', 'BR-2', 'Cheque from Walnut', 'Bank A 30,000', 'Walnut 30,000'],
  [d(16), 'Main', 'BR-3', 'Second cheque from Walnut', 'Bank A 25,000', 'Walnut 25,000'],
  [d(17), 'Main', 'BR-4', 'Maple pays Main for the City invoice', 'Bank A 90,000', 'Maple (customer) 90,000'],
  [d(17), 'Main', 'BT-1', 'Allocation BR-4 to SI-4, Main side', 'Maple (customer) 90,000', 'Settlement City 90,000'],
  [d(17), 'City', 'BT-1', 'Allocation BR-4 to SI-4, City side', 'Settlement Main 90,000', 'Maple (customer) 90,000'],
  [d(18), 'Main', 'CN-1', 'Refund ticket 3', ...buildEntry(refund3)],
  [d(19), 'Main', 'BR-2', 'Cheque bounced', 'Walnut 30,000', 'Bank A 30,000'],
  [d(19), 'Main', 'EXP-1', 'Bank charge for the bounce', 'Bank charges 500', 'Bank A 500'],
  [d(21), 'Main', 'FT-1', 'Send 60,000 to City, Main side', 'Settlement City 60,000', 'Bank A 60,000'],
  [d(21), 'City', 'FT-1', 'Send 60,000 to City, City side', 'Bank B 60,000', 'Settlement Main 60,000'],
  [d(23), 'City', 'BP-2', 'Pay Dune USD 300 at 281.25', `Dune ${fmt(paid)}`, `Bank B ${fmt(paid)}`, { Dune: usd }],
  [d(23), 'City', 'XD-1', 'Allocation BP-2 to SI-4', `Exchange difference ${fmt(paid - bill)}`, `Dune ${fmt(paid - bill)}`, { Dune: 0 }],
  [d(24), 'Main', 'EXP-2', 'Office expense', 'Office expense 3,500', 'Cash Main 3,500'],
  [d(25), 'Main', 'BP-3', 'Cheque to Harbour, not cleared', 'Harbour 29,000', 'Bank A 29,000'],
  [d(31), 'Main', 'JV-4', 'July salary for Aster', 'Aster salary 10,000', 'Aster (staff) 10,000'],
  [d(31), 'Main', 'CPV-1', 'Pay Aster the rest', 'Aster (staff) 8,000', 'Cash Main 8,000'],
].map((e, i) => [`G${i + 1}`, ...e]);

const lines = [];
for (const [id, date, branch, doc, , dr, cr, fx = {}] of E) {
  const e = balanced(id, dr, cr, G);
  const add = (l, s) => {
    if (/^111[12]/.test(G[l.name])) assert(/^(CRV|CPV|BR|BP|EXP|FT|OPN)-/.test(doc), `${id}: only Receipts and openings touch money`);
    lines.push({ id, date, branch, doc, name: l.name, code: G[l.name], net: s * l.amount, fx: l.name in fx ? s * fx[l.name] : s * l.amount });
  };
  e.d.forEach((l) => add(l, 1)); e.c.forEach((l) => add(l, -1));
}
const sum = (f, k = 'net') => lines.filter(f).reduce((a, l) => a + l[k], 0);
const END = d(31), BR = ['Main', 'City'];

// ---------- allocations, in the party's currency ----------
const A = [
  [d(6), 'OPN-6', 'SI-2', 'Walnut', '8,000'], [d(6), 'OPN-10', 'SI-2', 'Harbour', '5,000'],
  [d(8), 'BR-1', 'OPN-4', 'Cedar', '45,000'], [d(8), 'BR-1', 'SI-1', 'Cedar', '55,000'],
  [d(12), 'BP-1', 'OPN-9', 'Skyline', '200,000'],
  [d(14), 'JV-3', 'OPN-8', 'Maple (customer)', '22,000'], [d(14), 'JV-3', 'SI-3', 'Maple (supplier)', '22,000'],
  [d(15), 'BR-2', 'SI-2', 'Walnut', '30,000', d(19)], [d(16), 'BR-3', 'SI-3', 'Walnut', '25,000'],
  [d(17), 'BR-4', 'SI-4', 'Maple (customer)', '90,000'],
  [d(18), 'CN-1', 'SI-1', 'Cedar', fmt(totals(refund3).c)], [d(18), 'CN-1', 'SI-1', 'Skyline', fmt(totals(refund3).s)], [d(18), 'CN-1', 'SI-1', 'Birch (officer)', fmt(spo[2])],
  [d(20), 'CRV-1', 'OPN-5', 'Cedar', '15,000'], [d(20), 'CRV-1', 'SI-1', 'Cedar', '35,000'],
  [d(23), 'BP-2', 'SI-4', 'Dune', '300'], [d(25), 'BP-3', 'SI-2', 'Harbour', '29,000'],
  [d(31), 'OPN-11', 'JV-4', 'Aster (staff)', '2,000'], [d(31), 'CPV-1', 'JV-4', 'Aster (staff)', '8,000'],
].map(([date, from, to, name, amt, released]) => ({ date, from, to, name, amount: R(amt), released }));
const isAuto = (doc) => /^(BT|XD)-/.test(doc); // made by an allocation, so not an item themselves
const item = (doc, name, day, k = 'fx') => sum((l) => l.doc === doc && l.name === name && l.date <= day, k);
const branchOf = (doc) => lines.find((l) => l.doc === doc).branch;
const used = (doc, name, day) => A.filter((a) => a.name === name && (a.from === doc || a.to === doc) && a.date <= day && !(a.released && a.released <= day)).reduce((s, a) => s + a.amount, 0);
const open = (doc, name, day) => { const n = item(doc, name, day); return Math.sign(n) * (Math.abs(n) - used(doc, name, day)); };
const docsOf = (name, day, branch) => [...new Set(lines.filter((l) => l.name === name && l.date <= day && !isAuto(l.doc) && (!branch || l.branch === branch)).map((l) => l.doc))];
for (const a of A) {
  assert(item(a.from, a.name, a.date) * item(a.to, a.name, a.date) < 0, 'an allocation joins a debit item and a credit item');
  // an allocation posts only for a different branch or a different rate: check that exactly those entries exist
  const crossBranch = branchOf(a.from) !== branchOf(a.to);
  assert.strictEqual(lines.some((l) => l.doc.startsWith('BT-') && l.name === a.name && l.date === a.date), crossBranch);
  const val = (doc) => share(Math.abs(item(doc, a.name, a.date, 'net')), a.amount, Math.abs(item(doc, a.name, a.date)));
  const diff = val(a.from) - val(a.to);
  assert.strictEqual(0 - sum((l) => l.doc.startsWith('XD-') && l.name === a.name && l.date === a.date), diff, `${a.name}: exchange difference`);
}
const parties = [...new Set(lines.filter((l) => isParty(l.name)).map((l) => l.name))];
for (const day of [...new Set([...lines.map((l) => l.date), ...A.map((a) => a.date)])].sort()) {
  assert.strictEqual(sum((l) => l.code.startsWith('1160') && l.date <= day), 0, 'branch settlement must be zero for the company');
  for (const b of BR) {
    assert.strictEqual(sum((l) => l.branch === b && l.date <= day), 0, `${b} books balance on ${day}`);
    assert.strictEqual(sum((l) => l.branch === b && l.name === 'Opening equity' && l.date <= day), 0);
  }
  for (const n of ['Cash Main', 'Bank A', 'Bank B', 'Seat blocks']) assert(sum((l) => l.name === n && l.date <= day) >= 0, `${n} below zero on ${day}`);
  for (const n of parties) {
    for (const doc of docsOf(n, day)) assert(used(doc, n, day) <= Math.abs(item(doc, n, day)), `${doc} over-allocated on ${day}`);
    const openTotal = (b) => docsOf(n, day, b).reduce((s, doc) => s + open(doc, n, day), 0);
    assert.strictEqual(openTotal(), sum((l) => l.name === n && l.date <= day, 'fx'), `${n}: open items != balance on ${day}`);
    if (n !== 'Dune') for (const b of BR) assert.strictEqual(openTotal(b), sum((l) => l.name === n && l.branch === b && l.date <= day), `${n} in ${b} on ${day}`);
  }
}
assert.strictEqual(sum((l) => l.name === 'Dune'), 0); assert.strictEqual(sum((l) => l.name === 'Dune', 'fx'), 0);
// each document posts in one branch, apart from the paired inter-branch documents
for (const doc of new Set(lines.map((l) => l.doc))) if (!/^(BT|FT)-/.test(doc)) assert.strictEqual(new Set(lines.filter((l) => l.doc === doc).map((l) => l.branch)).size, 1);

// ---------- result tables ----------
const out = {};
const show = (x) => `${Number(x.slice(8))} ${x.slice(5, 7) === '06' ? 'Jun' : 'Jul'}`;
out.chart = CHART.map((a) => `| ${a.code} | ${a.name}${a.added ? ' (added)' : ''} |`);
out.journal = E.map(([id, date, branch, doc, what, dr, cr]) => `| ${id} | ${show(date)} | ${branch} | ${doc} | ${what} | ${dr} | ${cr} |`);
out.allocations = parties.filter((n) => A.some((a) => a.name === n)).map((n) => `| ${n} | ${A.filter((a) => a.name === n).map((a) => `${show(a.date)}: ${a.from} to ${a.to} ${n === 'Dune' ? 'USD ' : ''}${fmt(a.amount)}`).join('; ')} |`);
const cell = (b) => (b > 0 ? `${fmt(b)} | |` : b < 0 ? `| ${fmt(b)} |` : '| |');
const LONG = { 'Ticket sale': 'Ticket sale international', PSF: 'PSF international', Commission: 'Commission international', 'Refund income': 'Ticket refund income international', 'Ticket cost': 'Ticket cost of sale international', Discount: 'Discount given', 'Officer commission': 'Sales officer commission', 'Opening equity': 'Opening balance equity' };
const names = Object.keys(G).sort((a, b) => (G[a] < G[b] ? -1 : 1));
let D = 0, C = 0;
const isZero = (n) => sum((l) => l.name === n) === 0, zeros = names.filter(isZero);
out.trial = names.filter((n) => !isZero(n)).map((n) => { const b = sum((l) => l.name === n); if (b > 0) D += b; else C -= b; return `| ${G[n]} | ${LONG[n] || n} | ${cell(b)}`; });
assert.strictEqual(D, C);
out.trial.push(`| | **Total** | **${fmt(D)}** | **${fmt(C)}** |`);
const bal = (n) => sum((l) => l.name === n);
// control account totals come from the tree
const tree = (code) => { const p = code.replace(/0+$/, ''); return sum((l) => l.code.startsWith(p)); };
out.tree = ['1121000000', '2111000000', '2130000000', '4000000000', '5000000000'].map((c) => `${c} ${CHART.find((a) => a.code === c).name} ${tree(c) < 0 ? 'credit' : 'debit'} ${fmt(tree(c))}`);
const inCity = (n) => sum((l) => l.branch === 'City' && l.name === n);
out.city = names.filter((n) => inCity(n)).map((n) => `| ${LONG[n] || n} | ${cell(inCity(n))}`);
out.parties = parties.filter((n) => bal(n)).map((n) => {
  const b = bal(n), its = docsOf(n, END).map((x) => [x, open(x, n, END)]).filter(([, o]) => o).map(([x, o]) => `${x} ${o * b < 0 ? '-' : ''}${fmt(o)}`).join(', ');
  return `| ${n} | ${b > 0 ? `They owe us ${fmt(b)}` : b < 0 ? `We owe them ${fmt(b)}` : 'Settled'} | ${its || 'None'} |`;
});
const OLD = { 'OPN-4': '2027-04-15', 'OPN-5': '2027-06-10' };
const ageing = (n, day) => {
  const b = [0, 0, 0, 0, 0, 0, 0]; let unadjusted = 0;
  for (const doc of docsOf(n, day)) {
    const o = open(doc, n, day);
    if (o < 0) { unadjusted += o; continue; }
    const age = Math.round((new Date(day) - new Date(OLD[doc] || lines.find((l) => l.doc === doc).date)) / 86400000);
    b[[7, 15, 30, 60, 90, 120, Infinity].findIndex((x) => age <= x)] += o;
  }
  const due = b.reduce((x, y) => x + y, 0), m = (x) => (x < 0 ? '-' : '') + fmt(x);
  assert.strictEqual(due + unadjusted, sum((l) => l.name === n && l.date <= day));
  return `| ${n} | ${show(day)} | ${b.map(m).join(' | ')} | ${m(due)} | ${m(unadjusted)} | ${m(due + unadjusted)} |`;
};
out.ageing = [ageing('Cedar', d(15)), ...['Cedar', 'Walnut', 'Olive', 'Maple (customer)'].map((n) => ageing(n, END))];
// margin from the booking lines, checked against the ledger
let marginTotal = 0;
out.margin = Object.entries(BOOKINGS).map(([doc, bs]) => {
  const s = bs[0].refund ? -1 : 1, t = bs.map(totals).reduce((a, x) => ({ c: a.c + x.c, s: a.s + x.s, x: a.x + x.x }), { c: 0, s: 0, x: 0 });
  const w = bs.reduce((a, b) => a + (b.charges.WHT_AIRLINE ? b.charges.WHT_AIRLINE.s : 0), 0), m = s * (t.c - t.s - t.x + w);
  assert.strictEqual(m, 0 - sum((l) => l.doc === doc && /^[45]/.test(l.code)), `${doc}: margin differs from the ledger`);
  marginTotal += m;
  const f = (x) => (x * s < 0 ? '-' : '') + fmt(x);
  return `| ${doc} | ${f(t.c)} | ${f(t.s)} | ${f(t.x)} | ${f(w)} | ${m < 0 ? '-' : ''}${fmt(m)} |`;
});
const income = -tree('4000000000'), expense = tree('5000000000'), profit = income - expense;
const line = (label, v) => `| ${label} | ${v < 0 ? `(${fmt(v)})` : fmt(v)} |`;
out.income = [
  line('Ticket sale (4110)', -tree('4110000000')), line('Ticket cost of sales (4210)', -tree('4210000000')), line('Operating income (4300)', -tree('4300000000')), line('Services income (4400)', -tree('4400000000')),
  `| **Total income (4000)** | **${fmt(income)}** |`,
  line('Office expense', -bal('Office expense')), line('Discount given', -bal('Discount')), line('Sales officer commission', -bal('Officer commission')), line('Bank charges', -bal('Bank charges')), line('Salary expenses', -bal('Aster salary')),
  `| **Net profit** | **${fmt(profit)}** |`];
const pos = (re) => parties.filter((n) => re.test(G[n]) && bal(n) > 0).reduce((a, n) => a + bal(n), 0), neg = (re) => -parties.filter((n) => re.test(G[n]) && bal(n) < 0).reduce((a, n) => a + bal(n), 0);
const assets = [['Cash and bank', bal('Cash Main') + bal('Bank A') + bal('Bank B')], ['Customers who owe us', pos(/^1121/)], ['Seat blocks not sold', bal('Seat blocks')], ['Withholding tax', bal('Withholding tax')]];
const liabs = [['Suppliers we owe', neg(/^2111/)], ['Customers we owe', neg(/^1121/)], ['Sales officer commission owed', neg(/^2130/)]];
const equity = [['Owner investment', -bal('Owner capital')], ['Retained earning', -tree('3200000000')], ['Profit to date', profit]];
assert.strictEqual(pos(/^2/), 0);
const t = (rows) => rows.reduce((a, r) => a + r[1], 0);
out.sheet = [['assets', assets], ['liabilities', liabs], ['capital', equity]].flatMap(([n, rows]) => [...rows.map((r) => line(...r)), `| **Total ${n}** | **${fmt(t(rows))}** |`]);
assert.strictEqual(t(assets), t(liabs) + t(equity));

// figures worked out by hand before this script existed
const hand = { profit: '17,295', assets: '694,727', liabs: '293,432', equity: '401,295', bankA: '325,500', bankB: '25,625', cash: '138,500', skyline: '287,526', birch: '906', margin: '32,120' };
assert.deepStrictEqual({ profit: fmt(profit), assets: fmt(t(assets)), liabs: fmt(t(liabs)), equity: fmt(t(equity)), bankA: fmt(bal('Bank A')), bankB: fmt(bal('Bank B')), cash: fmt(bal('Cash Main')), skyline: fmt(bal('Skyline')), birch: fmt(bal('Birch (officer)')), margin: fmt(marginTotal) }, hand);
assert.strictEqual(marginTotal, income - sum((l) => l.name === 'Exchange difference') * -1 - bal('Discount') - bal('Officer commission'));

const cust = tickets.map((b) => totals(b).c), supp = tickets.map((b) => totals(b).s), add = (x) => x.reduce((a, b) => a + b, 0);
out.worked = fares.map((f, i) => `| Ticket ${i + 1} | ${[f, taxes[i], psf[i], dis[i], cust[i], com[i], wht[i], supp[i], spo[i]].map(fmt).join(' | ')} |`);
out.worked.push(`| **Invoice** | ${[fares, taxes, psf, dis, cust, com, wht, supp, spo].map((x) => `**${fmt(add(x))}**`).join(' | ')} |`);
const cedar = (re) => sum((l) => l.name === 'Cedar' && re.test(l.doc));
const m = (n) => sum((l) => l.branch === 'Main' && l.name === n);
const move = (n, re) => sum((l) => l.name === n && re.test(l.doc));
const maple = [move('Maple (customer)', /^OPN/), move('Maple (customer)', /^SI/), move('Maple (supplier)', /^SI/), move('Maple (customer)', /^BR/)];
assert.strictEqual(maple.reduce((a, b) => a + b, 0), bal('Maple (customer)') + bal('Maple (supplier)')); // JV-3 and BT-1 cancel out
const receipts = -move('Cedar', /^(BR|CRV)/), netSale = move('Cedar', /^(SI|CN)/), cedarOpening = move('Cedar', /^OPN/);
assert.strictEqual(cedarOpening - receipts + netSale, bal('Cedar'));
{ // a trial balance copied with debits X above credits leaves X on top of (retained earnings + profit) in Opening equity
  const old = { assets: 500, expenses: 70, liabilities: 200, capital: 150, retained: 90, income: 120 }, X = old.assets + old.expenses - old.liabilities - old.capital - old.retained - old.income;
  const openingEquity = old.assets - old.liabilities - old.capital;
  assert.strictEqual(openingEquity - (old.retained + old.income - old.expenses), X);
}
{ // receipt summary: party total = cash and bank total + D/T
  const side = (id, i, n) => parse(EX.find((x) => x[0] === id)[i]).find((l) => l.name === n).amount;
  assert.strictEqual(side('P11', 2, 'Customer') + side('P27', 2, 'Customer'), side('P11', 1, 'Cash') + side('P27', 1, 'Withholding tax'));
}
out.hotel = [['Pax', 'Room charge x passengers', '0. The bed charge box is switched off'], ['Bed', 'Room charge x nights x passengers (one bed each)', 'Bed charge x nights x extra beds'], ['Room', 'Room charge x nights x rooms', 'Bed charge x nights x extra beds']]
  .map(([o, a, b]) => `| ${o} | ${a} | ${b} | ${hotelCharge(o, STAY).map((x) => fmt(x)).join(' and ')} |`);
out.phrases = [
  `room charge ${fmt(STAY.room)}, bed charge ${fmt(STAY.bed)}, ${STAY.nights} nights, ${STAY.rooms} rooms, ${STAY.pax} passengers, ${STAY.extraBeds} extra bed`,
  `"${fmt(STAY.room)} x ${STAY.pax} passengers = ${fmt(hotelCharge('Pax', STAY)[0])}"`,
  `${fmt(maple[0])} + ${fmt(maple[1])} - ${fmt(maple[2])} - ${fmt(maple[3])} = ${fmt(bal('Maple (customer)') + bal('Maple (supplier)'))}`,
  `${fmt(cedarOpening)} - ${fmt(receipts)} = -${fmt(cedarOpening - receipts)}, then + ${fmt(netSale)} = ${fmt(bal('Cedar'))}`,
  `Zero: ${zeros.map((n) => LONG[n] || n).join(', ')}.`,
  `Commission on ticket 1 is ${fmt((fares[0] * 500) / 10000)}, which rounds up to ${fmt(com[0])}`,
  `sum of the lines is ${fmt(add(com))}`, `the total fare gives ${fmt(percentOf(add(fares), 500))}`,
  `60,000 + ${fmt(cedar(/^SI/))} - ${fmt(cedar(/^CN/))} - ${fmt(cedar(/^(BR|CRV)/))} = ${fmt(cedar(/./))}`,
  ...[5, 8, 18, 20].map((n) => `${fmt(open('SI-1', 'Cedar', d(n)))} on ${n} Jul`),
  `${fmt(bal('Bank A'))} + 29,000 = ${fmt(bal('Bank A') + R('29,000'))}`,
  `Total ${fmt(marginTotal)}`, `${fmt(marginTotal)} = ${fmt(income)} + 825 - ${fmt(bal('Discount'))} - ${fmt(bal('Officer commission'))}`,
  `Assets ${fmt(t(assets))} = liabilities ${fmt(t(liabs))} + capital ${fmt(t(equity))}`,
  `Main owes City ${fmt(m('Settlement City'))}`, `41,667 + 41,667 + 41,666`, `customer ${fmt(totals(refund3).c)}`, `supplier ${fmt(totals(refund3).s)}`,
  `| ${fmt(R('32,000'))} |`, `| ${fmt(open('SI-2', 'Walnut', d(14)))} |`, `| ${fmt(open('SI-2', 'Walnut', d(15)))} |`, ...out.tree,
];
assert.deepStrictEqual(seats.map(fmt), ['41,667', '41,667', '41,666']);
out.examples = EX.map(([id, dr, cr]) => `${id} | ${dr} | ${cr}`);
// default mapping rows for the document
const row = (f, label = f) => {
  const s = (side) => (FIELDS[f][side] ? legs(f, side, !!FIELDS[f].refundOnly).map((x) => (x[0] === '$' ? `\`${x}\`` : x)).join(' / ') : '-');
  return `| ${label} | ${FIELDS[f].x ? '-' : s('c')} | ${FIELDS[f].x ? '-' : s('s')} |`;
};
out.mapping = [row('FARE', 'FARE'), row('SP', 'SP, RG, PK, YR, YI, YD, YQ, PB, XZ, city taxes'), row('DOF'), row('PSF'), row('DIS'), row('COM'), row('WHT_AIRLINE'), row('PSF/P'), row('KB'), row('CC', 'CC (refund only)'), row('H.CHR', 'H.CHR, H.E.CHR'), row('T.CRG'), row('V.CHR'), row('I.CHR'), row('O.CHR')];

out.short = ['Ticket sale', 'Ticket cost', 'PSF', 'Commission', 'Refund income', 'DOF'].map((n) => `| ${n} | ${NAME[n]} | ${String(Number(NAME[n]) + 1)} |`);
out.phrases.push(...['KB received', 'KB paid', 'Discount', 'Officer commission', 'Opening equity'].map((n) => `${n} ${NAME[n]}`));

for (const [k, v] of Object.entries(out)) console.log(`\n== ${k}\n${v.join('\n')}`);

if (process.argv[2]) {
  const doc = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/).map((l) => l.trim());
  const missing = [];
  for (const [id, dr, cr] of EX) if (!doc.some((l) => l.startsWith(`| ${id} |`) && l.endsWith(`| ${dr} | ${cr} |`))) missing.push(id);
  for (const k of ['journal', 'allocations', 'trial', 'city', 'parties', 'ageing', 'margin', 'income', 'sheet', 'worked', 'mapping', 'short', 'hotel']) for (const l of out[k]) if (!doc.includes(l)) missing.push(`${k}: ${l}`);
  for (const a of CHART) if (!doc.some((l) => l.includes(`${a.code} ${a.name}`))) missing.push(`chart: ${a.code} ${a.name}`);
  for (const x of out.phrases) if (!doc.some((l) => l.includes(x))) missing.push(`phrase: ${x}`);
  const known = new Set([...EX, ...E].map((x) => x[0]));
  for (const l of doc) { const q = /^\| ([PG]\d+) \|/.exec(l); if (q && !known.has(q[1])) missing.push(`row not in script: ${q[1]}`); }
  // every account code in the document exists, and every figure with a thousands comma was produced here
  const allCodes = new Set([...codes, ...Object.values(G)]), text = doc.join('\n');
  for (const c of new Set(text.match(/\b\d{10}\b/g))) if (!allCodes.has(c)) missing.push(`unknown account ${c}`);
  const figures = JSON.stringify(out) + [TICKET, BACK('4,000', '3,000'), ...Object.values(BOOKINGS).flat().map((b) => b.charges)].flatMap((c) => Object.values(c).flatMap((v) => Object.values(v).map(fmt))).join(' ');
  const made = new Set(figures.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g));
  for (const n of new Set(text.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g))) if (!made.has(n)) missing.push(`figure not from the script: ${n}`);
  assert.deepStrictEqual(missing, [], 'document differs from script');
  console.log(`\nDocument matches: ${CHART.length} chart accounts, ${out.mapping.length} mapping rows, ${EX.length} posting examples, ${E.length} golden entries, all result tables.`);
}
console.log(`\nPASS: ${EX.length + E.length} entries balance; trial balance ${fmt(D)} = ${fmt(C)}; net profit ${fmt(profit)}; assets ${fmt(t(assets))} = liabilities ${fmt(t(liabs))} + capital ${fmt(t(equity))}`);
