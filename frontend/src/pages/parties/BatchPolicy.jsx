import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { PickParties } from '@/components/PickParties';
import { ServiceCharges } from '@/components/ServiceCharges';
import { Button } from '@/components/ui/button';
import { useForm } from '@/hooks/useForm';
import { useCharges } from '@/hooks/useLists';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';

const TITLE = 'Customer batch policy';

// Writes the same charge settings to many customers at once.
export function BatchPolicy() {
  const can = useCan();
  const parties = useQuery({ queryKey: ['party-options'], queryFn: () => api('/reports/party-options') });
  const charges = useCharges();
  const [result, setResult] = useState(null);
  const form = useForm({ customers: [], charges: [] });
  const { values, errors, set } = form;
  const save = useSave({ success: 'Policy saved', refresh: ['customers', 'charge-options'], form, onDone: (answer) => { setResult(answer); form.setValues({ customers: [], charges: [] }); } });
  const failed = [parties, charges].find((query) => query.error);
  if (failed) return <Page title={TITLE}><LoadError error={failed.error} retry={failed.refetch} /></Page>;
  if (!parties.data || !charges.data) return <Page title={TITLE}><Loading /></Page>;

  const change = (name, value) => { setResult(null); set(name, value); };
  function submit(event) {
    event.preventDefault();
    const problems = { ...(!values.customers.length && { customers: 'Choose at least one customer.' }), ...(!values.charges.length && { charges: 'Add at least one charge.' }) };
    if (Object.keys(problems).length) form.fail(problems);
    else save.mutate({ path: '/customer-batch-policy', method: 'POST', body: values });
  }
  return (
    <Page title={TITLE}>
      {result && (
        <div role="status" className="mb-8 border-l-4 border-primary bg-secondary p-4">
          <p className="font-semibold text-navy">{result.changed === 1 ? '1 customer was changed.' : `${result.changed} customers were changed.`}</p>
          {result.kept.length > 0 && (
            <>
              <p className="mt-2">These customers already had such a charge and kept their own. Change it on the page of the customer when it must be the same.</p>
              <ul className="mt-1 max-h-60 overflow-y-auto">{result.kept.map((customer) => <li key={customer._id}>{customer.name}: {customer.charges.join('; ')}</li>)}</ul>
            </>
          )}
        </div>
      )}
      <form noValidate onSubmit={submit}>
        <Section title="Customers" description="Who gets these charges.">
          <PickParties parties={parties.data.customers} types={parties.data.customerTypes} what="customers" value={values.customers} onChange={(list) => change('customers', list)} error={errors.customers} />
        </Section>
        <Section title="Charge fields" description="Added to each customer. A customer who already has the same charge for the same airline and type keeps their own.">
          <ServiceCharges rows={values.charges} onChange={(list) => change('charges', list)} options={charges.data} error={Object.entries(errors).find(([key]) => key.startsWith('charges'))?.[1]} />
        </Section>
        {can('customer-batch-policy:update') && <div className="flex justify-end border-t pt-4"><Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save policy'}</Button></div>}
      </form>
    </Page>
  );
}
