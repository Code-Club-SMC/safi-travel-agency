import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { AddressFields } from '@/components/AddressFields';
import { ChargeTable } from '@/components/ChargeTable';
import { Contacts } from '@/components/Contacts';
import { CheckField, ReasonField, TextField } from '@/components/Fields';
import { History } from '@/components/History';
import { LoadError, Loading, Page } from '@/components/Page';
import { StepForm } from '@/components/StepForm';
import { missing, useForm } from '@/hooks/useForm';
import { useCharges, useLists } from '@/hooks/useLists';
import { useSave } from '@/hooks/useSave';
import { ADDRESS_FIELDS } from '@/lib/address';
import { api } from '@/lib/api';

const TEXTS = ['code', 'name', 'shortName', 'details', ...ADDRESS_FIELDS, 'characterCode', 'digitCode', 'nextTicket', 'rank', 'distance', 'rateBasis'];

// "9994567890123" to "999-4567-890-123", while typing too.
const ticketText = (text) => {
  const digits = text.replace(/\D/g, '').slice(0, 13);
  return [digits.slice(0, 3), digits.slice(3, 7), digits.slice(7, 10), digits.slice(10)].filter(Boolean).join('-');
};

// `kind` is an item of VENDORS.
export function VendorForm({ kind }) {
  const { id } = useParams();
  const saved = useQuery({ queryKey: [kind.name, id], queryFn: () => api(`/${kind.name}/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const lists = useLists();
  const charges = useCharges();
  const title = `${id ? 'Edit' : 'Add'} ${kind.what}`;
  const failed = [saved, lists, charges].find((query) => query.error);
  if (failed) return <Page title={title}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if ((id && !saved.data) || !lists.data || !charges.data) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><Form key={saved.data?.__v} {...{ kind, lists: lists.data, options: charges.data }} vendor={saved.data} /></Page>;
}

function Form({ kind: { service, name, what }, vendor, lists, options }) {
  const navigate = useNavigate();
  const isEdit = Boolean(vendor);
  const form = useForm({
    ...Object.fromEntries(TEXTS.map((key) => [key, vendor?.[key] ?? ''])), nextTicket: ticketText(vendor?.nextTicket ?? ''), iataAirline: vendor?.iataAirline ?? false, autoTicket: vendor?.autoTicket ?? false,
    contacts: vendor?.contacts ?? [], charges: vendor?.charges ?? [], reason: '',
  });
  const { values, errors, set } = form;
  const save = useSave({ success: isEdit ? 'Vendor saved' : 'Vendor added', refresh: [name, 'charge-options'], form, onDone: () => navigate(`/${name}`, { viewTransition: true }) });

  async function submit() {
    try {
      await save.mutateAsync({ path: isEdit ? `/${name}/${vendor._id}` : `/${name}`, method: isEdit ? 'PUT' : 'POST', body: { ...values, version: vendor?.__v } });
      return null;
    } catch (error) {
      return error.fields; // already shown beside the fields or as a toast
    }
  }

  function checkAirline() {
    const problems = missing(values, { characterCode: 'Character code', digitCode: 'Digit code', ...(values.autoTicket && { nextTicket: 'Next ticket number' }) });
    if (!problems.characterCode && !/^[a-z0-9]{2,3}$/i.test(values.characterCode.trim())) problems.characterCode = 'Enter 2 or 3 letters or digits, such as PK.';
    if (!problems.digitCode && !/^\d{3}$/.test(values.digitCode.trim())) problems.digitCode = 'Enter 3 digits.';
    if (values.autoTicket && !problems.nextTicket && !problems.digitCode && !(values.nextTicket.length === 16 && values.nextTicket.startsWith(values.digitCode.trim()))) problems.nextTicket = 'Enter 13 digits. The first three are the digit code.';
    return problems;
  }

  const field = (key, label, more) => <TextField form={form} name={key} label={label} {...more} />;
  const grid = (children) => <div className="grid max-w-3xl gap-5 sm:grid-cols-2">{children}</div>;
  const special = {
    Ticket: {
      title: 'Airline information',
      description: 'The codes on its tickets, and how ticket numbers are given.',
      fields: ['characterCode', 'digitCode', 'iataAirline', 'autoTicket', 'nextTicket'],
      check: checkAirline,
      content: grid(
        <>
          {field('characterCode', 'Character code', { required: true, maxLength: 3, hint: 'Such as PK' })}
          {field('digitCode', 'Digit code', { required: true, maxLength: 3, inputMode: 'numeric', hint: 'The first three digits of its tickets' })}
          <CheckField label="IATA airline" checked={values.iataAirline} onChange={(on) => set('iataAirline', on)} className="sm:col-span-2" />
          <CheckField label="Auto generate ticket" checked={values.autoTicket} onChange={(on) => set('autoTicket', on)} className="self-center" />
          <TextField form={{ ...form, set: (key, text) => set(key, ticketText(text)) }} name="nextTicket" label="Next ticket number" required={values.autoTicket} disabled={!values.autoTicket} inputMode="numeric" placeholder="___-____-___-___" />
        </>,
      ),
    },
    Hotel: {
      title: 'Hotel information',
      description: 'What staff compare when they choose a hotel.',
      fields: ['rank', 'distance', 'rateBasis'],
      content: grid(<>{field('rank', 'Rank')}{field('distance', 'Distance')}{field('rateBasis', 'Rate basis')}</>),
    },
  }[service];

  const steps = [
    {
      title: 'General information',
      description: `What the ${what} is called on bookings and reports.`,
      fields: ['code', 'name', 'shortName', 'details'],
      check: () => missing(values, { code: 'Code', name: 'Title' }),
      content: grid(<>{field('code', 'Code', { required: true, maxLength: 20 })}{field('name', 'Title', { required: true, maxLength: 100 })}{field('shortName', 'Short name', { maxLength: 50 })}{field('details', 'Details', { multiline: true, maxLength: 500, className: 'sm:col-span-2' })}</>),
    },
    {
      title: 'Address',
      description: 'Where it is, and its general numbers.',
      fields: ADDRESS_FIELDS,
      content: <AddressFields form={form} lists={lists} />,
    },
    ...(special ? [special] : []),
    {
      title: 'Contact person',
      description: 'The people to call or write to.',
      fields: ['contacts'],
      content: <Contacts contacts={values.contacts} onChange={(list) => set('contacts', list)} error={Object.entries(errors).find(([key]) => key.startsWith('contacts'))?.[1]} />,
    },
    {
      title: 'Vendor fields',
      description: 'Only for charges that post to other accounts, or have another formula or value, than the service template.',
      fields: ['charges', 'reason'],
      content: (
        <>
          <ChargeTable service={service} rows={values.charges} onChange={(rows) => set('charges', rows)} options={options} owner="vendor" error={Object.entries(errors).find(([key]) => key.startsWith('charges'))?.[1]} />
          {isEdit && <div className="mt-6"><ReasonField form={form} /></div>}
        </>
      ),
    },
    ...(isEdit ? [{ title: 'History', description: `Every change to this ${what}, with the old and new values.`, content: <History entries={vendor.history} /> }] : []),
  ];
  return <StepForm steps={steps} form={form} isEdit={isEdit} cancelTo={`/${name}`} saveLabel="Save vendor" onSave={submit} pending={save.isPending} />;
}
