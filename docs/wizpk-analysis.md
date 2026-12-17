# WizPK (CatalystWiz) analysis

Captured 2026-12-16 from the agency's own account, read-only. This file holds structure only: no customer names, balances or other record values.

Each claim is marked where it matters:

- **Observed**: seen on a page, in an API response shape, or in the public JavaScript.
- **Inferred**: a conclusion drawn from names and structure. Confirm it before building on it.

## 1. What it is

A back-office accounting and invoicing system for travel agencies. It is not a booking engine: staff record tickets, hotels, visas and so on after they are sold, and the system handles receivables, payables, vouchers and reports.

- Frontend: Angular 15.0.4 single-page app with hash routes (observed).
- API: JSON over HTTPS on port 8080, around `/api/<Entity>/<Action>` (observed).
- Server language and database: not visible. 
- Organisation levels: group of companies, company, branch (observed). Each has its own currency.

## 2. Modules

194 menu pages were visited.

| Module | Contents |
|---|---|
| Master forms | Countries, cities, currencies and exchange rates, flight classes, rooms, vehicles, visa types, visit types, GDS, city taxes, PNR blocks, seat allocation, dynamic fields, cost centres |
| Agency | Customers, suppliers, SPOs (sales officers), staff, users, groups, chart of accounts, account setup, cheque books, budgets, period closing, branch settlement |
| Vendors | Airline, hotel, transport, visa, insurance, general |
| Transactions | Tour invoice, refund invoice, opening refunds, Excel upload, MIR (GDS file) upload, general search, notifications |
| Vouchers | Customer receipt and payment, supplier receipt and payment, journal |
| Batch | Post, unpost and delete for invoices, refunds and vouchers |
| Preferences | Defaults, about 75 rule checkboxes, numbering scheme, charge fields |
| Reports | 105 pages: finance, customer, sale, supplier, SPO, vouchers, audit, Umrah, airline |
| Utility | Import customers, suppliers and their opening invoices |
| Payment gateway | Gateways, gateway types, payment invoices with a PSID |

## 3. Core workflow

1. Create an invoice header: type, payment mode, date, customer, visit type, print name, SPO, staff, optional receipt amount.
2. Add passengers: name, type, passport, CNIC, NTN, country, mobile, email.
3. Save. Only then do the Ticket, Hotel, Transport, Visa, Insurance, Other Service and Documents tabs unlock (observed: disabled on an unsaved invoice).
4. Add bookings. Each carries a customer total and a supplier total.
5. Post the invoice, which locks it (inferred from the lock flag and the batch post and unpost pages).
6. Record customer receipts and supplier payments, allocating each to open invoices.
7. Refunds are separate documents linked to the sale invoice, with a choice of which services to refund.

## 4. Data model

Field names below are observed. Relationships are inferred.

### Invoice

- **Header**: code, number, type, payment mode, date, adjustment date, customer, visit type, print name, SPO, staff, client XO, remarks, cash account, receipt number and amount, IATA number, locked flag.
- **Passenger**: name, type, passport number, CNIC, issue date, NTN, country, place of issue, mobile, email.

### Bookings

All types share: supplier, vendor, booking category, template, adjustment date, remarks, charge lines, dynamic fields, customer total, supplier total, void flag, duplicate flag.

| Type | Own fields |
|---|---|
| Ticket | Ticket number, PNR, GDS, flight class category, document type, issue date, issue status, tour code, XO number, sector, routes, conjunction routes, city taxes, PNR block |
| Hotel | Check-in, check-out, nights, room, room view, package, quantity, extra beds, voucher number, costing option, receivable and payable room and bed charges, flight details |
| Transport | Vehicle, sector, booking number, passengers |
| Visa | Visa type, apply date, expiry date, package, adult, child and infant rates for receivable and payable |
| Insurance | Policy number, beneficiary and relation, coverage, country, departure date |
| Other service | Service date, stock item number, passenger, notes |

### Money

- **Charge field**: code, title, type, percent flag, rounding flag, read-only flag, position. These are the configurable lines that make up a price.
- **Formula**: an expression over charge fields.
- **Charge mapping**: each charge and city tax names a debit and credit side for both customer and supplier. This is what turns a booking into ledger entries (inferred).
- **Exchange**: each booking stores totals and rates in customer, supplier, branch, company and group currency.

### Accounting

- **Control account**: code, title, parent, super type. Forms a tree.
- **Subsidiary account**: code, title, control account, currency, opening balance and date, budget.
- **Receipt or payment voucher**: date, number, payment mode, account, party, amount, cheque number and status, reference, plus allocations to invoices showing original, due and applied amounts.
- **Journal voucher**: date, type, number, currency, cheque details, and lines with account, invoice number, description, debit and credit.

### Access

Rights are looked up per page: create, read, update, delete, lock, unlock. Users belong to groups.

## 5. Rules worth keeping

Taken from the preference checkboxes:

- Block a sale when the customer's credit limit is exceeded.
- Detect duplicate PNRs and ticket numbers.
- Make passport, PNR, SPO or IATA number mandatory.
- Lock dates, and keep posted documents closed to edits.
- Restrict refund amounts, and restrict payment vouchers that exceed the cash account balance.
- Number invoices and vouchers by configurable prefix and scheme.

## 6. Weak spots

Observed:

- Bookings cannot be entered until the invoice header is saved.
- 105 report pages, with many near-duplicates: "Daily Ticket Sale Report" has Excel, Excel II and Excel III versions, and several airlines have their own report pages.
- About 75 preference checkboxes, some contradictory in wording ("Disable Audit Trail" sits among them).
- Spelling mistakes in labels: "Chat Of Account", "Reconsiliation", "Subsidary", "Reciept".
- Most master lists, including customers and suppliers, are requested without paging parameters. Only invoices and vouchers were seen using paged requests.
- The payment gateway list has a "Client Secret" column, so the page is designed to show secrets. No gateway is configured, so no secret was seen.
- The audit trail can be switched off by a preference.

Not a weak spot: API speed. Median response was about 130 ms, with a slowest of about 660 ms across 217 calls from one machine in one session.

## 7. Gaps

- Report layouts are in `wizpk-screenshots/`, but how the server calculates them is unknown.
- Posting logic, formulas and ledger entries happen on the server and were not observed.
- The MIR and Excel import formats were not examined.
- The Control Account page is not permitted for this login.
- See `wizpk-screenshots/README.md` for the screens that were not captured.
