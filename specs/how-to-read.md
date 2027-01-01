# Page specifications

What each page must contain, read from the WizPK images. One file per phase. `SCREENS.md` says which images belong to each page.

**How to read them**

- `*` means required. `[list]` means a dropdown. Options are in brackets when the images show them.
- **List** is the table on the page. Every list has a search box, page size, page numbers and an Add button, unless the entry says otherwise. "Actions" are the buttons on each row.
- **Form** is the add and edit form. Add and edit have the same fields. Every delete asks for confirmation.
- "View" is the same form, read-only.
- Money, dates and validation follow `ACCOUNTING.md` and `AGENTS.md`.
- **Ours** marks something the images do not have, or that we do differently, with the reason.

**Not shown in the images.** Each is marked **Check live** in its phase file. Compare it with the live WizPK system in phase 11.

## Every report

- **Filters:** as listed for each report. Filter runs the report and Reset clears it. The branches come from the user's reporting branches.
- **Options:** every report also has Show branch name in header and Show logo, both ticked at first.
- **Heading:** logo, company name, phone, licence number, NTN, IATA number, report title, dates, print date.
- **Buttons:** print, Excel, PDF, unless the entry says otherwise.
- **Our additions:** a document number opens that document. A clear message shows when there is nothing to list. Long reports load in pages, but totals always cover everything.

| Filter | Choices |
|---|---|
| Date type | Invoice date, Adjustment date |
| Currency type | Branch, Company, GOC (group of companies) |
| Sort order | Ascending, Descending |
| Stock type | International, Domestic (the ticket types) |
| Document type | As on the ticket form |
| Invoice type | Sale, Refund. WizPK shows S and R |
| Voucher type | Customer receipt, Customer payment, Supplier receipt, Supplier payment, Journal, and our Expense and Fund transfer |
| Cheque status | Cleared, Processing, In transit, and our Bounced |
| CF from and to dates | An earlier period whose total is added to the final total ("carried forward", inferred) |

**Charge names in columns** (FARE, YQ, PSF and so on) are the charge fields of phase 3. Build the columns from that list, so a new charge field appears in the reports by itself. Some WizPK reports use names that are not in our list yet (SP2, COM2, ACC, SST, PSF HO and others). Each needs its accounts set before use, and an unused one is left out.

## WizPK report faults we must not copy

Seen by comparing its own reports with each other. Our figures follow `ACCOUNTING.md`, so they will differ from WizPK here. Expect this in the phase 11 comparison.

| Report | Fault |
|---|---|
| Trial balance, financial position | Total debits and credits do not match |
| Balance sheet, balance sheet II | The two sides do not match, and the two reports disagree on profit |
| Profit and loss by month | The grand total adds expenses to income instead of subtracting them |
| Customer multi-currency | A refunded ticket is also counted as a sale |
| Customer and supplier account statement | The summary leaves out the supplier's sales |
| Customer receipt and payment summaries | The total is double, because both sides of each voucher are added |
| Customer payment statement | Debit and credit are the wrong way round |
| Customer position by category, position detail by SPO | Balances differ from the customer position reports |
| Overall fortnightly | Figures differ from the airline fortnightly report |
| Daily ticket sales Excel II | Values sit one column away from their headings |
