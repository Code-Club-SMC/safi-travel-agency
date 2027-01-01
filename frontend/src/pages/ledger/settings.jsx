// The settings of the ledger. Each page only describes its own fields.
import { AccountField, AccountPicker } from '@/components/AccountField';
import { DataTable } from '@/components/DataTable';
import { CheckField, SelectField, TextField } from '@/components/Fields';
import { Loading, Section } from '@/components/Page';
import { SettingsPage } from '@/components/SettingsPage';
import { useLedger } from '@/hooks/useLedger';
import { missing } from '@/hooks/useForm';

const isUnder = (account, control) => account.path.includes(control);

// ---------- Account setup ----------
const SETUP = [
  {
    title: 'Control accounts',
    description: 'New customers, suppliers, cash books and banks are opened under these.',
    control: true,
    fields: { customer: ['Customer', 'Assets'], supplier: ['Supplier', 'Liability'], cash: ['Cash account', 'Assets'], bank: ['Bank account', 'Assets'], branchSettlement: ['Branch settlement', 'Assets'], salaryExpenses: ['Salary expenses', 'Expense', 'Salaries are earned through a journal voucher, so an expense receipt cannot use the accounts under this one.'], advances: ['Advances and deposits', 'Assets', 'Charges such as withholding tax can post to accounts under this one.'], otherLiabilities: ['Other liabilities', 'Liability', 'Charges that are owed to someone else than the supplier post to accounts under this one.'] },
  },
  {
    title: 'Accounts the system posts to',
    description: 'The system uses these by itself, so you never have to choose them on a document.',
    fields: { voidCharge: ['Void charge', 'Income', 'What you earn on a void that the airline or the customer asked for.'], selfCancellation: ['Self cancellation', 'Income', 'What you earn on a void that you made yourselves.'], openingEquity: ['Opening balance equity', 'Capital'], profitBroughtForward: ['Profit brought forward', 'Capital'], exchangeDifference: ['Exchange difference', 'Income'], seatBlocks: ['Seat blocks', 'Assets', 'Group seats that are bought but not sold yet.'], discountGiven: ['Discount given', 'Expense', 'Discounts entered on a customer receipt.'], withholdingTax: ['Withholding tax', 'Assets', 'Tax that customers hold back when they pay.'], officerCommission: ['Sales officer commission', 'Expense', 'What sales officers earn on a booking.'] },
  },
  {
    title: 'Report headings',
    description: 'Reports find the accounts they show under these.',
    control: true,
    fields: {
      currentAssets: ['Current assets', 'Assets'], fixedAssets: ['Fixed assets', 'Assets'], accumulatedDepreciation: ['Accumulated depreciation', 'Assets', 'The heading under Fixed assets that holds only depreciation.'], shortTermLiabilities: ['Short-term liabilities', 'Liability'],
      longTermLiabilities: ['Long-term liabilities', 'Liability'], capital: ['Capital', 'Capital'], income: ['Income', 'Income'], expense: ['Expense', 'Expense'],
    },
  },
];
const SETUP_LABELS = Object.fromEntries(SETUP.flatMap((group) => Object.entries(group.fields).map(([key, [label]]) => [key, label])));

export function AccountSetup() {
  const { data: ledger } = useLedger();
  return (
    <SettingsPage
      title="Account setup"
      name="account-setup"
      intro="Which accounts the system uses for each purpose. An account that already has postings cannot be replaced here."
      start={(data) => ({ goLive: data.goLive, ...data.accounts })}
      check={(values) => missing(values, SETUP_LABELS)}
    >
      {({ form, disabled }) => (!ledger ? <Loading /> : (
        <>
          <Section title="Start of the books" description="The first day the agency works in this system. Every opening balance is dated the day before.">
            <TextField form={form} name="goLive" label="Go-live date" type="date" disabled={disabled} className="max-w-sm" hint="Needed before entering opening balances. Changing it later moves all of them, with a reason." />
          </Section>
          {SETUP.map(({ title, description, control = false, fields }) => (
            <Section key={title} title={title} description={description}>
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {Object.entries(fields).map(([key, [label, type, hint]]) => (
                  <AccountField key={key} form={form} name={key} label={label} required hint={hint} disabled={disabled} accounts={ledger.accounts.filter((account) => account.type === type && account.isControl === control)} />
                ))}
              </div>
            </Section>
          ))}
        </>
      ))}
    </SettingsPage>
  );
}

// ---------- Branch settlement ----------
export function BranchSettlement() {
  const { data: ledger } = useLedger();
  const nameOf = (branch) => `account.${branch._id}`; // the same names the server uses in its messages
  return (
    <SettingsPage
      title="Branch settlement"
      name="branch-settlement"
      intro="What branches owe each other is kept in these accounts. The system opens one for each branch and fills it in."
      start={({ branches }) => Object.fromEntries(branches.map((branch) => [nameOf(branch), branch.settlementAccount ?? '']))}
      body={(values) => ({ items: Object.entries(values).filter(([, account]) => account).map(([name, account]) => ({ branch: name.split('.')[1], account })) })}
    >
      {({ form, data, disabled }) => (!ledger ? <Loading /> : (
        <DataTable
          caption="Settlement account of each branch"
          rows={data.branches}
          empty="There are no branches yet."
          columns={[
            { label: 'Branch', value: (branch) => branch.name },
            { label: 'Type', value: () => 'Branch settlement' },
            {
              label: 'Account',
              className: 'min-w-72',
              value: (branch) => (
                <>
                  <AccountPicker aria-label={`Settlement account of ${branch.name}`} aria-invalid={Boolean(form.errors[nameOf(branch)])} disabled={disabled} value={form.values[nameOf(branch)]} onChange={(account) => form.set(nameOf(branch), account)} accounts={ledger.accounts.filter((account) => !account.isControl && isUnder(account, ledger.setup.branchSettlement))} />
                  {form.errors[nameOf(branch)] && <p className="mt-1 text-sm text-destructive">{form.errors[nameOf(branch)]}</p>}
                </>
              ),
            },
          ]}
        />
      ))}
    </SettingsPage>
  );
}

// ---------- Numbering scheme ----------
const SCHEMES = [{ value: 'Serial', label: 'Serial, like 000001' }, { value: 'Date wise', label: 'Date wise, like 20270715-0001' }, { value: 'Month wise', label: 'Month wise, like 202707-0001' }];
const PREFIXES = {
  invoicePrefix: 'Invoice prefix', refundPrefix: 'Refund invoice prefix', openingRefundPrefix: 'Opening refund invoice prefix',
  debitMemoPrefix: 'Debit memo prefix', creditMemoPrefix: 'Credit memo prefix', fundTransferPrefix: 'Fund transfer prefix',
};
export function NumberingScheme() {
  return (
    <SettingsPage
      title="Numbering scheme"
      name="numbering-scheme"
      intro="How new documents are numbered. Documents already saved keep their number. Each kind of document needs its own prefix."
      start={({ version: _version, ...data }) => ({ ...data, decimals: String(data.decimals) })}
      check={(values) => missing(values, PREFIXES)}
      body={(values) => ({ ...values, decimals: Number(values.decimals) })}
    >
      {({ form, disabled }) => {
        const prefix = (name) => <TextField form={form} name={name} label={PREFIXES[name]} required maxLength={6} disabled={disabled} />;
        return (
          <>
            <Section title="Invoices">
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                <SelectField form={form} name="invoiceScheme" label="Invoice scheme" required options={SCHEMES} disabled={disabled} />
                {prefix('invoicePrefix')}{prefix('refundPrefix')}{prefix('openingRefundPrefix')}
              </div>
            </Section>
            <Section title="Vouchers">
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                <SelectField form={form} name="voucherScheme" label="Voucher scheme" required options={SCHEMES} disabled={disabled} />
                {prefix('debitMemoPrefix')}{prefix('creditMemoPrefix')}{prefix('fundTransferPrefix')}
              </div>
            </Section>
            <Section title="Amounts">
              <SelectField form={form} name="decimals" label="Decimal precision" required disabled={disabled} className="max-w-sm" options={['0', '1', '2'].map((value) => ({ value, label: value }))} hint="Digits after the point on whole amounts. Paisa always show when there are any." />
            </Section>
          </>
        );
      }}
    </SettingsPage>
  );
}

// ---------- Date lock ----------
const LOCKS = { invoices: 'Apply lock on invoices', refunds: 'Apply lock on refund invoices', active: 'Apply lock on vouchers, receipts and opening balances' };
const isLocking = (values) => Object.keys(LOCKS).some((name) => values[name]);
export const DateLock = () => (
  <SettingsPage
    title="Date lock"
    name="date-lock"
    intro="Nothing that is ticked below can be posted, corrected or cancelled on a locked date. A later correction is posted with the date of the day it is made."
    start={({ from, to, active, invoices, refunds }) => ({ from, to, active, invoices, refunds })}
    needsReason={isLocking}
    check={(values) => ({
      ...(isLocking(values) && missing(values, { from: 'Date lock start', to: 'Date lock end' })),
      ...(values.from && values.to && values.from > values.to && { to: 'The end must be the same as or after the start.' }),
    })}
  >
    {({ form, disabled }) => (
      <div className="grid max-w-3xl gap-5 sm:grid-cols-2">
        <TextField form={form} name="from" label="Date lock start" type="date" disabled={disabled} />
        <TextField form={form} name="to" label="Date lock end" type="date" disabled={disabled} />
        {Object.entries(LOCKS).map(([name, label]) => <CheckField key={name} label={label} checked={form.values[name]} onChange={(on) => form.set(name, on)} disabled={disabled} className="sm:col-span-2" />)}
      </div>
    )}
  </SettingsPage>
);

// ---------- Our bank details below a customer's statement ----------
export const StatementFooter = () => (
  <SettingsPage
    title="Customer account statement footer"
    name="statement-footer"
    intro="Our bank details, printed below each customer account statement so that customers know where to pay."
    start={({ bank, title, number, active }) => ({ bank, title, number, active })}
    check={(values) => (values.active ? missing(values, { bank: 'Bank', title: 'Account title', number: 'Account no.' }) : {})}
  >
    {({ form, disabled }) => (
      <div className="grid max-w-3xl gap-5 sm:grid-cols-2">
        <TextField form={form} name="bank" label="Bank" required={form.values.active} maxLength={100} disabled={disabled} />
        <TextField form={form} name="title" label="Account title" required={form.values.active} maxLength={100} disabled={disabled} />
        <TextField form={form} name="number" label="Account no." required={form.values.active} maxLength={50} disabled={disabled} />
        <CheckField label="Show footer" checked={form.values.active} onChange={(on) => form.set('active', on)} disabled={disabled} className="self-end" />
      </div>
    )}
  </SettingsPage>
);

// ---------- Financial report setup ----------
export const FinancialReportSetup = () => (
  <SettingsPage
    title="Financial report setup"
    name="financial-report-setup"
    intro="Which top headings the trial balance shows. A hidden heading still counts in the totals, and the report says so."
    start={({ headings, hidden }) => ({ shown: headings.filter((heading) => !hidden.includes(heading)) })}
    body={({ shown }) => ({ hidden: ['Assets', 'Liability', 'Capital', 'Income', 'Expense'].filter((heading) => !shown.includes(heading)) })}
  >
    {({ form, data, disabled }) => (
      <DataTable
        caption="Top headings"
        rows={data.headings}
        rowKey={(heading) => heading}
        columns={[
          { label: 'Heading', value: (heading) => heading },
          { label: 'Active', className: 'py-0', value: (heading) => <CheckField label={<span className="sr-only">Show {heading}</span>} checked={form.values.shown.includes(heading)} disabled={disabled} onChange={(on) => form.set('shown', on ? [...form.values.shown, heading] : form.values.shown.filter((item) => item !== heading))} /> },
        ]}
      />
    )}
  </SettingsPage>
);
