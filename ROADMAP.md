# Roadmap

Status: **approved on 2026-12-24. Phases 1 to 10 are built and wait for the owner's review. The accountant agent returned PASS on phases 2 to 10**.

| File | What it holds |
|---|---|
| `SCREENS.md` | Every page and report to build, its phase and its images |
| `specs/` | The fields, columns, filters and buttons of each page and report, one file per phase |
| `ACCOUNTING.md` | How each amount is recorded |
| `AGENTS.md` | Interface rules |

## How the plan works

- **Scope:** everything the WizPK images show, 102 pages and 105 reports, except the 3 payment gateway pages. The images give the structure; the data in them is ignored.
- Each phase delivers one module, then that module's reports, print-outs and tests. A phase is usable before the next one starts.
- The order follows the money. Every amount posts to the ledger, so the ledger comes first. Receipts come before sales, because opening balances can already be collected and paid.
- A module never keeps its own balance. It posts to the ledger, and every screen and report reads from there.
- A page that depends on a later module is built in its own phase and gains the missing part when that module arrives. Example: users are created in phase 1, but customers are assigned to them in phase 4.

```mermaid
flowchart LR
  P1[1 Foundation] --> P2[2 Ledger] --> P3[3 Lists, vendors, charges] --> P4[4 Customers, suppliers, opening balances] --> P5[5 Receipts]
  P5 --> P6[6 Ticket sales] --> P7[7 Other services] --> P8[8 Refunds and voids]
  P8 --> P9[9 Dashboard and statements] --> P10[10 Notifications] --> P11[11 Move from WizPK]
```

### What each event must update

| Event | Ledger | Party balance | Open documents | Also affects |
|---|---|---|---|---|
| Opening balance or opening invoice | Yes | Customer, supplier, sales officer, staff | Adds opening documents | Ageing, credit limit, cash and bank book |
| Receipt (any type) | Yes | The party on it, if any | Only when allocated | Cash and bank book, expense reports, cheque status |
| Allocation | Only between branches, or when exchange rates differ | Total unchanged, except an exchange difference | Reduces what is due | Ageing, unallocated money |
| Sale posted | Yes | Customer and each supplier | Adds one receivable and one payable per supplier | Credit limit, seats left, commission, tax and sales reports |
| Sale corrected | Reversal and new entry | Customer and supplier | Allocations rechecked | Amount history, every report for that date |
| Refund | Yes | Customer and supplier | Adds credits, limits further refunds | Net sales, commission, tax and airline reports |
| Void | Reversal, plus any charge | Customer and supplier | Closes the sale, frees its allocations | Void report, ticket number check, seats left |
| Unpost | Reversal | Customer and supplier | Allocations removed first | Document returns to draft with its history kept |
| Journal voucher | Yes | The party on it, if any | Can be allocated | Expense, margin or tax reports, by account |
| Branch settlement | Yes, in both branches | No | No | Each branch's trial balance |
| Period closed | No | No | No | Blocks posting and changes dated in it |

### Finished means

Every phase must pass all of these:

- [ ] Everything in the phase's `specs/` file is in the app, and was checked against the images listed in `SCREENS.md`.
- [ ] The `accountant` agent gave the entries before the build and returned PASS after it.
- [ ] Debits equal credits, and each report agrees with the ledger to the paisa.
- [ ] Every amount change shows in the document's history: old, new, who, when, why.
- [ ] Access rights are enforced on the server, not only hidden on screen.
- [ ] Invalid input gives a clear message, and no server or database text reaches the screen.
- [ ] Automated tests pass, and the screens were used in a browser at desktop and mobile width.

## Done

- [x] Study WizPK and document its modules, workflow and data
- [x] Choose the stack: MERN with JavaScript
- [x] Confirm the goal: fully replace WizPK
- [x] Set up the accountant agent and write the accounting rulebook
- [x] Give every page and report in the images a phase
- [x] Read the screenshots and write the field list of every page and report

## Phase 1: Foundation

**Pages:** login, profile, change password, users, groups and rights, branch images. **Report:** audit trail.

- [x] Tools: React with Vite, React Query, Tailwind and the JavaScript version of shadcn/ui; Express with Mongoose; Node's built-in test runner
- [x] Server, client and database. MongoDB must run as a replica set, because a document and its ledger entry are saved in one transaction
- [x] Ignore `node_modules` and `.env` in Git before the first install
- [x] Companies and branches; every document belongs to a branch
- [x] Rights per page: create, view, update, delete, lock, unlock. Users can also be limited to certain branches
- [x] Limit users to certain customers, suppliers, voucher types and invoice types
- [x] Interface kit: colours, layout, tables, dialogs, stepper form, top-centre toasts, thin scrollbars, animations
- [x] Shared report page: filters, table, print, PDF and Excel. All 105 reports use it. Totals come with the first report that has amounts (phase 2)
- [x] One error format, so users only ever see plain messages
- [x] Audit trail that cannot be switched off

## Phase 2: Ledger

Needs phase 1.

**Pages:** chart of accounts, account setup, currencies and rates, cost centres, budgets, calendar periods, period closing, voucher types, numbering, journal vouchers, branch settlement, batch voucher actions. **Reports:** 8, including trial balance and general ledger.

- [x] Money helper: whole paisa, exact rates and one rounding rule
- [x] Control accounts with subsidiary accounts under them, and the standard accounts already created
- [x] Posting service: the only code allowed to write to the ledger. It refuses an unbalanced entry
- [x] Corrections, unposting and deleting all work by reversal, so history is never lost
- [x] Journal vouchers can never touch cash, bank or cheque accounts; those need a receipt
- [x] Date locks for vouchers. Invoices and refunds use the same locks in phases 6 and 8
- [x] Nightly self-check of the golden rules, with a warning to the owner if any fails
- [x] The golden scenario in `ACCOUNTING.md` as an automated test, extended in each later phase

## Phase 3: Lists, vendors and charges

Needs phase 2, because each charge names the accounts it posts to.

**Pages:** 20 shared lists, 6 vendor types, charge field settings.

- [x] Charge fields with an optional formula, plus debit and credit accounts for the customer side and the supplier side
- [x] Templates that decide which charges appear for each service
- [x] Charge settings per vendor, separate for international and domestic, and for invoices and refunds
- [x] City taxes and dynamic fields
- [x] Starting data for a new installation: countries, ticket types, rooms and other usual names, and the standard charges with their accounts. Cities and airlines are typed in

## Phase 4: Customers, suppliers and opening balances

Needs phases 2 and 3.

**Pages:** customers, suppliers, sales officers, staff, batch policy, 4 Excel imports. **Reports:** 7, including balances and party ledgers.

- [x] Each customer and supplier automatically gets its own ledger account. A travel agent is a customer type, as in the images
- [x] Opening balances on either side, as one amount or invoice by invoice, entered by hand or from Excel
- [x] Opening balances for sales officers, staff, cash, bank and every other account, with a check that the total balances
- [x] Credit limit, credit terms, and charge settings per customer, supplier and sales officer. These rows come before the vendor's in the booking calculation. The accounts of staff, officers and borrowers are refused as charge accounts
- [x] Party page: balance, documents and full amount history
- [x] The 7 reports. Receivables and payables lists bookings, so it fills since phase 6

## Phase 5: Receipts

Needs phase 4. Every movement of money in the app is a receipt.

**Pages:** customer receipts and payments, supplier receipts and payments, receipt types, cheque books, batch actions, account reconciliation. **Reports:** 27, covering cash and bank, statements, positions and ageing.

- [x] Payment modes from the images: cash, bank, cheque, card, POS and several at once
- [x] Receipt types for expenses, salaries, transfers, loans and owner money, so these are receipts too
- [x] Allocation to open documents, or left on account and allocated later
- [x] Cheque progress: processing, in transit, cleared, bounced
- [x] Payments in another currency, with the exchange difference recorded. Lines paid at an average rate have their own rule in the ledger's check
- [x] Optional cost centre on ledger lines. Older lines have none, so its reports need a "No cost centre" row
- [x] Bank and account reconciliation
- [x] Printable receipt for every type
- [x] Bank details at the foot of the customer statement. The rest of the preferences page comes in phase 6

## Phase 6: Ticket sales

Needs phases 3, 4 and 5.

**Pages:** sale invoice, tickets, documents, defaults and rules, PNR blocks, seat allocation, search, Excel and MIR upload, batch actions. **Reports:** 33, covering sales, tax, airline and sales officers.

- [x] Finish the reports of phase 5 that need bookings: the columns of each service and the booking filters in the customer and supplier statements and in invoice payments, and links from reports to invoices
- [x] Sale invoice as a stepper: general, passengers, services, documents, review
- [x] Tickets with customer and supplier charges, routes, conjunction tickets and city taxes. Each booking stores the charge row it used, the formula, the value, and whether staff typed the amount. The accounts are checked again when it posts
- [x] A foreign charge worth less than half a paisa is refused with a clear message
- [x] Draft, post, lock, correct. Only posting touches the ledger. The rule "no posting before a moved cancellation" is judged for each booking, not the whole invoice
- [x] Rules that can be switched on: credit limit (available = limit - balance), duplicate PNR and ticket, passport required, date locks
- [x] Group seats: bought as a block, sold per seat, never oversold
- [x] Sales officer commission
- [x] Money taken at the time of sale creates a linked receipt
- [x] The 7 invoice print-outs
- [x] The 33 reports. The refund figures and CC are filled since phase 8. OKTB stays empty until we know what it means
- [ ] A real MIR file, to confirm how its fields are read. The upload was only tested with an invented one

## Phase 7: Other services

Needs phase 6. Uses the same invoice, posting and allocation.

**Pages:** hotels, transport, visas, insurance, other services. **Reports:** 6, including hotel and service vouchers.

- [x] Each service with its own fields, template and charges. Hotel and visa charges are worked out from rates, nights, rooms and passengers, and staff see each sum
- [x] Umrah invoices that combine several services
- [x] The 6 reports. In Master productivity, the refund columns are filled since phase 8. Cost centre and working shift stay empty because an invoice has neither
- [x] Printable hotel, transport and Umrah vouchers. Each has a QR code that opens the voucher on a public page, so its link must be impossible to guess and show nothing about prices

## Phase 8: Refunds and voids

Needs phases 5, 6 and 7.

**Pages:** refund invoice, opening refund invoice, batch actions. **Reports:** 18, covering refunds, voids, net sales, airlines, BSP and withholding tax.

- [x] Refund all or part of an invoice, with separate customer and supplier amounts and a retained charge. It uses the accounts stored on the sale, even when the settings have changed since
- [x] Refund of a sale made before go-live
- [x] A line can never be refunded for more than was sold, across all its refunds
- [x] Void, with or without a charge, and taken back when it was a mistake
- [x] Refund paid out or kept as credit, through phase 5 receipts
- [x] The 2 refund print-outs
- [x] The 18 reports
- [ ] A real BSP file, to confirm its headings. The comparison was only tested with an invented one
- [x] Refunds in the sales reports of phases 6 and 7: the refund columns and CC. The refund reads the charges that were kept with the sale

## Phase 9: Dashboard and financial statements

Needs phases 1 to 8, so the figures are complete.

**Page:** dashboard. **Reports:** 5: income statement, monthly profit and loss, two balance sheets, financial position. Ours: cash in and out.

- [x] The dashboard: counts, charts, totals and top fives
- [x] The 5 reports, and our own report behind the cash chart
- [x] Month and year closing, checked from start to finish: checklist, kept figures, reopening, and splitting a year into months
- [x] Every dashboard figure opens the report it comes from

## Phase 10: Notifications

Needs phases 5 and 6. The payment gateway was removed on 2026-12-28.

**Pages:** email invoices. Ours: notifications, WhatsApp messages, ready-made messages.

- [x] Notifications that stay highlighted until the work is done, and come back when it is undone
- [x] WhatsApp reminders: ready-made, editable, opened in WhatsApp and confirmed by staff
- [x] Email invoices to customers, with a record of what was sent

## Phase 11: Move from WizPK

- [x] Compare the structure with the live WizPK system: menu, lists, forms, settings and the filters of all 105 reports (2026-12-30)
- [ ] Compare the results of the reports. WizPK runs them with POST requests, which we do not send, so staff have to run them
- [ ] Decide on the differences found on 2026-12-30:
  - Paste a Galileo or Abacus ticket, and attach a waiting MIR ticket to an invoice: WizPK has both, ours has neither
  - Our MIR reader takes the date, airline, ticket number and passenger type from other places than WizPK does, so it may refuse real files. Settle it with a real file
  - Five document types are missing: VTO, E-TAT, SOTO TICKET, LCC, Umrah
  - A new ticket does not start with the invoice date as its issue date. The agency has this switched on
  - A refund against a debit memo, or against nothing
  - A credit limit for each booking category. The agency has this switched off
  - User roles Supervisor and Level 1 to 3. What they do was not seen
  - About 65 more rule checkboxes, all switched off at the agency
- [ ] Send one real email and one real WhatsApp message with the agency's own accounts
- [ ] Agree the go-live date and hosting. Behind a proxy, tell the server to trust it, or the sign-in limit counts everyone as one address
- [ ] Settle WizPK's own trial balance first: its debits and credits do not match, so its balances would fail our opening balance check
- [ ] Import customers, suppliers and opening balances, then pass the opening balance check
- [ ] Run both systems side by side and explain every difference
- [ ] Backups with a tested restore, deployment, staff training

## Phase 12: Ticketing

Asked for by the project owner on 2026-12-30, and put first on 2026-12-31. WizPK has the paste and the MIR list on its ticket form. The Tickets page is our own addition. The lines marked "Proposed" wait for the owner.

**Rules**

- Customer, booking, ticket: a ticket is always a booking on an invoice, never a record of its own.
- Typing a ticket by hand stays as it is. Everything here is an extra way to fill the same form.
- Reading a ticket saves nothing. Staff see what was read, correct it and save.
- Nothing is guessed: what cannot be read stays empty and is marked. The fare and taxes must add up to the total. A ticket that exists is refused.

**Step 1: Small gaps on the ticket form**

- [ ] The five missing document types: VTO, E-TAT, SOTO TICKET, LCC, Umrah
- [ ] A new ticket starts with the invoice date as its issue date

**Step 2: Paste a ticket on the ticket form**

- [ ] One reader on the server for Galileo (also Smart Point) and Abacus text. It finds the kind by itself, reads several tickets, and gives one result that the MIR reader gives too
- [ ] Passengers, ticket number, conjunction tickets, PNR, airline by its digit code, issue date, routes, fare and each tax. Refuse refunds, exchanges and voids: they are entered by hand
- [ ] A dialog on the invoice: paste, read, check, fill. One ticket for each passenger, and a passenger who is on the invoice is not added twice
- [ ] Proposed: for a tax code that is not known, staff choose the charge or city tax there, and users with the right can keep that choice. WizPK puts it in "ZZ" without asking

**Step 3: MIR tickets wait in a list**

- [ ] Correct the places of the fields with a real file
- [ ] Proposed: an uploaded file waits in a list, as in WizPK, instead of becoming a draft for the default customer. Staff attach it to a ticket form, or remove it with a reason

**Step 4: Issue tickets for a booking that waits**

- [ ] Ask the accountant agent for the rules first: dates, a changed fare, commission, credit limit and group seats
- [ ] Issue some passengers of a quotation, while the others keep waiting. Today a quotation converts once, and only as a whole
- [ ] Proposed: tickets issued later join the same invoice while it is a draft, or else make a new one
- [ ] A booking whose draft is deleted waits again
- [ ] A changed fare: agreed and new amounts side by side, staff choose, and the change is kept with who, when and why

**Step 5: Tickets page**

- [ ] One list, read from the bookings: customer, invoice, passenger, PNR, ticket number, airline, travel date, status (waiting for ticket, draft, posted, refunded, void), with filters and upcoming departures
- [ ] Paste there: find the waiting booking by PNR and passenger, or let staff choose one. None: warn, and create the booking in a dialog that is filled from the paste. The pasted text stays until the ticket is saved
- [ ] Rights, card, route, and the menu link under Transactions

**Step 6: Check**

- [ ] The golden scenario with a pasted, a MIR and a later issued ticket. The nightly self-check finds nothing wrong, and the accountant agent returns PASS
- [ ] Browser check on desktop and phone, and that the invoice form works as before
- [ ] A try with real confirmations

**Needed from the agency:** 3 to 5 real Galileo confirmations, 2 or 3 MIR files, and Abacus texts if it is used, with names and passport numbers replaced by others of the same length.

## Open questions

None of these blocks phase 1. Questions for the agency's accountant are at the end of `ACCOUNTING.md`.

| Question | Needed for |
|---|---|
| Does the accountant accept the recommendations in `ACCOUNTING.md`? | Phase 2 |
| Are our own designs right for the pages the images are missing: control accounts, charge fields and templates? | Phases 2 and 3 |
| May one expense receipt have several expense lines, paid as one amount from one account? We recommend yes | Phase 5 |
| Sample MIR, BSP and Excel upload files, with private details removed | Phases 4, 6 and 8 |
| Where will the app and database be hosted, and what is the go-live date? Until then, development uses a local database | Phase 11 |
