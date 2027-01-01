// The small lists of the ledger. Each page only describes its columns and its form.
import { useQuery } from '@tanstack/react-query';
import { LockKeyhole, LockKeyholeOpen, Split } from 'lucide-react';
import { useState } from 'react';
import { AccountName } from '@/components/AccountField';
import { LoadError, Loading, Page } from '@/components/Page';
import { RecordPage } from '@/components/RecordPage';
import { Button } from '@/components/ui/button';
import { ClosePeriod, SplitPeriod } from '@/pages/ledger/ClosePeriod';
import { useLedger, useMoney } from '@/hooks/useLedger';
import { useCan, useMe } from '@/hooks/useMe';
import { api } from '@/lib/api';
import { formatDate, today } from '@/lib/format';
import { rateText } from '@/lib/money';

const start = { name: 'startDate', label: 'Start date', type: 'date', required: true };
const end = { name: 'endDate', label: 'End date', type: 'date', required: true, check: (date, { startDate }) => date < startDate && 'The end date must be the same as or after the start date.' };
const startColumn = { label: 'Start date', value: (row) => formatDate(row.startDate) };
const endColumn = { label: 'End date', value: (row) => formatDate(row.endDate) };
const description = { name: 'description', label: 'Description', multiline: true, className: 'sm:col-span-2' };
const yes = (value) => (value ? 'Yes' : 'No');

// Waits for the accounts and currencies that a form chooses from.
function WithLedger({ title, children }) {
  const { data, error, refetch } = useLedger();
  if (error) return <Page title={title}><LoadError error={error} retry={refetch} /></Page>;
  if (!data) return <Page title={title}><Loading /></Page>;
  return children(data);
}

export function CalendarPeriods() {
  const can = useCan();
  const [chosen, setChosen] = useState(null); // { period, action }
  const [open, setOpen] = useState(false);
  const isCurrent = (row) => row.startDate <= today() && row.endDate >= today();
  const ask = (period, action) => { setChosen({ period, action, turn: (chosen?.turn ?? 0) + 1 }); setOpen(true); };
  const button = (period, action, label, Icon) => <Button variant="ghost" size="icon-sm" aria-label={`${label} ${period.name}`} title={label} onClick={() => ask(period, action)}><Icon className="text-primary" /></Button>;
  const dialog = { period: chosen?.period, open, onClose: () => setOpen(false) };
  const list = ({ nextPeriod }) => (
    <RecordPage
      name="calendar-periods"
      title="Calendar periods"
      what="calendar period"
      intro="The accounting years, or their months. Nothing can be posted on a date without a period, or in a closed one. Close a period when it is over and its balance sheet is right."
      note="To close or reopen a period, use the lock in the list."
      more={(row) => (
        <>
          {row.closed && can('calendar-periods:unlock') && button(row, 'reopen', 'Reopen', LockKeyholeOpen)}
          {!row.closed && can('calendar-periods:lock') && button(row, 'close', 'Close', LockKeyhole)}
          {!row.closed && can('calendar-periods:update') && row.startDate.slice(0, 7) !== row.endDate.slice(0, 7) && button(row, 'split', 'Split into months', Split)}
        </>
      )}
      nameOf={(row) => row.name}
      columns={[
        { label: 'Calendar period', value: (row) => row.name },
        { label: 'Description', value: (row) => row.description },
        startColumn,
        endColumn,
        { label: 'Status', value: (row) => [isCurrent(row) && 'Current', row.closed ? 'Closed' : 'Open'].filter(Boolean).join(', ') },
      ]}
      fields={[
        { name: 'name', label: 'Calendar period', required: true, first: nextPeriod.name, hint: 'For example 2027-28' },
        { name: 'closed', label: 'Closed', type: 'tick', disabled: true },
        { ...start, first: nextPeriod.startDate }, { ...end, first: nextPeriod.endDate }, description,
      ]}
      empty="There are no calendar periods yet. Add one before posting anything."
    />
  );
  return (
    <>
      <WithLedger title="Calendar periods">{list}</WithLedger>
      {chosen?.action === 'split' ? <SplitPeriod {...dialog} /> : <ClosePeriod key={chosen?.turn} {...dialog} />}
    </>
  );
}

export function PeriodClosing() {
  return (
    <WithLedger title="Period closing">
      {({ accounts }) => (
        <RecordPage
          name="period-closing"
          title="Period closing"
          what="period closing"
          intro="Closes one account for a range of dates, while the other accounts stay open."
          note="Changing or deleting a closing opens the dates again, so it needs a reason."
          needsReason
          nameOf={(row) => row.title}
          columns={[{ label: 'Title', value: (row) => row.title }, { label: 'Subsidiary account', value: (row) => row.account && <AccountName account={row.account} /> }, { label: 'Start', value: startColumn.value }, { label: 'End', value: endColumn.value }]}
          fields={[{ name: 'account', label: 'Subsidiary account', type: 'account', required: true, accounts: accounts.filter((account) => !account.isControl) }, { name: 'title', label: 'Period title', required: true }, start, end]}
          empty="No account is closed for any period."
        />
      )}
    </WithLedger>
  );
}

export const BudgetPeriods = () => (
  <RecordPage
    name="budget-periods"
    title="Budget periods"
    what="budget period"
    intro="The periods that budgets are set for. Enter the budget amounts on each subsidiary account."
    nameOf={(row) => row.name}
    columns={[{ label: 'Budget period', value: (row) => row.name }, startColumn, endColumn, { label: 'Fiscal year', value: (row) => yes(row.fiscalYear) }]}
    fields={[{ name: 'name', label: 'Budget period', required: true }, { name: 'fiscalYear', label: 'Fiscal year', type: 'tick' }, start, end]}
    empty="There are no budget periods yet."
  />
);

export const Currencies = () => (
  <RecordPage
    name="currencies"
    title="Currencies"
    what="currency"
    intro="Only active currencies can be used on accounts and exchange rates."
    nameOf={(row) => row.name}
    columns={[
      { label: 'Currency name', value: (row) => row.name },
      { label: 'Code', value: (row) => row.code },
      { label: 'Symbol', value: (row) => row.symbol },
      { label: 'Precision', value: (row) => row.precision },
      { label: 'Effective date', value: (row) => formatDate(row.effectiveDate) },
      { label: 'Active', value: (row) => yes(row.active) },
    ]}
    fields={[
      { name: 'name', label: 'Name', required: true },
      { name: 'code', label: 'Code', required: true, maxLength: 3, fixed: true, hint: 'Three letters, like PKR. Fixed after saving.' },
      { name: 'symbol', label: 'Symbol', required: true, maxLength: 10 },
      { name: 'precision', label: 'Precision', required: true, type: 'whole', first: 2, hint: 'Digits after the point, from 0 to 3', check: (digits) => Number(digits) > 3 && 'Enter 0, 1, 2 or 3.' },
      { name: 'decimalSeparator', label: 'Decimal separator', maxLength: 1, first: '.' },
      { name: 'thousandSeparator', label: 'Thousand separator', maxLength: 1, first: ',' },
      { name: 'effectiveDate', label: 'Effective date', type: 'date', required: true, first: today() },
      { name: 'active', label: 'Activate currency', type: 'tick', first: true },
      description,
    ]}
    empty="There are no currencies yet."
  />
);

export function ExchangeRates() {
  return (
    <WithLedger title="Currency exchange rates">
      {({ currencies, currency }) => {
        const options = currencies.map((item) => ({ value: item.code, label: `${item.code}, ${item.name}` }));
        return (
          <RecordPage
            name="exchange-rates"
            title="Currency exchange rates"
            what="exchange rate"
            intro="Documents use the newest rate that had started on their date, so a new rate never changes old ones."
            note={`The factor is what 1 unit of the first currency is worth in the second one. For 1 USD = 278.50 ${currency}, choose USD, then ${currency}, and enter 278.50.`}
            nameOf={(row) => `${row.from} to ${row.to}`}
            columns={[
              { label: 'From currency', value: (row) => row.from },
              { label: 'To currency', value: (row) => row.to },
              { label: 'Factor', className: 'text-right', value: (row) => rateText(row.rate) },
              { label: 'Starts on', value: (row) => formatDate(row.startDate) },
              { label: 'Created date', value: (row) => formatDate(row.createdAt.slice(0, 10)) },
            ]}
            fields={[
              { name: 'from', label: 'From currency', type: 'select', required: true, options },
              { name: 'to', label: 'To currency', type: 'select', required: true, options, first: currency, check: (to, { from }) => to === from && 'Choose a different currency from the first one.' },
              { name: 'rate', label: 'Factor', type: 'rate', required: true },
              { name: 'startDate', label: 'Starts on', type: 'date', required: true, first: today() },
            ]}
            empty="There are no exchange rates yet. Add one before using a foreign currency."
          />
        );
      }}
    </WithLedger>
  );
}

export const CostCentres = () => (
  <RecordPage
    name="cost-centres"
    title="Cost centres"
    what="cost centre"
    nameOf={(row) => row.title}
    columns={[{ label: 'Code', value: (row) => row.code }, { label: 'Name', value: (row) => row.title }, { label: 'Description', value: (row) => row.description }]}
    fields={[{ name: 'code', label: 'Code', required: true, maxLength: 20 }, { name: 'title', label: 'Title', required: true }, description]}
    empty="There are no cost centres yet."
  />
);

const KINDS = ['Credit note', 'Debit note', 'Journal', 'Payment', 'Receipt'].map((kind) => ({ value: kind, label: kind }));
export const VoucherTypes = () => (
  <RecordPage
    name="voucher-types"
    title="Voucher types"
    what="voucher type"
    intro="The prefix starts the number of each voucher. Vouchers already saved keep their number."
    nameOf={(row) => row.title}
    columns={[{ label: 'Name', value: (row) => row.title }, { label: 'Prefix', value: (row) => row.prefix }, { label: 'Type', value: (row) => row.kind }, { label: 'Ticket', value: (row) => yes(row.ticket) }]}
    fields={[
      { name: 'title', label: 'Title', required: true },
      { name: 'prefix', label: 'Prefix', required: true, maxLength: 6, hint: 'Letters only, such as JV', check: (prefix) => !/^[a-z]+$/i.test(prefix.trim()) && 'Use letters only, such as JV.' },
      { name: 'kind', label: 'Voucher type', type: 'select', required: true, options: KINDS },
      { name: 'ticket', label: 'Ticket', type: 'tick' },
    ]}
    empty="There are no voucher types yet."
  />
);

const typePrefix = { name: 'prefix', label: 'Prefix', required: true, maxLength: 6, hint: 'Letters only, such as BR', check: (prefix) => !/^[a-z]+$/i.test(prefix.trim()) && 'Use letters only, such as BR.' };
export const AllocationVoucherTypes = () => (
  <RecordPage
    name="allocation-voucher-types"
    title="Allocation voucher types"
    what="allocation voucher type"
    intro="The voucher types of receipts and payments. Each is for cash or for bank accounts."
    nameOf={(row) => row.title}
    columns={[{ label: 'Name', value: (row) => row.title }, { label: 'Prefix', value: (row) => row.prefix }, { label: 'Allocation type', value: (row) => row.kind }, { label: 'Is bank voucher', value: (row) => yes(row.bank) }]}
    fields={[
      { name: 'kind', label: 'Allocation type', type: 'select', required: true, options: ['Payment', 'Receipt'].map((kind) => ({ value: kind, label: kind })) },
      { name: 'title', label: 'Title', required: true },
      typePrefix,
      { name: 'bank', label: 'Is bank voucher', type: 'tick' },
    ]}
    empty="There are no allocation voucher types yet."
  />
);

const isBankAccount = ({ setup }) => (account) => !account.isControl && account.path.includes(setup.bank);
export const ChequeBooks = () => (
  <WithLedger title="Cheque books">
    {(ledger) => (
      <RecordPage
        name="cheque-books"
        title="Cheque books"
        what="cheque book"
        intro="The numbers of our own cheques. A payment by cheque takes its number from the current book of the bank account, and each number can be used once."
        nameOf={(row) => `${row.from} to ${row.to}`}
        columns={[
          { label: 'Date', value: (row) => formatDate(row.date) },
          { label: 'Account name', value: (row) => row.account && <AccountName account={row.account} /> },
          { label: 'From', value: (row) => row.from },
          { label: 'To', value: (row) => row.to },
          { label: 'Current cheque book', value: (row) => yes(row.current) },
        ]}
        fields={[
          { name: 'date', label: 'Date', type: 'date', first: today() },
          { name: 'account', label: 'Subsidiary account', type: 'account', required: true, accounts: ledger.accounts.filter(isBankAccount(ledger)) },
          { name: 'from', label: 'From', required: true, maxLength: 15, inputMode: 'numeric', hint: 'The number on the first cheque' },
          { name: 'to', label: 'To', required: true, maxLength: 15, inputMode: 'numeric', hint: 'The number on the last cheque' },
          { name: 'current', label: 'Current cheque book', type: 'tick', first: true },
        ]}
        empty="There are no cheque books yet. Add one before writing a cheque."
      />
    )}
  </WithLedger>
);

export function OpeningCheques() {
  const money = useMoney();
  const { data: me } = useMe();
  const parties = useQuery({ queryKey: ['party-options'], queryFn: () => api('/reports/party-options') });
  const title = 'Cheques from before go-live';
  if (parties.error) return <Page title={title}><LoadError error={parties.error} retry={parties.refetch} /></Page>;
  if (!parties.data) return <Page title={title}><Loading /></Page>;
  const { customers, suppliers } = parties.data;
  const branches = me.branches.filter((branch) => branch.active);
  return (
    <WithLedger title={title}>
      {(ledger) => (
        <RecordPage
          name="opening-cheques"
          title={title}
          what="cheque"
          intro="Cheques that the bank had not cleared on the day we went live. The opening balance of the bank already counts them, so adding one here posts nothing. They appear in the bank reconciliation until they are cleared."
          note="Mark it as Bounced only when the bank returned it. What it paid is then owed again from that day."
          nameOf={(row) => row.number}
          columns={[
            { label: 'Cheque date', value: (row) => formatDate(row.date) },
            { label: 'Cheque number', value: (row) => row.number },
            { label: 'Customer or supplier', value: (row) => row.party?.name },
            { label: 'Bank account', value: (row) => row.account && <AccountName account={row.account} /> },
            { label: 'Direction', value: (row) => (row.out ? 'We paid' : 'We received') },
            { label: 'Amount', className: 'text-right', value: (row) => money(row.amount) },
            { label: 'Status', value: (row) => [row.status, formatDate(row.statusDate)].filter(Boolean).join(' on ') },
          ]}
          fields={[
            { name: 'branch', label: 'Branch', type: 'select', required: true, first: me.branch, options: branches.map((branch) => ({ value: branch._id, label: branch.name })) },
            { name: 'account', label: 'Bank account', type: 'account', required: true, accounts: ledger.accounts.filter(isBankAccount(ledger)) },
            { name: 'party', label: 'Customer or supplier', type: 'search', required: true, options: [...customers, ...suppliers].map(({ _id, code, name }) => ({ _id, code, title: name })) },
            { name: 'out', label: 'We wrote this cheque', type: 'tick' },
            { name: 'number', label: 'Cheque number', required: true, maxLength: 50 },
            { name: 'date', label: 'Cheque date', type: 'date', required: true },
            { name: 'amount', label: 'Amount', type: 'amount', required: true },
            { name: 'status', label: 'Cheque status', type: 'select', required: true, first: 'Processing', options: ['Processing', 'In transit', 'Cleared', 'Bounced'].map((status) => ({ value: status, label: status })) },
            { name: 'statusDate', label: 'Cleared or bounced on', type: 'date', hint: 'The date on the bank statement' },
            description,
          ]}
          empty="There are no cheques from before go-live."
        />
      )}
    </WithLedger>
  );
}

export function ControlAccounts() {
  return (
    <WithLedger title="Control accounts">
      {({ accounts }) => {
        const controls = accounts.filter((account) => account.isControl);
        return (
          <RecordPage
            name="control-accounts"
            title="Control accounts"
            what="control account"
            intro="The headings of the chart of accounts. A control account only adds up the accounts under it, and nothing is posted to it."
            note="The account type comes from the parent account."
            nameOf={(row) => row.title}
            columns={[
              { label: 'Account code', value: (row) => row.code },
              { label: 'Title', value: (row) => <span style={{ paddingLeft: `${row.path.length}rem` }}>{row.title}</span> },
              { label: 'Parent account', value: (row) => row.parent && <AccountName account={row.parent} /> },
              { label: 'Account type', value: (row) => row.type },
            ]}
            fields={[
              { name: 'parent', label: 'Parent account', type: 'account', required: true, fixed: true, accounts: controls, hint: 'Fixed after saving.' },
              { name: 'code', label: 'Code', required: true, maxLength: 10, inputMode: 'numeric', hint: '10 digits that start like the parent and end in six zeros, such as 5340000000', check: (code) => !/^\d{4}0{6}$/.test(code.trim()) && 'Enter 4 digits followed by six zeros, such as 5340000000.' },
              { name: 'title', label: 'Title', required: true, className: 'sm:col-span-2' },
            ]}
            empty="There are no control accounts yet."
          />
        );
      }}
    </WithLedger>
  );
}
