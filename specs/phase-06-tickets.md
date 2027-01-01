# Phase 6: Ticket sales

## Pages

### Sale invoice list
**List:** invoice number, customer name, invoice date, branch name, amount, actions (view, edit, delete, download, lock or unlock, print menu with search).

### Sale invoice: general information and passengers

| Part | Fields |
|---|---|
| General information | Invoice number (prefix and number), Invoice type* [list] (Booking, Quotation), Payment mode* [list] (Bank, Multi, POS, Credit, Credit card, Cash), Invoice date*, Customer* [list], Visit type* [list], Adjustment date, Print name*, SPO [list], Staff [list], Client XO, Remarks, Cash account [list], Receipt amount, Receipt no. (type [list] and number), IATA number [list] |
| Customer exchange rates | Branch exchange rate*; expands to branch, company and GOC |
| Pax information | Add, Dummy pax. Table: name, type, passport no., passport expiry date, actions (edit, delete) |
| Add pax dialog | Pax*, Pax type* [list] (Adult, Child, Infant), PP no., CNIC, Email, Phone, Passport expiry date, NTN, Nationality [list], POI |

- WizPK has eight tabs: General, Ticket, Hotel, Transport, Visa, Insurance, Other service, Documents. **Ours:** the same parts as a stepper, ending with a review.
- Cash account, receipt amount and receipt no. create a linked receipt.
- "Dummy pax" asks for a quantity and a pax type, and adds that many placeholder passengers (observed live, 2026-12-30). Ours adds one at a time.

### Sale invoice: tickets
- **List:** ticket number, pax name, issue status, issue date, customer total, supplier total, status (Invoice, Refund), actions (view, edit, duplicate, delete).
- Duplicate copies the ticket and moves to the next ticket number.

| Part | Fields |
|---|---|
| Details | Ticket template* [list], Ticket type [list] (International, Domestic), Pax* [list], Supplier* [list], XO no., PNR, Ticket number*, Auto number, Document type* [list] (Manual, Auto, E-Ticket, BSP, BSP E-Ticket, BSP D, IA, VTO, E-TAT, SOTO TICKET, LCC, Umrah: observed live 2026-12-30, **ours lacks the last five**), Sector* [list] (Single, Double, Triple, Quad), GDS* [list], Vendor* [list, airlines], Tour code, Issue date, Category* [list] (Ticket Visitor, Tour, Umrah, Hajj), PNR group [list, PNR blocks], Booking status [list] (Confirm, Pending), Remarks, Adjustment date |
| Primary routes | Four rows: origin, destination, airline, flight, flight class, departure date, departure time, arrival time, fare basis |
| Conjunction tickets | Table: ticket no., routes, action. Dialog: ticket number (the next one is filled in) and four route rows |
| Exchange rates | Customer*, Supplier*; expands to branch, company and GOC |
| Charges | One row per field: customer % and amount, supplier % and amount. FARE, SP, RG, PK, YR, YI, YD, YQ, PB and XZ have both sides; DOF, PSF and DIS customer only; COM, WHT_AIRLINE and PSF/P supplier only |
| City tax | City taxes [list, several]. Table: tax, receivable, payable, remove |
| Summary | Customer gross and net, supplier gross and net, and the same four for the whole invoice |

- The ticket form has four icons at the top right when adding: "m", "D", "G" and "A" (observed live, 2026-12-30, in the code of the page: Gal MIR, dynamic fields, Paste Galileo Ticket, Paste Abacus Ticket). Once saved it has Void or Unvoid, and "D". **Ours lacks the three that fill the form**:
  - *Paste:* the text of one Abacus ticket, or of one or more Galileo tickets, fills PNR, ticket number, airline (by digit code), issue date, routes, fare and taxes. A tax that is not in the lists goes to the city tax "ZZ". Several Galileo tickets are saved at once, one for each passenger.
  - *Gal MIR:* a list of uploaded MIR tickets (customer code, pax, PNR, airline, GDS, type, total) that are not on an invoice yet. Staff attach one to the ticket form, or delete it.
  **Ours:** dynamic fields are part of the form, and MIR files have their own upload page.

### Sale invoice: documents
Table: document [list, tour documents], reference, status, NOD (inferred: number of documents), action, and Add. The add form is not in the images. **Check live.**

### Sale invoice print-outs
All show the logo, company name, phone, licence no. and NTN. All print and export to Excel and PDF; the first two also to Word.

| Print-out | Header | Columns | Below |
|---|---|---|---|
| Invoice report | Client, address, phone, NTN; print date, invoice number and date, contact to | Passenger, departure date, PNR, ticket no., sector, net amount | Amount in words, net value, acknowledgement |
| F-Report | Client, address, phone, fax, contact person; number, date, client XO, our XO, reference | Passenger, airline, flight, class, departure date, sector, ticket no., fare, APT, CVT, PSF, other, SST, PST, total | Total per service, amount in words, payment terms, credit agreement; prepared by, checked by, chief executive, received by |
| Invoice net | Number, date, client name, sales tax no. | Passenger, airline, sector, ticket no., flight, class, departure date, arrival date, net | Net total; prepared by, checked by |
| Summary breakup | Client, address, phone, NTN, GST; number, date, client XO, our XO, your reference | Passenger, airline, sector, ticket no., flight, class, departure date, fare | Total fare, ticket total, total amount, in words; prepared by, received by |
| Complete breakup | Client, address; number, date, client XO, our XO, reference | The same as summary breakup | One total per charge field, total amount, in words; prepared by, received by |
| Gross invoice | Client, address; IATA no., number, date, client XO, our XO, your reference, sales tax no. | Passenger, airline, sector, ticket no., flight, class, departure and arrival dates and times, fare, taxes, total | Total, ticket total, total amount, in words; prepared by, received by |
| Gross invoice F | Client, NTN; IATA no., number, date, XO | As gross invoice, without arrival date and times | The same |

- Both gross invoices first ask: Show branch name in header, Show logo, Show PSF, Show SP.
- Other services on the invoice each print as their own block.
- **Ours:** the arrival date is that of the last flight, and Reference is the number of the quotation. A gross invoice gets a column "Other" when a charge has no column of its own, so that every line adds up.

### Defaults, date locks and footers
Date locking for vouchers is built in phase 2, and the customer statement footer in phase 5. The rest is built here.

| Section | Fields |
|---|---|
| Customer information | Customer type, SPO |
| Invoice general information | Default pax type, visit type, payment mode, invoice type, refund type (Issue, Pending), customer, country |
| Ticket booking | Template, airline vendor, document type, GDS, supplier, booking category, sector, ticket type, booking status |
| Hotel booking | Template, hotel vendor, supplier, costing option (Pax, Bed, Room), room, room view, booking category, booking status |
| Transport, visa, insurance and other service booking | Template, vendor, supplier, booking category, for each |
| Date locking | Date lock start, Date lock end; apply lock on invoices, on refund invoices, on vouchers |
| Customer account statement footer | Bank, Account title, Account no., Show footer |
| Invoice footer | Footer text, Show footer |
| Umrah voucher footer | Footer text |

### Rule checkboxes
Restrict customer if credit limit exceeds; the same with opening invoice; Allow ticket number change on refund invoice; Allow edit supplier and vendor in refund; Check duplicate PNR on the same branch; Allow duplicate ticket entries on different branches; Enable visible to all branches in supplier dialog; the same in chart of accounts; Mandatory passport number and passport date.

### PNR blocks
- **List:** title, start date, end date, purchase date, remarks, actions.
- **Form:** Title*, Start date*, End date*, Airline* [list], PNR group count*, Group cost*, Purchase date*, GDS PNR*, Supplier* [list], Mother PNR [list], Sector*, Remarks.

### Seat allocation
- **List:** customer, allocation date, PNR block, no. of seats, sale price, status, actions.
- **Form:** Customer* [list], PNR block* [list], Allocation date*, No. of seats*, Sale price per seat*, Remarks, Allocate or Unallocate.

### General search
- **Criteria:** From, To, Pax name, Passport number, Print name, Customer, Supplier, PNR, Transaction no., Ticket number, Airline, Sector, Account, Remarks, Vouchers [list], Posting [list], Reference number, Cheque number, Amount range from and to, Invoices, Refund.
- **Results:** transaction no. (opens it), branch, type, date, customer, supplier.

### Edit invoice permission
**List:** invoice no., name on invoice, date, invoice type, amount, user, branch, remarks. No rows or buttons in the images. **Check live.** **Ours:** the rule in section 9 of `ACCOUNTING.md`.

### Upload invoices from Excel
Choose file (.xlsx), Upload, Download sample. **Ours:** preview first, as with the other imports.

### Upload MIR files
Choose files (.MIR, several), Upload all. MIR is the ticket file from the Galileo system.

### EDI field mapping
Two parts, each with a form and a table (edit, delete): Charge field mapping (EDI field*, Charge field* [list]) and City tax field mapping (EDI field*, City tax* [list]). It tells the MIR upload which charge each code belongs to.

### Batch invoice posting, unposting and delete
Filters: Start date, End date, Customer [list], Filter, Reset. Table: tick, invoice number (opens it), date, invoice type, amount. One button: Post, Unpost or Delete.

## Reports

### Sale invoice query
- **Filters:** Invoice number*, Branch*.
- **Columns:** The same tables as the customer account statement, for one invoice.
- **Order and totals:** Summary: sales, refunds, receipts, receipt adjustments, payments, net balance.

### Customized invoice
- **Form:** Customer [list], Sale invoice [list], From date, To date; passengers to include, moved between two lists (all, selected); bill to client or bill to passenger, Bill to (choose or type), Address, Phone, Fax, Invoice number, Invoice date, Invoice format [list].
- **Print-out:** laid out like the invoice report in phase 6, for the chosen passengers and bill-to name. The images have no rows.
- **Ours:** it only prints. It never changes the saved invoice or the ledger.

### Bulk invoice print
- **Filters:** From, To, Customer, Branch, Sort date [list]. None is required.
- **Table:** tick, invoice number, invoice date, customer name, branch name, amount; search, page size, and a range slider to take invoices from one position to another.
- **Report:** prints the ticked invoices one after another, in the invoice report layout.

### Daily sales
- **Filters:** From*, To*, Invoice type*, Invoice number, Customer, Visit type, Staff, Currency type.
- **Options:** Show zero, and a tick for each service.
- **Columns:** Invoice no., invoice date, customer; customer side and supplier side, each with ticket, hotel, transport, visa, insurance, other, total; gross income, staff, pax.
- **Order and totals:** Summary: total of each service on both sides, customer total, supplier total, total gross income.
- **Ours:** WizPK shows the invoice type as S and R. Ours: Sale and Refund. The title follows the choice.

### Daily sales II
- **Filters:** From*, To*, Invoice type, Customer, Supplier, Currency type.
- **Columns:** Date, invoice no., ticket no., pax name, booking category, document type, document quantity, customer, payment mode, receivable, payable, supplier, income, IATA no.
- **Order and totals:** Total.

### Daily sales by customer
- **Filters:** From*, To*, Invoice type*, Customer.
- **Columns:** Invoice date, invoice no., customer, PNR, pax (name and count), rate, amount, PKR amount.
- **Order and totals:** None in the images. Ours adds a total.

### All sales reports
- **Ours:** they read what was posted. A correction in a later month is a minus row and a new row on its own date, and the earlier month stays as it was. A document that was cancelled on the day it was posted is left out.
- **Ours:** tax columns come from the charge fields. A tax or charge without an amount has no column, except in Daily ticket sales, Excel II, which shows every charge field.
- **Ours:** what has no column of its own is in "Other", so that every line adds up. "Other payable" shows only when a third party is paid.
- **Ours:** seats of a PNR block that nobody bought are a cost without a ticket. They stand below the total of the daily sales, daily ticket sales and tax totals, in the column "Other, supplier", and the CF dates have a row of their own. Other reports say in a note that they leave them out. A user who is limited to some customers or suppliers does not see them.
- **Ours:** an invoice that moved to another customer in a later month has a minus row for the old one and a row for the new one.
- **Ours:** a statement has one row per booking, also in another currency. Its charges add up to the net amount: "Group seats" is a PNR block, and "Other" takes a rounding difference.
- **Ours:** a ticket with two sales taxes shows its value and quantity once in the GST and SST reports.
- The refund figures and the column CC are filled since phase 8. OKTB stays empty: nobody knows yet what it means (question 25 in `ACCOUNTING.md`).

### Daily ticket sales
- **Filters:** From*, To*, Customer, Supplier, Currency type.
- **Columns:** Two lines per ticket. First: date, ticket no., client, fare, PSF/R, RN, YQ, APT, CVT, FTT, YI, PED, SD, CED, PTT, PK, U1, U2, YR. Second: invoice no., sector, pax, UXT, PSF/P, CTX, ticket total, WHT, CC+ACC, SP, PB, SP2, COM, COM2, KB allowed, KB paid, receivable, payable, saving.
- **Ours:** one line per ticket instead of two, so that each column holds one kind of amount.
- **Order and totals:** Total per invoice, grand total. Then three summaries: by airline, by client and by supplier (fare, each tax, total, other tax, service charge, gross, ACC, CC or SP, commission or SP2, KB, payable or receivable).

### Daily ticket sales, Excel
- **Filters:** From*, To*, Invoice type, Invoice number, Customer, Supplier, Visit type, Document type, Booking category, Airline, IATA number.
- **Columns:** Date, invoice, ticket no., sector, pax, client, fare, PSF/R, RN, YQ, APT, CVT, FTT, PED, SD, CED, PTT, PK, U1, U2, YR, UXT, PSF/P, CTX, ticket total, WHT, CC+ACC, SP, SP2, COM, COM2, KB allowed, KB paid, receivable, payable, saving.
- **Order and totals:** Then the same airline and client summaries as the daily ticket sales report.
- **Buttons:** Excel only.

### Daily ticket sales, Excel II
- **Filters:** From*, To*, Customer, Supplier, Visit type, Booking category, Airline.
- **Columns:** Date, adjustment date, branch code, supplier code and name, GDS, invoice, airline code and name, class, PNR group, PNR, ticket no., ticket status, conjunction, payment mode, visit type, tour code, category, international or domestic, shift, departure date and time, sector, passport no. and issue date, pax, pax type, SPO, client XO, client code and name, print name, client category, fare, then every charge field (the image cuts the rest off; **check live**).
- **Order and totals:** Total. Then summaries by airline, client, supplier and branch, each with branch code, fare, every charge field, gross, commission, KB, payable, receivable, saving, income.
- **Buttons:** Excel only.
- **Ours:** WizPK's values sit one column away from their headings. Shift and passport issue date are on no form in the images, so ours has the passport expiry date and no shift.

### Daily ticket sales, Excel III
- **Filters:** From*, To*, Invoice type, Customer, Supplier, Visit type, Document type, Booking category, Airline, IATA number.
- **Columns:** Date, invoice, ticket no., PNR, supplier, airline, sector, pax, client, fare, PSF/R, RN, YQ, APT, CVT, FTT, PED, SD, CED, PTT, PK, U1, U2, YR, UXT, PSF/P, YD, YI, XZ, PB, DADS, NSC, advance tax, fuel, SC, SCC void, ticket total, WHT, SP, SP2, COM, COM2, KB allowed, KB paid, PSF HO, BSP, SST, ADI, receivable, payable, saving, IATA, user.
- **Order and totals:** Total.
- **Buttons:** Excel only.

### Daily sales tax total
- **Filters:** From*, To*, CF from and to dates, Invoice type*, Customer, Document type, Airline, Currency type.
- **Columns:** Booking type, date, invoice, airline, ticket no., pax name, sector, fare, YQ, taxes, other taxes, CC, WHT and %, commission and %, SP and %, KB received, KB paid, receivable, payable, other payable, client, income, %.
- **Order and totals:** Grouped by supplier, with ticket count and total. Current total, CF total, final total.

### Daily sales tax total by supplier
- **Filters:** From*, To*, CF from and to dates, Invoice type*, SPO, Customer, Supplier, Document type, Stock type, Airline, Currency type.
- **Columns:** Date, invoice, airline, ticket no., pax name, sector, fare, all taxes, gross total, PSF, commission and %, WHT, SP and %, KB received, KB paid, receivable, payable, client, income, %.
- **Order and totals:** Current total, final total. No rows in the images.

### Sales tax, GST
- **Filters:** From*, To*, Invoice type, Rate, Currency type.
- **Options:** Show zero, Show summary.
- **Columns:** No., buyer NTN, CNIC and name, supplier's province, document type, number and date, refunded invoice no. and date, rate, description, quantity, value excluding sales tax, sales tax.
- **Order and totals:** No total in the images. Ours adds one.
- **Ours:** a charge field is listed here once its Sales tax report is set to GST, on the Charge fields page. The same holds for SST.

### Sales tax, SST
- **Filters:** From*, To*, Invoice type, Document type, Stock type, Rate, IATA number, Currency type.
- **Options:** Show zero, Show summary, Show PSF, Show NTN, Show discount/SP, Round off SST.
- **Columns:** No., NTN, CNIC, customer name, pax name, buyer's district, buyer type, document type, invoice no., document date, HS code, sale type, rate, value excluding sales tax, sales tax, sales tax withheld.
- **Order and totals:** No total in the images. Ours adds one.
- **Ours:** WizPK prints the same district and buyer type on every row. Ours reads them from the customer and the settings. Round off SST changes only what is shown, never the ledger or the totals.

### Customer tax collection
- **Filters:** From*, To*, Charge field*, Customer*, City or airline tax, Currency type.
- **Options:** Show PNR, Show fare.
- **Columns:** No., invoice no., ticket no., pax, fare, the chosen charge field, the chosen city tax, NIC, remarks.
- **Order and totals:** Customer name at the top. Total.

### Airline tax collection
- **Filters:** From*, To*, Charge field*, Invoice type, Supplier, Document type, Stock type, Booking category, Airline, Currency type.
- **Columns:** No., invoice no., ticket no., pax, fare, customer amount and supplier amount of the chosen charge field, NIC, remarks.
- **Order and totals:** Total.

### Ledger by passenger
- **Filters:** From*, To*, Date type*, Customer*.
- **Columns:** Date, number, ticket no., description, debit, credit, balance.
- **Order and totals:** Starts with the balance brought forward. Total.

### General ledger by booking
- **Filters:** From*, To*, Account*.
- **Columns:** Date, branch code, transaction no., PNR, ticket no., description, debit, credit, balance.
- **Order and totals:** Starts with the balance brought forward. Total.

### Customer performance
- **Filters:** From*, To*, Customer, Customer type, Stock type, Currency type.
- **Options:** Show zero, Only zero, Sort by net earning.
- **Columns:** Customer name, ticket, visa, hotel, transport, insurance and other service sales, total sales, net earning.
- **Order and totals:** Grand total.

### Customer performance by category
- **Filters:** From*, To*, Customer, Customer type.
- **Options:** Show zero.
- **Columns:** Customer code and name; net fare; sale (void, commission, discount, service charges, KB, other income, net); refund (commission, discount, service charges, KB, other income, refund charges, net); net earning.
- **Order and totals:** No rows in the images.

### Airline sector-wise
- **Filters:** From*, To*, Invoice type*, Supplier, Airline, Currency type.
- **Columns:** No rows or headings in the images. **Check live.** Ours: airline, sector, tickets sold, fare, taxes, commission with WHT and other, net.
- **Order and totals:** Grouped by airline, with totals.

### Airline sector summary
- **Filters:** From*, To*, Invoice type*, Customer, Supplier, Document type*, Stock type*, Airline*, Currency type.
- **Columns:** No rows or headings in the images. **Check live.** Ours: sector, tickets, fare, taxes, net. The invoice type is required, so it shows sales or refunds.
- **Order and totals:** Grouped by airline, with totals.

### Airline sales summary
- **Filters:** From*, To*, Supplier, Document type, Currency type.
- **Columns:** Airline name, fare, net refund, KB, commission, net, taxes, net and taxes.
- **Order and totals:** Grouped by airline and supplier, with totals. Grand total.

### PNRs by airline
- **Filters:** From*, To*, Invoice type*, Supplier*, Document type, Stock type, Airline.
- **Columns:** No., ticket no., passenger name, PNR, sector, fare, taxes, total.
- **Order and totals:** Grouped by airline, with totals. Grand total.

### PNR-wise
- **Filters:** From*, To*, Booking category, Airline, Currency type.
- **Options:** Show only PNR booking.
- **Columns:** Date, invoice no., PNR, ticket no., pax name, sector, ticket price, commission, WHT, net.
- **Order and totals:** Total.

### Tickets by class
- **Filters:** From*, To*, Invoice type*, Supplier, Document type, Stock type, Flight class*, Airline*, Currency type.
- **Columns:** No., ticket type, ticket no., flight class, sector, net.
- **Order and totals:** Total. No rows in the images.

### SPO invoice ageing
- **Filters:** From*, To*, SPO*, Customer.
- **Columns:** Date, invoice no., customer, description, sale net, refund, receipt, adjustment, balance, days over.
- **Order and totals:** SPO name at the top. Total; then un-adjusted vouchers and the final receivable, as in invoice ageing.

### SPO position detail
- **Filters:** From*, To*, SPO.
- **Columns:** The same as customer position detail.
- **Order and totals:** Grouped by SPO, with totals. Grand total.
- **Ours:** Its figures must agree with customer position detail. WizPK's do not.

### SPO performance
- **Filters:** From*, To*, SPO, Currency type.
- **Columns:** Client code and title; ticket and other items, each with receivable (sale, refund), payable (sale, refund), net; net earning.
- **Order and totals:** Grouped by SPO. Grand total.

### SPO commission
- **Filters:** From*, To*, SPO.
- **Columns:** No., date, customer name, invoice no., type (ticket no. or service), passenger, commission, discount, net amount.
- **Order and totals:** Grouped by SPO, with totals. Grand total.

### Customer position by SPO
- **Filters:** From*, To*, Date type*, SPO, Currency type.
- **Options:** Include opening balance, Show zero.
- **Columns:** Customer code and name; opening, activity and closing, each debit and credit; contact.
- **Order and totals:** Grouped by SPO, with totals. Grand total.

### Daily sales by SPO II
- **Filters:** From*, To*, CF from and to dates, Invoice type*, SPO, Customer, Supplier, Airline, Currency type.
- **Columns:** Date, invoice no., SPO, airline, PNR, ticket no., sector, passenger, client, supplier; receivable and payable, each with ticket, hotel, transport, visa, other, total; SPO commission, income, income %.
- **Order and totals:** Current total, CF total, final total.

### Daily sales by SPO III
- **Filters:** From*, To*, SPO, Customer, Booking category, Currency type.
- **Ours:** a column "Other" makes the gross sale add up. KB received has its own column, because it comes from the supplier.
- **Columns:** Ticket agent, date of issue, invoice no., pax name, PNR, sector, fare, %, commission, T-fee, additional income, CC, OKTB, gross sale, client name, remarks.
- **Order and totals:** Grouped by SPO, with totals. Grand total.
