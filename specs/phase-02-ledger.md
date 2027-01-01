# Phase 2: Ledger

## Pages

### Control accounts (ours)
WizPK refused this login, so the form is our design: Code* (10 digits), Title*, Parent account [list], Account type* [list]. The tree follows section 3 of `ACCOUNTING.md`. **Check live.**

### Subsidiary accounts
- **List:** title, account code, parent account, currency, opening balance, super type, actions (edit, delete).
- **Form:** Parent account* [list], Account type* [list] (Assets, Liability, Capital, Income, Expense), Account code*, Title*, Currency [list], Exchange rate, Opening balance, Opening balance date, Active, "Set date range for posting" with Start date and End date.
- Branches* : two tables, available and assigned (company name, branch name). At least one is required.
- Budget: a table of period title and budget amount.
- Parent account, account type and currency are fixed after saving.
- **Ours:** the opening balance is entered per branch, has a debit or credit choice, and changing it needs a reason. It is dated the day before go-live, so there is no date field. Customer and supplier accounts and profit brought forward take none here.
- **Ours:** the account type comes from the parent account, so it is shown and not chosen.

### Account setup
- **List:** customer, supplier, void charge, opening balance equity, exchange difference, cash account, bank account, actions (edit, delete).
- **Form, all [list]:** Customer, Supplier, Void charge, Opening balance equity, Exchange difference, Cash account, Bank account, Current assets, Fixed assets, Short-term liabilities, Long-term liabilities, Capital, Income, Expense.

### Calendar periods
- **List:** calendar period, description, start date, end date, status (one is current), actions (edit, delete).
- **Form:** Calendar period*, Description, Start date*, End date*.
- **Ours:** periods cannot overlap.

### Period closing
- **List:** title, subsidiary account, start, end, actions.
- **Form:** Subsidiary account* [list], Period title*, Start date*, End date*.
- **Ours:** it closes one account for those dates. Changing or deleting it needs a reason.

### Budget periods
- **List:** budget period, start date, end date, fiscal year, actions.
- **Form:** Budget period*, Start date*, End date*, Fiscal year (tick).

### Currencies
- **List:** currency name, code, symbol, precision, effective date, active, actions (edit, view, delete).
- **Form:** Name*, Code*, Symbol*, Precision*, Decimal separator, Thousand separator, Effective date*, Activate currency, Description.

### Currency exchange rates
- **List:** from currency, to currency, factor, created date, actions (edit, delete).
- **Form:** From currency* [list], To currency* [list], Factor*.
- **Ours:** the factor is the company currency for 1 unit of the foreign currency, and the form says so. A rate also has a date it starts from, so old documents keep their rate.

### Cost centres
- **List:** code, name, description, actions. **Form:** Code*, Title*, Description.

### Voucher types
- **List:** name, prefix, type, actions (edit, delete).
- **Form:** Title*, Prefix*, Voucher type* [list] (Credit note, Debit note, Journal, Payment, Receipt), Ticket (tick).
- The images have four: Journal (JV), Branch settlement (BT), Expense (EXP), Credit note (CN).
- **Ours:** also Debit note (DN). Expense becomes a receipt type in phase 5.

### Numbering scheme
Invoice scheme [list] (Serial, Date wise, Month wise), Invoice prefix, Refund invoice prefix, Opening refund invoice prefix*, Voucher scheme [list] (same options), Debit memo prefix, Credit memo prefix, Fund transfer prefix, Decimal precision.
- **Ours:** visit types also have invoice prefixes (phase 3). The visit type's prefix is used, and the one here applies only when it has none. **Check live.**
- **Ours:** two document types cannot share a prefix. WizPK uses CN for both refunds and credit notes.

### Financial report setup
A table of the five top headings (Assets, Liabilities, Capital, Income, Expense), each with an Active tick.

### Journal vouchers
- **List:** date, voucher number, account, reference no., amount, actions (view, edit, delete, lock or unlock, print menu).
- **Form, voucher:** Date*, Voucher no.* (type [list] and number), Adjustment date, Reference, Ticket no., Cheque number, Cheque status [list] (Cleared, Processing, In transit), Remarks.
- **Exchange rates:** branch; expands to branch, company and GOC.
- **Detail:** Account* [list], Invoice number, Description, Debit, Credit, Add. Table: account, invoice number, description, debit, credit, edit, delete, with totals.
- A row needs an amount in either debit or credit.
- **Ours:** it cannot be saved as posted unless the totals match. It refuses cash and bank accounts and names the receipt type to use. So expense vouchers, loans and transfers move to receipts (phase 5), and the cheque fields are used there.
- **Print-outs:** *Voucher report*: number, date, ref or cheque no., voucher type; account code, account title, description, debit, credit, currency; amount in words; remarks; signatures (prepared, checked, approved, received by). *Voucher default*: number, date, ref or cheque no., cheque status; reference, account code, account title, description, debit, credit; amount in words; voucher total; the same signatures.

### Branch settlement
**List:** branch, type, account [list], with one Save for the page. It sets the settlement account for each branch. The images have no rows. **Check live.**

- **Ours:** a branch settlement voucher (BT) names the branch on each row, on the screen and in print. The system adds the settlement lines itself.
- **Ours:** a closing voucher is a journal voucher with a tick. It has its own right, names its approver in Remarks, and must bring Opening balance equity to zero.
- **Ours:** a user with no voucher type ticked may use all of them.
- **Ours:** amounts in words use thousand and million. The Word file is a web page saved as .doc. **Check live.**

### Batch voucher posting, unposting and delete
Three pages with the same layout. Filters: Start date, End date, Voucher no., Filter, Reset. Table: tick, voucher number (opens the voucher), date, total. One button: Post, Unpost or Delete.
- **Ours:** afterwards, list which vouchers succeeded and why others failed.

### Date locking (part of preferences)
Date lock start, Date lock end, apply lock on vouchers. The page is completed in phase 6.
- **Ours:** the voucher lock also covers opening balances. Changing a lock that is on needs a reason.

## Reports

The images show these choices but not what they do. Ours, all **Check live**:

| Choice | What ours does |
|---|---|
| Balance type | Chooses which blocks of columns show |
| Show closing debit/credit | See section 10 of `ACCOUNTING.md` |
| Currency type | Converts at the rate stored on each entry |
| Show summary | One row for each transaction type |
| Show zero, in the general ledger detail | Unticked, it hides an entry and its reversal of the same date |
| Decimal precision, in the numbering scheme | The fewest decimals shown. Paisa are never hidden |

### Trial balance
- **Filters:** From*, To*, Account, Control account, Account type (Control or Subsidiary), Balance type (Opening, Activity, Closing).
- **Options:** Show activity debit/credit, Show closing debit/credit, Show zero.
- **Columns:** Account (code, name); opening, activity and closing, each debit and credit.
- **Order and totals:** Accounts in tree order, control accounts in bold. Grand total.
- **Ours:** Debit and credit totals must match, or the report shows an error.

### General ledger
- **Filters:** From*, To*, Account*.
- **Options:** Include opening balance, Show summary.
- **Columns:** Date, type, branch code, transaction no., description, cheque no., debit, credit, balance.
- **Order and totals:** Starts with the beginning balance. Total.

### General ledger detail
- **Filters:** From*, To*, Account*, Currency type.
- **Options:** Show zero.
- **Columns:** Date, branch code, transaction no., cheque no., PNR, ticket no., pax detail, description, debit, credit, balance.
- **Order and totals:** Starts with the beginning balance. Period change, ending balance.

### Ledger summary
- **Filters:** From*, To*, Date type*, Account*, Currency type.
- **Options:** Include opening balance.
- **Columns:** Date, branch code, transaction no., reference code, cheque no., PNR, ticket no., description, debit, credit, balance.
- **Order and totals:** Period change, ending balance. No rows in the images.

### Chart of accounts
- **Filters:** Super type, Active.
- **Columns:** Account code, title, type (Control or Subsidiary), nature (top heading), active.
- **Order and totals:** Tree order, control accounts in bold.

### Month-wise expenditure
- **Filters:** From*, To*, Account, Control account, Currency type.
- **Options:** Show zero, Only control account.
- **Columns:** No., account, one column per month (12), over, total.
- **Order and totals:** Grouped by control account, with totals. Grand total.

### Branch-wise expenditure summary
- **Filters:** From*, To*, Currency type.
- **Columns:** Expense account, branch, reference branch, net amount.
- **Order and totals:** Grouped by branch, with totals. Grand total.

### Fixed assets
- **Filters:** From*, To*, Account, Balance type, Currency type.
- **Columns:** Account, opening, additions, deletions, closing.
- **Order and totals:** Total.
