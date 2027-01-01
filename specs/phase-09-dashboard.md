# Phase 9: Dashboard and financial statements

## Pages

### Dashboard
- **Counts:** users, tour invoices, refund tour invoices, customer receipts, customer payments, supplier receipts, supplier payments, journal vouchers.
- **Charts by month, last seven months:** cash in and out; receivable and payable.
- **Totals:** sale (receivable, payable) and refund (receivable, payable).
- **Top five:** customers, suppliers and airlines, each with an amount. The airline shows its code.
- **Ours:** each figure opens the list or report behind it, and shows only what the user has rights to. The period of the figures is printed at the top. Each chart can be shown as a table.

### Closing (ours, on the calendar periods page)
- **Close:** profit, assets, liabilities and capital at the end date; what stops it; what to look at first, with links and one tick.
- **Reopen:** reason*. **Split into months:** for an open period longer than one month.

## Reports

### Income statement
- **Filters:** From*, To*, Date type*.
- **Columns:** Account code and description, amount.
- **Order and totals:** Generating revenue (sales, less cost of sales) with its total; expenses with their total; total profit and loss.

### Profit and loss by month
- **Filters:** From*, To*, Date type*, Currency type.
- **Options:** Show zero, Only expense account, Only income account.
- **Columns:** No., account code, account name, one column per month (12), over, total.
- **Order and totals:** Income with its total; expenses with their total; grand total.
- **Ours:** The grand total is income less expenses.

### Balance sheet
- **Filters:** As at date* (WizPK labels it From).
- **Options:** Show zero.
- **Columns:** Account code and description, amount.
- **Order and totals:** Assets, liabilities and capital, each by group with totals. Capital includes net income. Total liabilities and capital.
- **Ours:** The two sides must match, or the report shows an error.

### Balance sheet II
- **Filters:** As at date*.
- **Columns:** Heading, amount, in two sides.
- **Order and totals:** Capital (retained earnings, owner investment, profit to date, total), liabilities (current, non-current, total), total of both. Assets (current, fixed, total).
- **Ours:** The two sides must match, or the report shows an error.

### Financial position
- **Filters:** From*, To*, Financial accounts, Balance type.
- **Options:** Show zero.
- **Columns:** Account (code, name); opening, activity and closing, each debit and credit.
- **Order and totals:** Grouped by top heading, with control accounts in bold. Total and net for each group; grand total and grand net.

### Cash in and out (ours)
- **Filters:** From*, To*.
- **Columns:** Account code, cash or bank account, opening, cash in, cash out, transfers, other, closing.
- **Order and totals:** By account code, with a total. Each account opens its cash and bank book.
- **Why:** WizPK has no report behind its chart of cash in and out.
