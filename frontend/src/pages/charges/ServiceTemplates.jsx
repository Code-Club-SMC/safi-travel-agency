import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { ChargeTable } from '@/components/ChargeTable';
import { DataTable } from '@/components/DataTable';
import { CheckField, ReasonField } from '@/components/Fields';
import { History } from '@/components/History';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { Segments } from '@/components/Segments';
import { Button } from '@/components/ui/button';
import { useForm } from '@/hooks/useForm';
import { useCharges } from '@/hooks/useLists';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { missingSides } from '@/lib/charges';
import { VENDORS } from '@/lib/services';

export function ServiceTemplates() {
  const navigate = useNavigate();
  const { service = VENDORS[0].service } = useParams();
  const template = useQuery({ queryKey: ['service-templates', service], queryFn: () => api(`/service-templates/${service}`), refetchOnWindowFocus: false });
  const options = useCharges();
  const failed = [template, options].find((query) => query.error);
  return (
    <Page title="Service templates">
      <p className="mb-5 max-w-prose text-sm text-muted-foreground">Which charges a booking form shows, and the accounts they post to when the vendor has none of its own. Bookings that are already posted keep the accounts they used.</p>
      <div className="mb-8"><Segments label="Service" options={VENDORS.map((vendor) => ({ value: vendor.service, label: vendor.service }))} value={service} onChange={(value) => navigate(`/service-templates/${value}`)} /></div>
      {failed ? <LoadError error={failed.error} retry={failed.refetch} />
        : !template.data || !options.data ? <Loading />
          : <Form key={`${service} ${template.data.__v}`} template={template.data} options={options.data} />}
    </Page>
  );
}

function Form({ template, options }) {
  const { service } = template;
  const disabled = !useCan()('service-templates:update');
  const form = useForm({ fields: template.fields, charges: template.charges, reason: '' });
  const { fields, charges } = form.values;
  const save = useSave({ success: `${service} template saved`, refresh: ['service-templates', 'charge-options'], form });
  const rows = fields.map((item) => ({ ...item, ...options.fields.find((field) => field._id === item.field) })).filter((row) => row.name);

  function move(id, step) {
    const list = [...fields];
    const from = list.findIndex((item) => item.field === id);
    list.splice(from + step, 0, ...list.splice(from, 1));
    form.set('fields', list);
  }
  function status(row) {
    if (!row.active) return 'Switched off';
    const lacking = missingSides(row, charges, options.ticketTypes);
    return lacking.length ? <span className={row.shown ? 'text-destructive' : undefined}>None for {lacking.join(', ')}</span> : 'Set';
  }
  function submit(event) {
    event.preventDefault();
    save.mutate({ path: `/service-templates/${service}`, method: 'PUT', body: { ...form.values, version: template.__v } });
  }
  return (
    <form noValidate onSubmit={submit} className="appear">
      <Section title="Charges on the booking form" description="In the order that staff fill them in.">
        {form.errors.fields && <p role="alert" className="mb-4 text-sm text-destructive">{form.errors.fields}</p>}
        <DataTable
          caption="Charges on the booking form"
          empty={`There are no charge fields for this service yet. Add one on the Charge fields page.`}
          rows={rows}
          rowKey={(row) => row.field}
          columns={[
            { label: 'Charge field', value: (row) => row.name },
            { label: 'Description', value: (row) => `${row.description}${row.refundOnly ? ' (refunds only)' : ''}` },
            { label: 'Accounts', value: status },
            {
              label: 'On the form',
              className: 'py-0',
              value: (row) => <CheckField label={<span className="sr-only">Show {row.name}</span>} checked={row.shown} disabled={disabled || (row.role === 'main' && row.shown) || (!row.active && !row.shown)} onChange={(on) => form.set('fields', fields.map((item) => (item.field === row.field ? { ...item, shown: on } : item)))} />,
            },
            ...(disabled ? [] : [{
              label: 'Order',
              className: 'py-1',
              value: (row) => (
                <div className="-ml-2 flex">
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${row.name} up`} disabled={row === rows[0]} onClick={() => move(row.field, -1)}><ArrowUp className="text-primary" /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${row.name} down`} disabled={row === rows.at(-1)} onClick={() => move(row.field, 1)}><ArrowDown className="text-primary" /></Button>
                </div>
              ),
            }]),
          ]}
        />
      </Section>
      <Section title="Accounts" description="What each charge debits and credits on a sale. A refund swaps the two sides, except for a charge that is for refunds only.">
        <ChargeTable owner="template" service={service} rows={charges} onChange={(list) => form.set('charges', list)} options={options} disabled={disabled} error={Object.entries(form.errors).find(([key]) => key.startsWith('charges'))?.[1]} />
      </Section>
      {!disabled && (
        <div className="mb-10 flex flex-col items-start gap-5 border-t pt-5">
          <ReasonField form={form} />
          <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save template'}</Button>
        </div>
      )}
      {template.history.length > 0 && <Section title="History"><History entries={template.history} /></Section>}
    </form>
  );
}
