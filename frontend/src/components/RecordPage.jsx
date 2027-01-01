import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Page } from '@/components/Page';
import { RecordForm } from '@/components/RecordForm';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';

// A page with a list whose records are added, edited and deleted in a dialog.
// `name` is the address on the server and the name of its rights. `what` names one record, such as "cost centre".
// `right` is the name of its rights when that is not the address.
// `needsReason` makes the reason required when a record is changed or deleted.
// `also` names more data that a change makes out of date, and `more` adds buttons to a row: more(record).
export function RecordPage({ name, right = name, title, what, intro, note, columns, fields, empty, nameOf, needsReason, also = [], more }) {
  const can = useCan();
  const [editing, setEditing] = useState(null); // { record, readOnly }
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(null); // the record to delete
  const [asking, setAsking] = useState(false);
  const refresh = [name, 'ledger-options', 'list-options', 'charge-options', ...also];
  const remove = useSave({ success: `${what[0].toUpperCase()}${what.slice(1)} deleted`, refresh, onDone: () => setAsking(false) });
  const edit = (record, readOnly) => { setEditing({ record, readOnly, opened: Date.now() }); setOpen(true); };

  const actions = {
    label: 'Actions',
    className: 'py-1',
    value: (record) => (
      <div className="-ml-2 flex">
        {can(`${right}:update`) && <Button variant="ghost" size="icon-sm" aria-label={`Edit ${nameOf(record)}`} onClick={() => edit(record)}><Pencil className="text-primary" /></Button>}
        <Button variant="ghost" size="icon-sm" aria-label={`View ${nameOf(record)}`} onClick={() => edit(record, true)}><Eye className="text-primary" /></Button>
        {more?.(record)}
        {can(`${right}:delete`) && <Button variant="ghost" size="icon-sm" aria-label={`Delete ${nameOf(record)}`} onClick={() => { setChosen(record); setAsking(true); }}><Trash2 className="text-destructive" /></Button>}
      </div>
    ),
  };
  return (
    <Page title={title} actions={can(`${right}:create`) && <Button onClick={() => edit(null)}><Plus /> Add {what}</Button>}>
      {intro && <div className="mb-5 max-w-prose text-sm text-muted-foreground">{intro}</div>}
      <SearchList name={name} searchLabel={`Search ${title.toLowerCase()}`} columns={[...columns, actions]} empty={empty} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          {editing && <RecordForm key={editing.opened} title={what} path={editing.record ? `/${name}/${editing.record._id}` : `/${name}`} fields={fields} record={editing.record} readOnly={editing.readOnly} needsReason={needsReason} note={note} refresh={refresh} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`Delete the ${what} ${chosen && nameOf(chosen)}?`}
        description="It cannot be brought back. The audit trail keeps a record of it."
        confirmLabel={`Delete ${what}`}
        reason={needsReason ? 'required' : 'optional'}
        pending={remove.isPending}
        onConfirm={(reason) => remove.mutate({ path: `/${name}/${chosen._id}`, method: 'DELETE', body: { version: chosen.__v, reason } })}
      />
    </Page>
  );
}
