// The financial statements. The server works out the figures; section 10 of ACCOUNTING.md has the rules.
import { Link } from 'react-router';
import { today } from '@/lib/format';
import { choices, currencyType } from '@/reports/columns';
import { balanceType, monthName, showZero } from '@/reports/finance';
import { dateType } from '@/reports/parties';
import { ReportPage } from '@/reports/ReportPage';

const asAt = () => ({ name: 'to', label: 'As at date', type: 'date', required: true, first: today() });
const allAccounts = { ...showZero, first: true };
const code = { label: 'Account code', text: (row) => row.code, width: 14, className: 'w-36' };
const description = { label: 'Account description', text: (row) => row.title, width: 46, className: 'min-w-48' };
const amount = { label: 'Amount', amount: (row) => row.amount, zero: true };

export const IncomeStatement = () => (
  <ReportPage title="Income statement" path="/reports/income-statement" filters={[dateType]} columns={[code, description, amount]} empty="Nothing was posted here in this period." />
);

export const BalanceSheet = () => (
  <ReportPage title="Balance sheet" path="/reports/balance-sheet" dated={false} filters={[asAt(), allAccounts]} columns={[code, description, amount]} empty="No account here has a balance on this date." />
);

export const BalanceSheetSummary = () => (
  <ReportPage title="Balance sheet II" path="/reports/balance-sheet-ii" dated={false} filters={[asAt()]} columns={[{ label: 'Heading', text: (row) => row.title, width: 46 }, amount]} empty="Nothing was posted before this date." />
);

export const ProfitByMonth = () => (
  <ReportPage
    title="Profit and loss by month"
    path="/reports/profit-loss-by-month"
    size={100}
    filters={[dateType, currencyType, showZero, { name: 'onlyExpense', label: 'Only expense account', type: 'tick' }, { name: 'onlyIncome', label: 'Only income account', type: 'tick' }]}
    columns={(applied, { months }) => [
      { label: 'No.', text: (row) => row.no, width: 6 },
      { label: 'Account code', text: (row) => row.code, width: 13 },
      { label: 'Account name', text: (row) => row.title, width: 34, className: 'min-w-44' },
      ...months.map((month, index) => ({ label: monthName.format(new Date(`${month}-01`)), amount: (row) => row.months[index], width: 12 })),
      { label: `Over ${monthName.format(new Date(`${months.at(-1)}-01`))}`, amount: (row) => row.over, width: 12 },
      { label: 'Total', amount: (row) => row.total },
    ]}
    empty="No income or expense was posted in this period."
  />
);

export const FinancialPosition = () => (
  <ReportPage
    title="Financial position"
    path="/reports/financial-position"
    size={100}
    filters={[{ name: 'accountType', label: 'Financial accounts', type: 'select', emptyLabel: 'All', options: choices('Assets', 'Liability', 'Capital', 'Income', 'Expense') }, balanceType, allAccounts]}
    columns={({ balanceType: only }) => [
      code, { ...description, label: 'Account name' },
      ...['Opening', 'Activity', 'Closing'].filter((part) => !only || part === only).flatMap((part) => ['Debit', 'Credit'].map((side) => ({ group: part, label: side, amount: (row) => row[part.toLowerCase()][side.toLowerCase()] }))),
    ]}
    empty="No account has a balance or a posting in this period."
  />
);

export const CashInOut = () => (
  <ReportPage
    title="Cash in and out"
    path="/reports/cash-in-out"
    filters={[]}
    columns={({ from, to }) => [
      code,
      { ...description, label: 'Cash or bank account', view: (row) => <Link to={`/reports/cash-bank-book?${new URLSearchParams({ account: row._id, from, to })}`} className="text-primary underline-offset-4 hover:underline">{row.title}</Link> },
      { label: 'Opening', amount: (row) => row.opening }, { label: 'Cash in', amount: (row) => row.cashIn }, { label: 'Cash out', amount: (row) => row.cashOut },
      { label: 'Transfers', amount: (row) => row.transfers }, { label: 'Other', amount: (row) => row.other }, { label: 'Closing', amount: (row) => row.closing },
    ]}
    empty="No cash or bank account has a balance or a posting in this period."
  />
);
