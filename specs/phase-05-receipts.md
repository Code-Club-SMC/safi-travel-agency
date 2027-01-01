# Phase 5: Receipts

## Pages

### Allocation voucher types (receipt types)
- **List:** name, prefix, allocation type name, is bank voucher, actions (edit, delete).
- **Form:** Allocation type* [list] (Payment, Receipt), Title*, Prefix*, Is bank voucher.
- The images have four: Cash receipt (CRV), Cash payment (CPV), Bank receipt (BR), Bank payment (BP).
- **Ours:** also Expense (EXP) and Fund transfer (FT), and the purposes in P11 to P27 of `ACCOUNTING.md`.

### Cheque books
- **List:** date, account name, current cheque book, actions.
- **Form:** Date, Subsidiary account [list, bank accounts], From, To, Current cheque book.
- WizPK shows From and To as dates. **Ours:** they are cheque numbers, because a book holds a range of numbers. **Check live.** The list shows them too.

### Customer receipts, customer payments, supplier receipts, supplier payments
Four pages with one layout.

- **List:** receipt date, voucher number, client name, amount, actions (view, edit, delete, lock or unlock, print menu; customer receipts also have a thermal print button).

| Part | Fields |
|---|---|
| Voucher | Date*, Adjustment date, Voucher no.* (type [list] and number), Payment mode* [list] (Bank, Multi, POS, Credit, Credit card, Cash), Account* [list, cash and bank], party* [list], Amount with currency, Cheque number, Cheque status [list] (Cleared, Processing, In transit), Print name*, Reference no., Booking category [list, customer receipts only], Remarks |
| Exchange rates | Branch exchange rate*; expands to branch, company and GOC |
| Invoices, refund bills and credit memos | Refresh button. Table: tick, invoice or debit memo no., type, date, original amount, due amount, D/T, credit, receipt, action, and a total row |
| Amount for selected items | See the table below |

| Page | Party label | Table columns that differ | Summary rows |
|---|---|---|---|
| Customer receipt | Receipt from | All | Received amount, applied, remaining, available credit, used credit, remaining credit, adjustment, received in PKR |
| Customer payment | Payment to | No credit | Payment amount, applied, remaining, adjustment, payment in PKR |
| Supplier receipt | Receipt from | No D/T, credit or action | Received amount, applied, remaining, received in PKR |
| Supplier payment | Pay to | All | Payment amount, applied, remaining, available credit, used credit, remaining credit, adjustment, payment in PKR |

- When the party has unused credit, a message explains how to use it: pick an item in the table, then "Use credits".
- The voucher type cannot change after saving.
- **Ours:** "Multi" creates one receipt per part, because one receipt has one account (golden rule 12). "Credit" means no money moved, so it cannot be used to post a receipt. Cheque status also has Bounced.
- **Print-outs:**
  - *Voucher report* (print, Excel, PDF, Word): date, number, received with thanks from or paid with thanks to; allocated invoices (number, amount); remaining balance (invoice number, amount); payment details (cheque or ref number, amount, total); amount in words; remarks; print date; signatures (prepared by, chief accountant).
  - *Voucher default* (print, Excel, PDF): number, date, ref or cheque no., cheque status; reference, account code, account title, description, debit, credit; amount in words, voucher total; remarks; signatures (prepared, checked, approved, received by).
  - *Thermal* (print, PDF; customer receipts): narrow slip with account code and title, number, date, ref or cheque no., cheque status, description, total, received by, print date.

### Other receipts (ours)
Expenses, salaries, commission paid, owner money, loans, transfers, other income. The same form, with a purpose or account instead of a customer or supplier. A transfer has two accounts. An expense has a cost centre, so ledger lines get their optional cost centre field in this phase. For now it has one purpose, as rule 12 in `ACCOUNTING.md` says; several lines on one expense is an open question for the owner.

### Batch receipt posting, unposting and delete
Filters: Start date, End date, Voucher type* [list] (Customer receipt, Customer payment, Supplier receipt, Supplier payment), Customer or Supplier [list, follows the type], Filter, Reset. Table: tick, receipt date, voucher number (opens it), amount. One button: Post, Unpost or Delete.
- **Ours:** the voucher type also has Other receipts.

### Allocations (ours)
Settles what is due with money that is already on the account, for a customer, supplier, sales officer or staff member. Shows the open documents on both sides, the amount to settle and an optional date, then the list of allocations, each with Release.

### Cheques from before go-live (ours)
Cheques that the bank had not cleared on the first day. They are listed until they are cleared or returned, because the opening balance of the bank already holds them.

### Account reconciliation, generate
From*, To*, Customer* [list], Date type [list] (Invoice date, Adjustment date), Currency type [list] (Branch currency), Generate. It produces the customer's file for the account reconciliation report. The result is not in the images. **Check live.** Ours: a list on screen, and an Excel file with date, document no., description, debit and credit. Its first row is "Opening balance" and its last "Closing balance", as the document no.

### Customer account statement footer (part of preferences)
Bank, Account title, Account no., Show footer. The page is completed in phase 6.

## Reports

### Cash and bank book
- **Filters:** From*, To*, Account*.
- **Options:** Include opening balance, Show zero.
- **Columns:** Date, transaction no., cheque no., description, other account (code, title and amount, one line each), debit, credit, balance.
- **Order and totals:** Starts with the beginning balance. Total.

### Bank reconciliation
- **Filters:** From*, To*, Account*, Cheque status, Currency type.
- **Columns:** Voucher date, voucher no., cheque no., cheque status, description, amount, remarks.
- **Order and totals:** First: balance as per our record, add receipts, less payments, balance as per bank statement. Then cheques not presented: receipts and payments, each with a total.
- **Ours:** Starting from our record, subtract receipts the bank has not cleared and add payments it has not cleared. The images say the opposite. A foreign account shows its own currency beside the company amount.

### Account reconciliation
- **Filters:** From*, To*, Supplier*, File*, Currency type.
- **Columns:** Not in the images, because it needs a file. **Check live.** Ours: the supplier's file beside our ledger, in one table for each status (matched, different, only in ours, only in theirs): date and document no. on both sides, description, both amounts, difference. A last table explains the gap between the two closing balances.
- **Order and totals:** Totals and count for each status.
- **Ours:** Uses the file made by the account reconciliation page.

### All vouchers statement
- **Filters:** From*, To*, Account, Voucher type, Allocation voucher type.
- **Columns:** Date, account code, voucher no., voucher type, account title, description, debit, credit.
- **Order and totals:** Total. Signatures: received by, prepared by, director.

### Vouchers by cheque status
- **Filters:** From*, To*, Account, Voucher type, Cheque status*.
- **Columns:** No., date, voucher no., voucher type, cheque no., reference no., description, account, debit, credit.
- **Order and totals:** The chosen cheque status is in the title. Total.

### Customer receipt statement
- **Filters:** From*, To*, Voucher number, Account, Currency type.
- **Columns:** Date, voucher no., cheque no., reference no., description, account (code and title), debit, credit.
- **Order and totals:** Total.

### Customer receipt summary
- **Filters:** From*, To*, Voucher number, Account, Currency type.
- **Columns:** Account code, account title, amount.
- **Order and totals:** Total.
- **Ours:** Customers and cash or bank accounts are totalled separately. WizPK adds them together, so its total is double.

### Customer payment statement
- **Filters:** From*, To*, Voucher number, Account, Currency type.
- **Columns:** Date, voucher no., cheque no., reference no., description, account (code and title), debit, credit.
- **Order and totals:** Total.
- **Ours:** A payment credits cash or bank. WizPK shows debit and credit the wrong way round here.

### Customer payment summary
- **Filters:** From*, To*, Voucher number, Account, Currency type.
- **Columns:** Account code, account title, amount.
- **Order and totals:** Total.
- **Ours:** Customers and cash or bank accounts are totalled separately. WizPK adds them together, so its total is double.

### Bulk voucher print
- **Filters:** From, To, Account, Voucher type [list], Sort date [list]. None is required.
- **Table:** tick, voucher date, voucher number, voucher type, account name, amount; search, page size and range slider.
- **Report:** prints the ticked vouchers one after another, in the voucher default layout.

### Invoice payments
- **Filters:** Invoice number*, Supplier*, Branch*.
- **Columns:** The same tables as the supplier account statement, for one invoice.
- **Order and totals:** Sale invoices, refund invoices, supplier receipts, supplier payments. Summary: payable, refunds, receipts, receipt adjustments, payments, net balance.

### Customer account statement
- **Filters:** From*, To*, Date type, Customer*, Passenger name, Document type, Visa type, Stock type, Airline, Hotel, Visa agency, Transport, Insurance, General vendor, Sort order, Currency type.
- **Options:** Show flight class, Show PNR, Show remarks, Include opening balance; ticks for each service under Sale and Refund; ticks for receipt, payment and journal vouchers.
- **Columns:** Tickets: date, adjustment date, invoice, ticket no., PNR, passenger, sector, class, fare, taxes, SP, KB, net; refunds also have CC. Hotels: date, invoice, description, hotel, passenger, check-in, check-out, room type, rooms, nights, net. Visas: date, invoice, description, passenger, adults, children, infants, visa type, expiry date, net. Vouchers: date, adjustment date, voucher no., cheque no., remarks, debit, credit.
- **Order and totals:** Sale invoices and refund invoices, one table per service with counts (sale, conjunction, void) and totals; journal, receipt and payment vouchers. Summary: opening balance, sales, refunds, journal debit and credit, receipts, payments, net balance. Then the bank footer from preferences.
- **Ours:** Tables for transport, insurance and other services follow the same pattern; the images have none. Add an Other column for charges without their own column (PSF, DOF, DIS and any new one), so every row adds up to its net. **Until phase 6** a row shows only date, adjustment date, invoice, passenger, class, PNR, description, remarks and net, because the other columns and the filters by passenger, vendor and type need the bookings.

### Customer statement without breakup
- **Filters:** From*, To*, Customer*.
- **Options:** Include opening balance; ticks for each service under Sale and Refund; ticks for receipt, payment and journal vouchers.
- **Columns:** The customer account statement without adjustment date, fare, taxes, SP and KB.
- **Order and totals:** The same sections and summary.

### Customer position
- **Filters:** From*, To*, Date type, Customer, Currency type.
- **Options:** Include opening balance, Show zero, Debit balance, Credit balance, Highest outstanding.
- **Columns:** Branch code, customer code, customer name, phone, debit, credit, credit limit, available limit.
- **Order and totals:** Total debit and credit.
- **Ours:** by invoice date there is also "By invoice date" and "Dated differently", so that the closing balance is still the ledger's.

### Customer position detail
- **Filters:** From*, To*, Customer.
- **Columns:** Branch, code, name; opening (debit, credit); ticket (sale, refund), tour (sale, refund), voucher (receipt, payment), journal adjustment (debit, credit); closing (debit, credit); phone.
- **Order and totals:** Total.

### Customer full position
- **Filters:** From*, To*, Customer, Customer type.
- **Columns:** No., customer code, name and type; opening, activity, closing, credit limit, limit left.
- **Order and totals:** Total.

### Customer position by month
- **Filters:** Year*, Customer, Currency type.
- **Columns:** Customer name, January to December.
- **Order and totals:** No rows in the images.

### Customer position by category
- **Filters:** From*, To*, Date type, Customer, Currency type.
- **Options:** Include opening balance, Show zero, Debit balance, Credit balance, Highest outstanding.
- **Columns:** Customer code and name, closing (debit, credit), credit limit, credit limit left, contact number.
- **Order and totals:** Grouped by customer type. Total.
- **Ours:** by invoice date there is also "By invoice date" and "Dated differently", so that the closing balance is still the ledger's.

### Customer exposure
- **Filters:** From*, To*, Date type*, SPO, Customer.
- **Options:** Include opening balance, Show only activity, Show only receipts, Show only closing, Highest outstanding.
- **Columns:** Client or SPO name, opening balance, receipts, net opening, activity in the period, closing balance.
- **Order and totals:** Grouped by SPO, with totals. Grand total. Shows who printed it.
- **Ours:** by invoice date there is also "Dated differently", so that the closing balance is still the ledger's.

### Customer ageing
- **Filters:** From*, To*, Customer.
- **Columns:** Client code and title; days 7, 15, 30, 60, 90, 120, over 120; total due, un-adjusted vouchers, balance as on the date.
- **Order and totals:** Total.

### Invoice ageing
- **Filters:** From*, To*, Customer.
- **Options:** Show zero.
- **Columns:** Date, invoice no., description, sale amount, refund, receipt, adjustment, balance, days over.
- **Order and totals:** One block per customer with a total; then their un-adjusted vouchers (date, voucher no., reference, description, debit, credit), total, final receivable.

### Client-wise ageing
- **Filters:** From*, To*, Customer, Currency type.
- **Columns:** Client code and title; balance as on the date; 15 days, one, two, three and four months, one year, over one year. Ours: un-adjusted vouchers, so that the row adds up to the balance.
- **Order and totals:** Total.
- **Ours:** in Branch or GOC currency there is also "Exchange rate difference".

### Periodic client outstanding
- **Filters:** From and To for up to nine periods (only the first is required), Currency type.
- **Columns:** Client, opening debit, opening credit, one column per period, total. Ours: un-adjusted vouchers, and "Outside the periods" when something is open between two periods.
- **Order and totals:** Total, credit total, debit total.
- **Ours:** in Branch or GOC currency there is also "Exchange rate difference".

### Supplier account statement
- **Filters:** From*, To*, Date type, Supplier*, Passenger name, Document type, Visa type, Stock type, Airline, Hotel, Visa agency, Transport, Insurance, General vendor, Sort order, Currency type.
- **Options:** Show flight class, Show PNR, Show remarks, Include opening balance; ticks for each service under Sale and Refund; ticks for vouchers.
- **Columns:** As the customer account statement, with departure date after PNR, and commission instead of SP.
- **Order and totals:** As the customer account statement, with supplier payments and receipts. Summary: opening balance, sales, refunds, journal debit and credit, payments, receipts, net balance.
- **Ours:** Add the same Other column (PSF/P, withholding tax and any new charge).

### Supplier position
- **Filters:** From*, To*, Date type, Supplier, Currency type.
- **Options:** Include opening balance, Show zero, Debit balance, Credit balance.
- **Columns:** Code, name, debit, credit.
- **Order and totals:** Total.
- **Ours:** by invoice date there is also "By invoice date" and "Dated differently", so that the closing balance is still the ledger's.

### Supplier position detail
- **Filters:** From*, To*, Supplier.
- **Columns:** The same as customer position detail, for suppliers.
- **Order and totals:** Total.

### Supplier invoice ageing
- **Filters:** From*, To*, Supplier*.
- **Options:** Show zero.
- **Columns:** Date, invoice no., description, supplier amount (net), refund, payment, receipts and adjustments, balance, days over.
- **Order and totals:** Total; then un-adjusted vouchers (date, voucher no., reference, description, debit, credit), total, final amount payable.
