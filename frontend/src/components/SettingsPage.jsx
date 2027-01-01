import { useQuery } from '@tanstack/react-query';
import { ReasonField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { missing, useForm } from '@/hooks/useForm';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';

// A page with one form and one Save. `start` makes the form's values from the saved settings, `check` returns the messages,
// `body` makes what is sent, `needsReason` tells from the saved settings
// whether a change needs a reason, and `children` draws the fields from { form, data, disabled }.
export function SettingsPage({ title, name, intro, start, check, body = (values) => values, needsReason = () => false, children }) {
  const { data, error, refetch } = useQuery({ queryKey: ['settings', name], queryFn: () => api(`/ledger/${name}`), refetchOnWindowFocus: false });
  return (
    <Page title={title}>
      <p className="mb-6 max-w-prose text-sm text-muted-foreground">{intro}</p>
      {error ? <LoadError error={error} retry={refetch} /> : !data ? <Loading /> : <SettingsForm key={data.version} {...{ title, name, data, start, check, body, needsReason, children }} />}
    </Page>
  );
}

function SettingsForm({ title, name, data, start, check, body, needsReason, children }) {
  const can = useCan();
  const form = useForm({ reason: '', ...start(data) });
  const save = useSave({ success: `${title} saved`, refresh: ['settings', 'ledger-options', 'charge-options', 'list-options', 'me', 'subsidiary-accounts', 'voucher-types', 'charge-fields', 'report'], form });
  const disabled = !can(`${name}:update`);

  function submit(event) {
    event.preventDefault();
    const problems = { ...check?.(form.values), ...(needsReason(data) && missing(form.values, { reason: 'Reason' })) };
    if (Object.keys(problems).length) return form.fail(problems);
    const { reason, ...values } = form.values;
    return save.mutate({ path: `/ledger/${name}`, method: 'PUT', body: { ...body(values), reason, version: data.version } });
  }
  return (
    <form noValidate onSubmit={submit}>
      {children({ form, data, disabled })}
      {!disabled && (
        <div className="mt-8 flex flex-col items-start gap-5 border-t pt-5">
          <ReasonField form={form} required={needsReason(data)} />
          <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</Button>
        </div>
      )}
    </form>
  );
}
