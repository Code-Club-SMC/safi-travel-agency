// The finance reports. Each one only describes its filters and columns; the server works out the figures.
import { LoadError, Loading, Page } from '@/components/Page';
import { useLedger } from '@/hooks/useLedger';
import { choices, currencyType, includeOpening, pick } from '@/reports/columns';
import { ReportPage } from '@/reports/ReportPage';

export const balanceType = { name: 'balanceType', label: 'Balance type', type: 'select', emptyLabel: 'All', options: choices('Opening', 'Activity', 'Closing') };
export const showZero = { name: 'showZero', label: 'Show zero', type: 'tick' };

// Waits for the accounts, and passes the filters that choose one.
export function WithAccounts({ title, children }) {
  const { data, error, refetch } = useLedger();
  if (error) return <Page title={title}><LoadError error={error} retry={refetch} /></Page>;
  if (!data) return <Page title={title}><Loading /></Page>;
  const { accounts } = data;
  return children({
    ...data,
    // `belongs` limits the list, for a report about one kind of account.
    account: (more = {}, belongs = () => true) => ({ name: 'account', label: 'Account', type: 'account', emptyLabel: more.required ? undefined : 'All accounts', accounts: accounts.filter((item) => !item.isControl && belongs(item)), ...more }),
    control: (belongs = () => true) => ({ name: 'control', label: 'Control account', type: 'account', emptyLabel: 'All control accounts', accounts: accounts.filter((item) => item.isControl && belongs(item)) }),
  });
}

export function TrialBalance() {
  const pair = (group, key) => [{ group, label: 'Debit', amount: (row) => row[key].debit }, { group, label: 'Credit', amount: (row) => row[key].credit }];
  const columns = ({ balanceType: only }) => [
    { label: 'Code', text: (row) => row.code, width: 14 },
    { label: 'Account', text: (row) => row.title, width: 40, className: 'min-w-48' },
    ...['Opening', 'Activity', 'Closing'].filter((part) => !only || part === only).flatMap((part) => pair(part, part.toLowerCase())),
  ];
  return (
    <WithAccounts title="Trial balance">
      {({ account, control }) => (
        <ReportPage
          title="Trial balance"
          path="/reports/trial-balance"
          size={100}
          columns={columns}
          filters={[
            account(), control(),
            { name: 'accountType', label: 'Account type', type: 'select', emptyLabel: 'All', options: choices('Control', 'Subsidiary') },
            balanceType,
            { name: 'grossActivity', label: 'Show activity debit/credit', type: 'tick' },
            { name: 'grossClosing', label: 'Show closing debit/credit', type: 'tick' },
            showZero,
          ]}
          empty="No account has a balance or a posting in this period. Tick Show zero to list every account."
        />
      )}
    </WithAccounts>
  );
}

// ---------- Ledgers of one account ----------
function LedgerReport({ title, path, filters, columns }) {
  return (
    <WithAccounts title={title}>
      {({ account }) => <ReportPage title={title} path={path} size={100} filters={[account({ required: true }), ...filters]} columns={columns} empty="Nothing was posted to this account in this period." />}
    </WithAccounts>
  );
}

export const GeneralLedger = () => (
  <LedgerReport title="General ledger" path="/reports/general-ledger" filters={[includeOpening, { name: 'showSummary', label: 'Show summary', type: 'tick' }]} columns={pick('date', 'type', 'branch', 'number', 'description', 'cheque', 'debit', 'credit', 'balance')} />
);
export const GeneralLedgerDetail = () => (
  <LedgerReport title="General ledger detail" path="/reports/general-ledger-detail" filters={[currencyType, showZero]} columns={pick('date', 'branch', 'number', 'cheque', 'pnr', 'ticket', 'passenger', 'description', 'debit', 'credit', 'balance')} />
);
export const LedgerSummary = () => (
  <LedgerReport
    title="Ledger summary"
    path="/reports/ledger-summary"
    filters={[{ name: 'dateType', label: 'Date type', type: 'select', required: true, first: 'Adjustment date', options: choices('Adjustment date', 'Document date') }, currencyType, includeOpening]}
    columns={pick('date', 'branch', 'number', 'reference', 'cheque', 'pnr', 'ticket', 'description', 'debit', 'credit', 'balance')}
  />
);

// ---------- Others ----------
export const ChartOfAccounts = () => (
  <ReportPage
    title="Chart of accounts"
    path="/reports/chart-of-accounts"
    dated={false}
    size={100}
    filters={[{ name: 'type', label: 'Super type', type: 'select', emptyLabel: 'All', options: choices('Assets', 'Liability', 'Capital', 'Income', 'Expense') }, { name: 'activeOnly', label: 'Active', type: 'tick' }]}
    columns={[
      { label: 'Account code', text: (row) => row.code },
      { label: 'Title', text: (row) => row.title, width: 40 },
      { label: 'Type', text: (row) => row.kind },
      { label: 'Nature', text: (row) => row.type },
      { label: 'Active', text: (row) => row.active, width: 10 },
    ]}
    empty="No account matches these filters."
  />
);

export const monthName = new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
export function MonthWiseExpenditure() {
  const isExpense = (account) => account.type === 'Expense';
  const columns = (applied, { months }) => [
    { label: 'No.', text: (row) => row.no, width: 6 },
    { label: 'Account', text: (row) => row.title, width: 34, className: 'min-w-44' },
    ...months.map((month, index) => ({ label: monthName.format(new Date(`${month}-01`)), amount: (row) => row.months[index], width: 12 })),
    { label: 'Over', amount: (row) => row.over, width: 12 },
    { label: 'Total', amount: (row) => row.total },
  ];
  return (
    <WithAccounts title="Month-wise expenditure">
      {({ account, control }) => (
        <ReportPage
          title="Month-wise expenditure"
          path="/reports/month-wise-expenditure"
          size={100}
          filters={[account({}, isExpense), control(isExpense), currencyType, showZero, { name: 'onlyControl', label: 'Only control account', type: 'tick' }]}
          columns={columns}
          empty="No expense was posted in this period."
        />
      )}
    </WithAccounts>
  );
}

export const BranchWiseExpenditure = () => (
  <ReportPage
    title="Branch-wise expenditure summary"
    path="/reports/branch-wise-expenditure"
    size={100}
    filters={[currencyType]}
    columns={[
      { label: 'Expense account', text: (row) => row.title, width: 40 },
      { label: 'Branch', text: (row) => row.branch },
      { label: 'Reference branch', text: (row) => row.otherBranch },
      { label: 'Net amount', amount: (row) => row.amount },
    ]}
    empty="No expense was posted in this period."
  />
);

export function FixedAssets() {
  const blocks = {
    Opening: [{ label: 'Opening', amount: (row) => row.opening }],
    Activity: [{ label: 'Additions', amount: (row) => row.additions }, { label: 'Deletions', amount: (row) => row.deletions }],
    Closing: [{ label: 'Closing', amount: (row) => row.closing }],
  };
  return (
    <WithAccounts title="Fixed assets">
      {({ account, setup }) => (
        <ReportPage
          title="Fixed assets"
          path="/reports/fixed-assets"
          size={100}
          filters={[account({}, (item) => item.path.includes(setup.fixedAssets)), balanceType, currencyType]}
          columns={({ balanceType: only }) => [{ label: 'Account', text: (row) => row.title, width: 40 }, ...Object.entries(blocks).filter(([name]) => !only || name === only).flatMap(([, list]) => list)]}
          empty="No fixed asset has a balance or a posting in this period."
        />
      )}
    </WithAccounts>
  );
}
