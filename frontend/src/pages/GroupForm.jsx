import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { ReasonField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page, Section } from '@/components/Page';
import { RightsTable } from '@/components/RightsTable';
import { Button } from '@/components/ui/button';
import { missing, useForm } from '@/hooks/useForm';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';

export function GroupForm({ readOnly }) {
  const { id } = useParams();
  const { data, error, refetch } = useQuery({ queryKey: ['groups', id], queryFn: () => api(`/groups/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const title = !id ? 'Add user group' : readOnly ? 'View user group' : 'Edit user group';
  if (error) return <Page title={title}><LoadError error={error} retry={refetch} /></Page>;
  if (id && !data) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><Form key={data?.__v} group={data} readOnly={readOnly} /></Page>;
}

function Form({ group, readOnly }) {
  const navigate = useNavigate();
  const form = useForm({ name: group?.name ?? '', priority: String(group?.priority ?? ''), description: group?.description ?? '', rights: group?.rights ?? [], reason: '' });
  const { values, errors } = form;
  const save = useSave({
    success: group ? 'Group saved' : 'Group added',
    refresh: ['groups', 'me'],
    form,
    onDone: () => navigate('/groups', { viewTransition: true }),
  });

  function submit(event) {
    event.preventDefault();
    const problems = missing(values, { name: 'Group name', priority: 'Group priority' });
    if (!problems.priority && !/^\d{1,4}$/.test(values.priority.trim())) problems.priority = 'Enter a whole number from 0 to 9999.';
    if (!values.rights.length) problems.rights = 'Tick at least one right.';
    if (Object.keys(problems).length) return form.fail(problems);
    const body = { ...values, priority: Number(values.priority), version: group?.__v };
    return save.mutate({ path: group ? `/groups/${group._id}` : '/groups', method: group ? 'PUT' : 'POST', body });
  }

  return (
    <form noValidate onSubmit={submit}>
      <div className="mb-8 grid max-w-3xl gap-5 sm:grid-cols-2">
        <TextField form={form} name="name" label="Group name" required disabled={readOnly} />
        <TextField form={form} name="priority" label="Group priority" required disabled={readOnly} inputMode="numeric" hint="Lower numbers are listed first." />
        <TextField form={form} name="description" label="Description" multiline disabled={readOnly} className="sm:col-span-2" />
      </div>
      <Section title="Assign resources" description="Tick what members of this group may do on each page. Any tick also lets them view the page.">
        <RightsTable rights={values.rights} onChange={(rights) => form.set('rights', rights)} disabled={readOnly} error={errors.rights} />
      </Section>
      {group && !readOnly && <ReasonField form={form} />}
      <div className="mt-8 flex justify-between gap-3 border-t pt-4">
        <Button variant="outline" asChild><Link to="/groups" viewTransition>{readOnly ? 'Back to groups' : 'Cancel'}</Link></Button>
        {!readOnly && <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save group'}</Button>}
      </div>
    </form>
  );
}
