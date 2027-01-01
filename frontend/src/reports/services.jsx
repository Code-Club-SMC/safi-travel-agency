// The Umrah reports: the vouchers of the guests, and hotel check-in.
import { useQuery } from '@tanstack/react-query';
import { BedDouble, Download, Hotel, Link2, Link2Off, Luggage, Plus, ScrollText, X } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CheckField, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { missing, useForm } from '@/hooks/useForm';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { PrintPage, useLetterhead } from '@/pages/vouchers/PrintPage';
import { VoucherPaper, voucherEnd, voucherFacts, voucherTables, voucherTitle, VOUCHERS } from '@/pages/vouchers/VoucherPaper';
import { currencyType } from '@/reports/columns';
import { invoiceNumber } from '@/reports/parties';
import { day, money, named, text } from '@/reports/sales';
import { useBranchFilter } from '@/reports/statements';

// ---------- The three vouchers ----------
const SECTIONS = [['hotels', 'Hotel'], ['transports', 'Transport'], ['visas', 'Visa'], ['insurances', 'Insurance'], ['others', 'General']];
const allOn = Object.fromEntries(SECTIONS.map(([key]) => [key, true]));

function VoucherReport({ kind }) {
  const [address, setAddress] = useSearchParams(); // so that Back, Reload and the menu of an invoice keep the invoice
  const branchFilter = useBranchFilter();
  const hasBranch = kind === 'umrah-hotel-voucher';
  const applied = { invoiceNumber: address.get('invoiceNumber') ?? '', branch: hasBranch ? address.get('branch') ?? '' : '' };
  const form = useForm({ invoiceNumber: applied.invoiceNumber, branch: applied.branch || branchFilter.first });
  const [show, setShow] = useState({ branch: true, logo: true, ...allOn });
  const { data: voucher, error, refetch } = useQuery({
    queryKey: ['report', kind, applied], queryFn: () => api(`/reports/${kind}?${new URLSearchParams(applied)}`), enabled: Boolean(applied.invoiceNumber && (!hasBranch || applied.branch)), retry: false, staleTime: 0,
  });
  function find(event) {
    event.preventDefault();
    const problems = missing(form.values, { invoiceNumber: 'Invoice number', ...(hasBranch && { branch: 'Branch' }) });
    if (Object.keys(problems).length) return form.fail(problems);
    if (form.values.invoiceNumber.trim() === applied.invoiceNumber && (!hasBranch || form.values.branch === applied.branch)) return refetch();
    return setAddress({ invoiceNumber: form.values.invoiceNumber.trim(), ...(hasBranch && { branch: form.values.branch }) });
  }
  const ticks = [...(kind === 'service-voucher' ? SECTIONS : []), ['branch', 'Show branch name in header'], ['logo', 'Show logo']];
  const errors = { ...error?.fields, ...form.errors };
  const filter = (
    <form noValidate onSubmit={find} className="no-print mb-8 border-b pb-6">
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <TextField form={{ ...form, errors }} name="invoiceNumber" label="Invoice number" required maxLength={50} />
        {hasBranch && <SelectField form={form} name="branch" label="Branch" required options={branchFilter.options} />}
      </div>
      <div className="my-3 flex flex-wrap gap-x-8">{ticks.map(([key, label]) => <CheckField key={key} label={label} checked={show[key]} onChange={(on) => setShow({ ...show, [key]: on })} />)}</div>
      <Button type="submit">Show voucher</Button>
    </form>
  );
  if (voucher && !error) return <Voucher key={`${voucher._id} ${voucher.kind}`} {...{ voucher, show, filter }} />;
  return (
    <Page title={VOUCHERS[kind]}>
      {filter}
      {error && !error.fields && <LoadError error={error} retry={refetch} />}
      {!error && applied.invoiceNumber && <Loading />}
    </Page>
  );
}

function Voucher({ voucher, show, filter }) {
  const can = useCan();
  const letters = useLetterhead(show.branch ? voucher.branch : null);
  const isUmrah = voucher.kind === 'umrah-hotel-voucher';
  const [contacts, setContacts] = useState(isUmrah ? ['', ''] : ['']);
  const [guestDates, setGuestDates] = useState({});
  const [asking, setAsking] = useState(false);
  const link = voucher.link && `${window.location.origin}${voucher.link}`;
  // The library is only needed here, so it loads with the first voucher.
  const { data: qr } = useQuery({ queryKey: ['qr', link], queryFn: async () => (await import('qrcode')).default.toDataURL(link, { margin: 1, width: 480 }), enabled: Boolean(link), staleTime: Infinity });
  const off = !voucher.isOff;
  const change = useSave({ success: off ? 'The public link is switched off' : 'The public link is switched on', refresh: ['report', 'invoices'], onDone: () => setAsking(false) });

  const shown = { ...voucher, ...Object.fromEntries(SECTIONS.map(([key]) => [key, voucher.kind !== 'service-voucher' || show[key] ? voucher[key] : []])) };
  const factLine = (facts) => Object.entries(facts).filter(([, value]) => value !== '' && value !== undefined).map(([label, value]) => `${label}: ${value}`).join('   ');
  const lines = contacts.map((one) => one.trim()).filter(Boolean);
  const file = {
    heading: { title: voucherTitle(voucher.kind), lines: letters.lines, fileName: `${voucherTitle(voucher.kind)} ${voucher.number}`, period: factLine(voucherFacts(voucher)), ending: [factLine(voucherEnd(voucher)), voucher.terms && `Terms and conditions: ${voucher.terms}`, lines.length && `Contact: ${lines.join('   ')}`].filter(Boolean) },
    tables: voucherTables(shown, { guestDates }),
  };
  const above = (
    <>
      {filter}
      <div className="no-print mb-6 grid gap-x-10 gap-y-6 lg:grid-cols-2">
        <fieldset>
          <legend className="mb-2 font-semibold text-navy">Contacts on this print-out</legend>
          <p className="mb-2 text-sm text-muted-foreground">For example a name with a phone number. They are printed, not saved.</p>
          {contacts.map((contact, index) => (
            <div key={index} className="mb-2 flex gap-2">{/* eslint-disable-line react/no-array-index-key -- the lines have no other identity */}
              <Input aria-label={`Contact ${index + 1}`} maxLength={150} value={contact} onChange={(event) => setContacts(contacts.map((one, place) => (place === index ? event.target.value : one)))} />
              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove contact ${index + 1}`} onClick={() => setContacts(contacts.filter((_, place) => place !== index))}><X className="text-destructive" /></Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" disabled={contacts.length >= 6} onClick={() => setContacts([...contacts, ''])}><Plus /> Add contact</Button>
        </fieldset>
        <section>
          <h3 className="mb-2 font-semibold text-navy">QR code</h3>
          <p className="mb-2 text-sm text-muted-foreground">{off ? 'Whoever scans it sees the vouchers of this invoice without a login: no prices, and only the end of each passport number.' : 'The public link of this invoice is switched off, so the voucher has no QR code.'}</p>
          {link && <p className="mb-2 text-sm break-all">{link}</p>}
          <div className="flex flex-wrap gap-2">
            {qr && link && <Button size="sm" variant="outline" asChild><a href={qr} download={`QR ${voucher.number}.png`}><Download /> Save QR</a></Button>}
            {can('sale-invoices:update') && <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(true)}>{off ? <><Link2Off /> Switch the link off</> : <><Link2 /> Switch the link on</>}</Button>}
          </div>
        </section>
      </div>
      <ConfirmDialog
        open={asking} onClose={() => setAsking(false)} title={`${off ? 'Switch off' : 'Switch on'} the public link of ${voucher.number}?`}
        description={off ? 'Vouchers that were already handed out stop opening from their QR code.' : 'The QR codes that were already printed open again.'} confirmLabel={off ? 'Switch off' : 'Switch on'} destructive={off} reason="required" pending={change.isPending}
        onConfirm={(reason) => change.mutate({ path: `/voucher-links/${voucher._id}`, method: 'PUT', body: { version: voucher.version, off, reason } })}
      />
    </>
  );
  return (
    <PrintPage title={`${VOUCHERS[voucher.kind]}, ${voucher.number}`} back={{ to: `/sale-invoices/${voucher._id}`, label: 'Open the invoice' }} file={file} above={above} className="max-w-5xl">
      <VoucherPaper voucher={shown} head={{ lines: letters.lines, logo: show.logo && letters.logo }} qr={link && qr} contacts={contacts} guestDates={guestDates} onGuestDate={isUmrah ? (id, value) => setGuestDates({ ...guestDates, [id]: value }) : undefined} />
    </PrintPage>
  );
}

// ---------- The list, for the menu and the routes ----------
const number = (label, key) => ({ label, text: (row) => row[key], width: 8, className: 'text-right' });
export const UMRAH_REPORTS = [
  { name: 'umrah-hotel-voucher', title: VOUCHERS['umrah-hotel-voucher'], icon: Hotel, element: <VoucherReport key="umrah" kind="umrah-hotel-voucher" /> },
  { name: 'hotel-voucher', title: VOUCHERS['hotel-voucher'], icon: BedDouble, element: <VoucherReport key="hotel" kind="hotel-voucher" /> },
  {
    name: 'hotel-check-in', title: 'Hotel check-in', icon: Luggage, dated: false, empty: 'No posted hotel matches these filters.',
    filters: (choose) => [
      { name: 'from', label: 'Invoice date from', type: 'date' }, { name: 'to', label: 'Invoice date to', type: 'date' }, { name: 'checkIn', label: 'Check-in date', type: 'date' }, { name: 'checkOut', label: 'Check-out date', type: 'date' },
      choose.customer(), choose.supplier(), { name: 'passenger', label: 'Passenger name', maxLength: 100 }, choose.vendor('hotel', 'Hotel', 'Hotel'), choose.list('room', 'Room', 'rooms'), currencyType,
    ],
    columns: [
      day('Invoice date', 'documentDate'), invoiceNumber, named(text('Customer', 'customer')), text('Pax', 'pax', { className: 'min-w-32' }), text('Voucher no.', 'voucherNumber'), number('Adults', 'adult'), number('Children', 'child'), number('Infants', 'infant'), number('Total pax', 'people'),
      text('Hotel name', 'hotel', { className: 'min-w-28' }), day('Check-in', 'checkIn'), day('Check-out', 'checkOut'), number('Nights', 'nights'), text('Room type', 'room'), number('Room qty', 'rooms'), number('Extra beds', 'extraBeds'), text('Supplier', 'supplier'), money('Receivable', 'receivable'), money('Received', 'received'),
    ],
  },
  { name: 'service-voucher', title: VOUCHERS['service-voucher'], icon: ScrollText, element: <VoucherReport key="service" kind="service-voucher" /> },
];
