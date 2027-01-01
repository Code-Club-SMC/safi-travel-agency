# Phase 8: Refunds and voids

## Pages

### Refund invoice
- **List:** refund number, invoice no., date, adjustment date, against, actions (view, edit, delete, open the bookings, lock or unlock, print menu).
- **Form (dialog):** Refund number (prefix and number), Refund type [list] (Issue, Pending), Refund date, Refund adjustment date, Refund against [list] (Sale invoice, Debit memo, None: observed live 2026-12-30. **Ours has only Sale invoice**, and opening refunds on their own page), Sale invoice number*, or find it by Ticket no. or by PNR. "Open with full refund": check all, or Ticket, Visa, Hotel, Transport, Insurance, Other service.
- **Then the bookings:** the same tabs and forms as the sale invoice. Tickets show a status of Invoice or Refund; edit turns one into a refund, delete removes the refund. Refunds add one charge field, CC, on both sides.
- Two rules in phase 6 decide whether the ticket number, supplier and vendor can change here.
- **Ours:** the limits, reasons and retained charges in sections 7 and 8 of `ACCOUNTING.md`. Issue or Pending is only a label; it never affects posting or balances.
- **Ours:** the general questions come first, in a dialog. Then one page has the bookings in a table for each service, and a dialog for the amounts of one booking: sold, left and refund, for each side.
- **Print-outs** (print, Excel, PDF): *Summary breakup* (titled Refund) and *Complete breakup* (titled Credit note), laid out like the invoices of the same name.

### Opening refund invoice
For tickets sold before go-live.
- **List:** date, refund number, ticket number, customer name, supplier name, customer total, supplier total, actions.
- **Form:** Date*, Pax* (typed), Customer* [list], Invoice no., and every ticket field in phase 6: details, routes, conjunction tickets, exchange rates, charges with CC, city tax. The summary has only customer net and supplier net. No automatic ticket number and no dynamic fields. **Ours:** refund type, adjustment date and the reason of a correction.

### Void (ours)
No void screen is in the images, but there is a void ticket report and a void charge account. Void one ticket, with an optional charge and a required reason (P9 and P10 in `ACCOUNTING.md`). It is on the page of the sale invoice, and a void can be taken back. **Check live.**

### Batch refund posting, unposting and delete
Filters: Start date, End date, Customer [list], Filter, Reset. Table: tick, refund number (opens it), date. One button: Post, Unpost or Delete.

## Reports

### Bulk refund print
- **Filters:** From, To, Customer, Branch, Sort date [list]. None is required.
- **Table:** tick, refund number, invoice number, date, customer name, branch name; search, page size and range slider.
- **Report:** prints the ticked refunds one after another, in the invoice report layout titled Refund.

### Daily sales and refunds
- **Filters:** From*, To*, Invoice type*, Invoice number, Customer, Visit type.
- **Columns:** No., date, invoice, client, adults, children, infants; receivable and payable, each with ticket, hotel, transport, visa, insurance, other, total; income.
- **Order and totals:** Grand total.

### Net sales
- **Filters:** From*, To*, Date type*, Invoice type, Customer, Supplier, Document type, Stock type, Airline, Currency type.
- **Columns:** No., ticket no., detail (route), fare, YQ, KB, commission, net.
- **Order and totals:** Agent name and address at the top. Sale and refund tables with totals. Summary: fare, YQ tax, incentive, commission and net for sales and for refunds; net remittance.

### Daily ticket refunds
- **Filters:** From*, To*, Customer, Supplier, Currency type.
- **Columns:** The same two lines as the daily ticket sales report.
- **Order and totals:** The same totals and layout.

### Refund status
- **Filters:** From*, To*, Customer, Supplier, Document type, Stock type, Airline, Refund status.
- **Columns:** No., date, refund no., customer, pax name, category type, ticket no., remarks, airline, sector, net amount, status (Issue, Pending).
- **Order and totals:** Count of international and domestic tickets, total.

### Void tickets
- **Filters:** From*, To*, Airline, Currency type.
- **Columns:** No rows or headings in the images. **Check live.** Ours: void date, invoice no., ticket no., passenger, airline, customer, supplier, original amounts, void charge, reason, user.
- **Order and totals:** Total.

### Airline fortnightly
- **Filters:** From*, To*, Date type*, Supplier, Document type, Stock type, Airline, IATA number.
- **Options:** Show zero, Show allocation.
- **Columns:** Airline code and name with sold and refunded counts; sales and refund, each with fare, taxes, commission, KB, net; withholding tax, CC, net amount, allocated, payable to airline, airline code.
- **Order and totals:** Grouped by supplier, with totals. Grand total.

### Overall fortnightly
- **Filters:** From*, To*, Supplier.
- **Columns:** As airline fortnightly, for every service: airline or vendor with counts, booking type, sales, refund, withholding tax, CC, net amount, allocated, payable.
- **Order and totals:** Grouped by supplier, with totals. Grand total.
- **Ours:** Its figures must agree with the airline fortnightly report. WizPK's do not.

### BSP reconciliation
- **Filters:** From*, To*, File*.
- **Columns:** Not in the images, because it needs a file. **Check live.** Ours: ticket no., our amount, BSP amount, difference, and status (matched, different, only in ours, only in BSP). The file has our own headings, with a sample to download, until we get a real one.
- **Order and totals:** Totals and count for each status.

### Client fortnightly withholding tax
- **Filters:** From*, To*, Invoice type, Customer*, Document type, Stock type, Currency type.
- **Options:** Highest outstanding.
- **Columns:** Period (each fortnight); sale, refund and net, each with fare, commission and withholding tax.
- **Order and totals:** Customer name at the top. Total.

### Withholding tax letter
- **Filters:** From*, To*, Airline*, Currency type.
- **Columns:** A letter: date, finance manager, airline name, subject, a paragraph with the withholding tax amount and the dates, closing, company name.
- **Order and totals:** One page.
- **Ours:** The wording is a setting, on the page Invoice footers and letter.

### PIA sales and refunds (PSA)
- **Filters:** From*, To*, CF from and to dates, Date type*, Supplier, Document type, Stock type, Airline, Currency type.
- **Columns:** No., stock no., ticket no., sector; domestic (fare, commission, APT, CED, PK and YQ, PB, CC, YI, XT); international (fare, DADS, RN, SOTO, commission, net, APT, FTT, CVT, UXT, PK and YQ, YD, XZ, CC); due to airline.
- **Order and totals:** Sale, then refund, each with a total, an international and a domestic summary of every column, and the total due to the airline.

### Etihad sales and refunds (PSA)
- **Filters:** From*, To*, Invoice type*, Supplier, Airline, Currency type.
- **Columns:** No., ticket no., date of issue, sector, fare, SP, RG, YQ, YD, XZ, tax, others, commission %, commission amount, refund charges, net amount, remarks.
- **Order and totals:** Total.

### Etihad sales and refunds summary
- **Filters:** From*, To*, Supplier, Document type, Stock type, Airline, Currency type.
- **Columns:** A form: agent name and address, agency code no., from, to, credit card, sale date.
- **Order and totals:** Sale and refund side by side: total fare, less incentive, less commission, add taxes, add withholding tax, net. Then net sale, less net refund, add CC charges, total payable, less credit card sale, net remittance. Signature of agent, airline accountant.
- **Ours:** A credit card sale is one the customer paid straight to the airline (P35 in ACCOUNTING.md).

### Gulf Air sales and refunds
- **Filters:** From*, To*, Date type*, Invoice type*, Supplier, Document type, Stock type, Airline, Currency type.
- **Columns:** No., document no., sector, issue date, face value, market fare, commission, class, fare type, tour code; local taxes (APT, CVT/CED, PQ, YQ, YR, WHT); international tax, credit card, void charges, remarks.
- **Order and totals:** Total.

### Gulf Air sales and refunds summary
- **Filters:** From*, To*, Invoice type, Supplier, Airline, IATA number, Currency type.
- **Columns:** Label and amount.
- **Order and totals:** Fare, taxes, net sales, OD, less refunds, net payable.

### Qatar sales and refunds
- **Filters:** From*, To*, Date type*, Invoice type*, Supplier, Document type, Stock type, Airline, Currency type.
- **Columns:** No., document no., sector, gross fare, commission, KB, net; international (FTT/APT, XU/OT, CVT/CED, YR, YQ, YD, XZ); void or CC, net total, remarks.
- **Order and totals:** Titled sale or refund. Total; then a summary of every column.

### Qatar sales and refunds summary
- **Filters:** From*, To*, Date type*, Supplier, Document type, Stock type, Airline, Currency type.
- **Columns:** Label and amount, in three blocks.
- **Order and totals:** Sale summary and refund summary (fare, commission, APT, FTT, CVT, YQ, others; fare value, tax value, commission, other; net); credit summary (net sale, net refund, CC charges, net total).
