// Charge fields, and the pages that say which one plays which part. Each page only describes its own fields.
import { AccountPicker } from '@/components/AccountField';
import { DataTable } from '@/components/DataTable';
import { CheckField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { RecordPage } from '@/components/RecordPage';
import { SettingsPage } from '@/components/SettingsPage';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useMoney } from '@/hooks/useLedger';
import { useCharges } from '@/hooks/useLists';
import { VENDORS } from '@/lib/services';

const yes = (value) => (value ? 'Yes' : 'No');
const EFFECTS = [{ value: 'adds', label: 'Adds to the total' }, { value: 'less', label: 'Takes away from the total' }];
const effectOf = (value) => EFFECTS.find((effect) => effect.value === value)?.label ?? 'Not used';

export const ChargeFields = () => (
  <RecordPage
    name="charge-fields"
    title="Charge fields"
    what="charge field"
    nameOf={(row) => row.name}
    intro="The charges that a booking can have, such as the fare. A new one shows on the booking form once you set its accounts and tick it on the Service templates page."
    note="The service, the two sides and the refund setting are fixed after saving, because bookings depend on them."
    empty="No charge field matches."
    columns={[
      { label: 'Service', value: (row) => row.service },
      { label: 'Short name', value: (row) => row.name },
      { label: 'Description', value: (row) => row.description },
      { label: 'Customer side', value: (row) => effectOf(row.customer) },
      { label: 'Supplier side', value: (row) => effectOf(row.supplier) },
      { label: 'Refunds only', value: (row) => yes(row.refundOnly) },
      { label: 'Status', value: (row) => (row.active ? 'Active' : 'Not active') },
    ]}
    fields={[
      { name: 'service', label: 'Service', type: 'select', required: true, fixed: true, options: VENDORS.map(({ service }) => ({ value: service, label: service })) },
      { name: 'name', label: 'Short name', required: true, maxLength: 20, hint: 'Shown on forms and reports, such as FARE' },
      { name: 'description', label: 'Description', className: 'sm:col-span-2' },
      { name: 'customer', label: 'Customer side', type: 'select', fixed: true, options: EFFECTS, emptyLabel: 'Not used' },
      { name: 'supplier', label: 'Supplier side', type: 'select', fixed: true, options: EFFECTS, emptyLabel: 'Not used' },
      { name: 'salesTax', label: 'Sales tax report', type: 'select', className: 'sm:col-span-2', options: ['GST', 'SST'].map((value) => ({ value, label: value })), emptyLabel: 'None', hint: 'Choose this only for a charge that is a sales tax. The report then lists it.' },
      { name: 'refundOnly', label: 'For refunds only', type: 'tick', fixed: true },
      { name: 'active', label: 'Active', type: 'tick', first: true },
    ]}
  />
);

export function CityTaxes() {
  const { data, error, refetch } = useCharges();
  const money = useMoney();
  if (error) return <Page title="City taxes"><LoadError error={error} retry={refetch} /></Page>;
  if (!data) return <Page title="City taxes"><Loading /></Page>;
  const account = { type: 'account', accounts: data.accounts, emptyLabel: 'Same account as the fare' };
  return (
    <RecordPage
      name="city-taxes"
      title="City taxes"
      what="city tax"
      nameOf={(row) => row.name}
      intro="Taxes that staff can add to a ticket. The amount is what a ticket starts with, for the customer and for the supplier. Staff can change it."
      needsReason
      empty="There are no city taxes yet."
      columns={[{ label: 'Code', value: (row) => row.code }, { label: 'Name', value: (row) => row.name }, { label: 'Amount', className: 'text-right', value: (row) => money(row.amount) }]}
      fields={[
        { name: 'code', label: 'Code', required: true, maxLength: 20 },
        { name: 'name', label: 'Name', required: true, maxLength: 100 },
        { name: 'amount', label: 'Amount', type: 'amount', required: true, className: 'sm:col-span-2' },
        { name: 'customerCredit', label: 'Receivable ledger, credit', hint: 'The debit is always $CUSTOMER.', ...account },
        { name: 'supplierDebit', label: 'Payable ledger, debit', hint: 'The credit is always $SUPPLIER.', ...account },
      ]}
    />
  );
}

const Problem = ({ text }) => text && <p className="mt-1 text-sm text-destructive">{text}</p>;

export const FixedChargeFields = () => (
  <SettingsPage
    title="Fixed charge fields"
    name="fixed-charge-fields"
    intro="Which charge plays each part that the system works with. Percentages are worked out from the main charge, and the airline withholding tax from the commission."
    start={({ slots }) => Object.fromEntries(slots.map((slot) => [slot.key, slot.field]))}
  >
    {({ form, data, disabled }) => (
      <DataTable
        caption="Fixed charge fields"
        rows={data.slots}
        rowKey={(slot) => slot.key}
        columns={[
          { label: 'Charge fields', value: (slot) => slot.label },
          {
            label: 'Available charge fields',
            className: 'min-w-64',
            value: ({ key, label, options }) => (
              <>
                <Select value={form.values[key]} onValueChange={(value) => form.set(key, value)} disabled={disabled}>
                  <SelectTrigger className="w-full max-w-sm" aria-label={label} aria-invalid={Boolean(form.errors[key])}><SelectValue placeholder="Choose from the list" /></SelectTrigger>
                  <SelectContent position="popper">{options.map((option) => <SelectItem key={option._id} value={option._id}>{option.name}{option.description && `, ${option.description}`}</SelectItem>)}</SelectContent>
                </Select>
                <Problem text={form.errors[key]} />
              </>
            ),
          },
        ]}
      />
    )}
  </SettingsPage>
);

export function OtherPayable() {
  const { data: charges } = useCharges();
  const nameOf = (field) => `account.${field._id}`; // the same names the server uses in its messages
  return (
    <SettingsPage
      title="Other payable charge fields"
      name="other-payable-charge-fields"
      intro="Tick a charge that the agency owes to someone else than the supplier, such as a tax office. It is then left out of the supplier's total and owed to the account you choose."
      start={({ fields }) => ({ ticked: fields.filter((field) => field.payable).map((field) => field._id), ...Object.fromEntries(fields.map((field) => [nameOf(field), field.payable ?? ''])) })}
      check={({ ticked, ...values }) => Object.fromEntries(ticked.filter((field) => !values[`account.${field}`]).map((field) => [`account.${field}`, 'Choose the account that is owed.']))}
      body={({ ticked, ...values }) => ({ items: Object.entries(values).map(([name, account]) => [name.split('.')[1], account]).map(([field, account]) => ({ field, account: ticked.includes(field) ? account : '' })) })}
    >
      {({ form, data, disabled }) => (!charges ? <Loading /> : (
        <DataTable
          caption="Other payable charge fields"
          rows={data.fields}
          columns={[
            { label: 'Service', value: (field) => field.service },
            { label: 'Charge field', value: (field) => field.name },
            { label: 'Description', value: (field) => field.description },
            {
              label: 'Other payable',
              className: 'py-0',
              value: ({ _id, name, possible }) => {
                const { ticked } = form.values;
                return <CheckField label={<span className="sr-only">{name} is other payable</span>} checked={ticked.includes(_id)} disabled={disabled || !possible} onChange={(on) => form.set('ticked', on ? [...ticked, _id] : ticked.filter((item) => item !== _id))} />;
              },
            },
            {
              label: 'Owed to',
              className: 'min-w-72',
              value: (field) => {
                if (!field.possible) return <span className="text-muted-foreground">{field.main ? 'A main charge always belongs to the supplier.' : 'It does not add to the supplier’s total.'}</span>;
                if (!form.values.ticked.includes(field._id)) return '';
                return (
                  <>
                    <AccountPicker aria-label={`Account that is owed for ${field.name}`} aria-invalid={Boolean(form.errors[nameOf(field)])} disabled={disabled} value={form.values[nameOf(field)]} onChange={(account) => form.set(nameOf(field), account)} accounts={charges.accounts.filter((account) => account.isLiability)} noMatch="There is no such account under Other liabilities. Add it on the Subsidiary accounts page first." />
                    <Problem text={form.errors[nameOf(field)]} />
                  </>
                );
              },
            },
          ]}
        />
      ))}
    </SettingsPage>
  );
}
