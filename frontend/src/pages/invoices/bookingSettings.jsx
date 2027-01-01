// What a new booking starts with, the rules that can be switched on, the footers, and the codes of MIR files.
import { useState } from 'react';
import { SearchField } from '@/components/AccountField';
import { CheckField, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { RecordPage } from '@/components/RecordPage';
import { Segments } from '@/components/Segments';
import { SettingsPage } from '@/components/SettingsPage';
import { useCharges } from '@/hooks/useLists';

// ---------- Booking defaults ----------
const booking = (key, vendor, ...more) => [[`${key}Vendor`, vendor], [`${key}Supplier`, 'Supplier'], [`${key}Category`, 'Booking category'], ...more];
const DEFAULTS = [
  ['Customer information', 'What a new customer starts with.', [['customerType', 'Customer type'], ['officer', 'SPO']]],
  ['Invoice general information', 'What a new invoice starts with.', [
    ['paxType', 'Pax type'], ['visitType', 'Visit type'], ['mode', 'Payment mode'], ['invoiceType', 'Invoice type'], ['refundType', 'Refund type'], ['customer', 'Customer'], ['country', 'Country'],
  ]],
  ['Ticket booking', '', booking('ticket', 'Airline vendor', ['documentType', 'Document type'], ['gds', 'GDS'], ['sector', 'Sector'], ['ticketType', 'Ticket type'], ['ticketStatus', 'Booking status'])],
  ['Hotel booking', '', booking('hotel', 'Hotel vendor', ['costing', 'Costing option'], ['room', 'Room'], ['roomView', 'Room view'], ['hotelStatus', 'Booking status'])],
  ['Transport booking', '', booking('transport', 'Transport vendor')],
  ['Visa booking', '', booking('visa', 'Visa vendor')],
  ['Insurance booking', '', booking('insurance', 'Insurance vendor')],
  ['Other service booking', '', booking('general', 'Other service vendor')],
];
export const BookingDefaults = () => (
  <SettingsPage
    title="Booking defaults"
    name="booking-defaults"
    intro="What new customers, invoices and bookings start with. Staff can choose something else on each one."
    start={({ defaults, options }) => Object.fromEntries(Object.keys(options).map((key) => [key, defaults[key] ?? '']))}
  >
    {({ form, data, disabled }) => DEFAULTS.map(([title, description, fields]) => (
      <Section key={title} title={title} description={description}>
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {fields.map(([name, label]) => {
            const options = data.options[name];
            const props = { form, name, label, disabled, emptyLabel: 'No default' };
            return typeof options[0] === 'string'
              ? <SelectField key={name} {...props} options={options.map((value) => ({ value, label: value }))} />
              : <SearchField key={name} {...props} options={options} />;
          })}
        </div>
      </Section>
    ))}
  </SettingsPage>
);

// ---------- Rule checkboxes ----------
export const BookingRules = () => (
  <SettingsPage title="Rule checkboxes" name="booking-rules" intro="Extra checks for this company. A rule works for everything that is saved after you switch it on." start={({ rules }) => rules}>
    {({ form, data, disabled }) => Object.entries(data.labels).map(([key, label]) => (
      <CheckField key={key} label={label} checked={form.values[key]} onChange={(on) => form.set(key, on)} disabled={disabled} />
    ))}
  </SettingsPage>
);

// ---------- Footers ----------
export const InvoiceFooters = () => (
  <SettingsPage
    title="Invoice footers and letter"
    name="invoice-footers"
    intro="Text that is printed at the foot of invoices and Umrah vouchers, and the text of the withholding tax letter."
    start={({ invoice, showInvoice, umrah, taxLetter }) => ({ invoice, showInvoice, umrah, taxLetter })}
    check={({ showInvoice, invoice }) => (showInvoice && !invoice.trim() ? { invoice: 'Write the footer before you show it.' } : {})}
  >
    {({ form, disabled }) => (
      <div className="flex max-w-3xl flex-col gap-5">
        <TextField form={form} name="invoice" label="Invoice footer" required={form.values.showInvoice} multiline rows={6} maxLength={2000} disabled={disabled} />
        <CheckField label="Show footer on invoices" checked={form.values.showInvoice} onChange={(on) => form.set('showInvoice', on)} disabled={disabled} />
        <TextField form={form} name="umrah" label="Umrah voucher footer" multiline rows={6} maxLength={2000} disabled={disabled} />
        <TextField form={form} name="taxLetter" label="Withholding tax letter" multiline rows={8} maxLength={2000} disabled={disabled} hint="{from}, {to}, {airline} and {amount} are replaced by the figures of the letter. Empty it to get the standard text back." />
      </div>
    )}
  </SettingsPage>
);

// ---------- EDI field mapping ----------
const KINDS = [
  { value: 'edi-charges', label: 'Charge field mapping', what: 'charge field mapping', field: 'field', name: 'Charge field' },
  { value: 'edi-city-taxes', label: 'City tax field mapping', what: 'city tax field mapping', field: 'tax', name: 'City tax' },
];
export function EdiMapping() {
  const [chosen, setChosen] = useState(KINDS[0].value);
  const { data, error, refetch } = useCharges();
  if (error) return <Page title="EDI field mapping"><LoadError error={error} retry={refetch} /></Page>;
  if (!data) return <Page title="EDI field mapping"><Loading /></Page>;
  const kind = KINDS.find((item) => item.value === chosen);
  const options = (chosen === 'edi-charges' ? data.fields.filter((field) => field.service === 'Ticket') : data.cityTaxes).map(({ _id, name, code }) => ({ _id, code, title: name }));
  return (
    <RecordPage
      key={chosen}
      name={chosen}
      right="edi-mapping"
      title="EDI field mapping"
      what={kind.what}
      nameOf={(row) => row.code}
      intro={<><span className="mb-4 block">Which charge each code in a MIR file belongs to. The MIR upload uses it to fill in the charges of a ticket.</span><Segments label="Kind of mapping" options={KINDS} value={chosen} onChange={setChosen} /></>}
      empty={`There is no ${kind.what} yet.`}
      columns={[{ label: 'EDI field', value: (row) => row.code }, { label: kind.name, value: (row) => row[kind.field]?.name }]}
      fields={[
        { name: 'code', label: 'EDI field', required: true, maxLength: 20, hint: 'The code as it is in the file, such as YQ' },
        { name: kind.field, label: kind.name, type: 'search', required: true, options },
      ]}
    />
  );
}
