# Phase 4: Customers, suppliers and opening balances

## Pages

### Customers
- **List:** code, name, short name, actions (edit, delete).
- **Form, 7 sections, so it uses the stepper:**

| Section | Fields |
|---|---|
| General information | Code*, Title*, Short name, Details, Customer type [list], Credit limit, Credit term [list], NTN number, Sales tax number, SPO [list], Currency [list], Opening balance, Control account (fixed to CUSTOMERS), Auto ledger enabled, or the ledger account [list] when it is off |
| Address | Address 1, Address 2, State, Zip or postal code, Country* [list], City* [list], Fax, Phone 1, Phone 2 |
| Contact person information | Table: name, designation, phone, actions. Dialog: Name*, Designation*, Email, Phone, Fax |
| Charge fields | Tabs Airline, Hotel, Transport, Visa, General, Insurance. Uses the charge allocation in phase 3 |
| Dynamic fields | Dynamic field, is mandatory |
| Assign branches | Branch name, company name, currency, assign |
| Customer opening invoice | See below |

- **Ours:** Same business as supplier (shows both balances together), reason for a change, and a last section with the documents and history. The balance, the credit used and what is still available stand above the form.

### Suppliers
- **List:** the same as customers.
- **Form, 6 sections, stepper:** the same as customers without dynamic fields. General information has only Code*, Title*, Short name, Details, Currency, Opening balance, Control account (fixed to SUPPLIERS), Auto ledger enabled, or the ledger account.

### Opening invoices (a section of customers and suppliers)
- Total opening balance, Set opening balance, Add.
- **List:** invoice date, invoice no., description, amount, invoice type, booking category (customers only), actions (edit, delete, lock or unlock).
- **Form:** Invoice date*, Invoice no.*, Amount*, Invoice type* [list] (Invoice, called Sale in `ACCOUNTING.md`, and Refund), Description. **Ours:** Booking category (customers only, as in the list), branch, and the exchange rate for another currency.
- WizPK shows a customer's Refund type as a minus. **Ours:** say "They owe us" or "We owe them" instead.
- **Ours:** the rules in section 6 of `ACCOUNTING.md`, including one opening amount or a list of invoices, never both.

### Sales officers (SPO)
- **List:** code, first name, last name, actions (edit, delete).
- **Form, 3 sections:** General information (Code*, First name*, Last name*); Address (as above, Country* and City*); Charge fields (as above).
- **Ours:** its own ledger account, branches and an opening balance. These make more than 3 sections, so the form uses the stepper.

### Staff
- **List:** code, name, description, actions (edit, delete). **Form:** Code*, Name*, Description.
- **Ours:** its own ledger account, branches and an opening balance, on one page.

### Customer batch policy
Writes one charge allocation to many customers at once. Customers [list, several], Airline [list], Type [list], Field* [list], Formula [list], customer side and supplier side as in phase 3, Add. Then a table (title, field, actions) with search, and Save.
- **Ours:** the same tabs and charge table as on the customer page. After saving, it lists the customers who already had such a charge and kept their own.

### Imports: customers, customer opening invoices, suppliers, supplier opening invoices
Four pages, each with: Choose file (.xlsx), Upload, Download sample.
- The sample files are not in the images. **Ours:** the columns match the forms above. Preview first, list every error by row, and import nothing if any row is wrong. The first sheet is read, with the headings of the sample in its first row. At most 200 rows in one file.

## Reports

### Customer list
- **Filters:** Customer type.
- **Columns:** No., code, customer name, address, phone, contact person.
- **Order and totals:** Grouped by customer type.

### Supplier list
- **Filters:** None. It opens straight away.
- **Columns:** No., code, supplier name, address, phone, contact person.

### Customer balance
- **Filters:** From*, To*, Customer, Customer type, Currency type.
- **Columns:** Customer, net sale, receipts, adjustment, balance, credit line, net balance.
- **Order and totals:** None in the images. Ours adds a total.
- **Ours:** Add an opening balance column, so the net balance agrees with the ledger.

### Customer general ledger
- **Filters:** From*, To*, Account*.
- **Options:** Include opening balance, Show summary.
- **Columns:** Date, transaction no., cheque no., description, remarks, debit, credit, balance.
- **Order and totals:** Starts with the beginning balance. Total.

### Customer multi-currency
- **Filters:** From*, To*, Customer*.
- **Options:** Include opening balance.
- **Columns:** Bookings: no., date, invoice, type, passenger, booking currency, exchange rate, local amount, foreign amount. Vouchers: no., date, voucher no., description, exchange rate, local credit, foreign credit.
- **Order and totals:** Sale, refund, journal, receipt and payment sections with totals. Two summaries side by side, local and foreign, each as in the customer account statement.
- **Ours:** A refund appears only under refunds. WizPK also counts it as a sale.

### Customer and supplier account statement
- **Filters:** From*, To*, Date type, Customer*, Supplier*, Sort order, Currency type.
- **Options:** Show flight class, Show PNR, Show remarks, Include opening balance.
- **Columns:** The tables of the customer and supplier statements together, each marked customer or supplier.
- **Order and totals:** Sales, refunds, journals, customer receipts and payments, supplier payments and receipts. Summary: opening balance, customer sales, supplier sales, refunds, receipts, payments, net balance.
- **Ours:** WizPK's summary leaves out the supplier's sales. Ours counts them.

### Receivables and payables
- **Filters:** From*, To*, Date type*, Invoice type, Customer, Supplier, Customer type, Document type, Airline, IATA number, Currency type.
- **Options:** Show summary.
- **Columns:** Invoice no., booking no., booking category, customer, payment mode, supplier, airline, IATA no., sale amount, cost amount, saving.
- **Order and totals:** Total.
- **Ours:** It lists bookings only. Opening balances are in the customer balance report. Show summary gives one row per customer.
