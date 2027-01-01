import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Page } from '@/components/Page';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';

// The list of records that have a form on a page of their own. `kind` is { name, title, what }.
export function RecordList({ kind: { name, title, what }, columns, refresh, deleteNote, deleted }) {
  const can = useCan();
  const [chosen, setChosen] = useState(null);
  const [asking, setAsking] = useState(false);
  const remove = useSave({ success: deleted, refresh: [name, ...refresh], onDone: () => setAsking(false) });
  const nameOf = (record) => record?.name ?? '';
  const actions = {
    label: 'Actions',
    className: 'py-1',
    value: (record) => (
      <div className="-ml-2 flex">
        {can(`${name}:update`) && <Button variant="ghost" size="icon-sm" asChild><Link to={`/${name}/${record._id}`} viewTransition aria-label={`Edit ${nameOf(record)}`}><Pencil className="text-primary" /></Link></Button>}
        {can(`${name}:delete`) && <Button variant="ghost" size="icon-sm" aria-label={`Delete ${nameOf(record)}`} onClick={() => { setChosen(record); setAsking(true); }}><Trash2 className="text-destructive" /></Button>}
      </div>
    ),
  };
  return (
    <Page title={title} actions={can(`${name}:create`) && <Button asChild><Link to={`/${name}/add`} viewTransition><Plus /> Add {what}</Link></Button>}>
      <SearchList name={name} searchLabel={`Search ${title.toLowerCase()}`} columns={[...columns, actions]} empty={`There are no ${title.toLowerCase()} yet.`} />
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`Delete the ${what} ${nameOf(chosen)}?`}
        description={deleteNote}
        confirmLabel={`Delete ${what}`}
        reason="required"
        pending={remove.isPending}
        onConfirm={(reason) => remove.mutate({ path: `/${name}/${chosen._id}`, method: 'DELETE', body: { version: chosen.__v, reason } })}
      />
    </Page>
  );
}
