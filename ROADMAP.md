# Roadmap

Status: **draft, awaiting approval**. The phases and their order are proposals based on `docs/wizpk-analysis.md`.

## Done

- [x] Study WizPK and document its modules, workflow and data
- [x] Choose the stack: MERN with JavaScript
- [x] Confirm the goal: fully replace WizPK

## Phase 1: Foundation

- [ ] Agree the scope of the first version
- [ ] Set up the server, client and database
- [ ] Login, users, groups and permissions
- [ ] Audit trail that cannot be switched off

## Phase 2: Master data

- [ ] Customers and suppliers
- [ ] Sales officers and staff
- [ ] Vendors: airline, hotel, transport, visa, insurance, general
- [ ] Shared lists: countries, cities, currencies and exchange rates
- [ ] Chart of accounts

## Phase 3: Sales

- [ ] Invoices with passengers
- [ ] Ticket, hotel, transport, visa, insurance and other service bookings
- [ ] Duplicate ticket and PNR checks, and customer credit limits
- [ ] Printable invoices

## Phase 4: Accounting

- [ ] Agree the ledger rules with the agency's accountant (WizPK's own rules could not be observed)
- [ ] Posting and locking of invoices
- [ ] Customer receipts and supplier payments, allocated to invoices
- [ ] Journal vouchers
- [ ] Refunds

## Phase 5: Reports

- [ ] Choose the reports the agency really uses
- [ ] Customer and supplier statements, sales reports, trial balance, income statement
- [ ] PDF and Excel export

## Phase 6: Launch

- [ ] Import customers, suppliers and opening balances from WizPK
- [ ] Run alongside WizPK and compare the figures
- [ ] Backups, deployment and staff training

## Open questions

- Does the first version need more than one branch or currency?
- Which reports are used every week?
- Where will the app be hosted?
