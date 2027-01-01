import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Page } from '@/components/Page';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';

export function Groups() {
  const can = useCan();
  const [chosen, setChosen] = useState(null); // the group to delete
  const [asking, setAsking] = useState(false);
  const remove = useSave({ success: 'Group deleted', refresh: ['groups'] });

  const columns = [
    { label: 'Group name', value: (group) => group.name },
    { label: 'Description', value: (group) => group.description },
    {
      label: 'Actions',
      className: 'py-1',
      value: (group) => (
        <div className="-ml-2 flex">
          {can('groups:update') && <Button variant="ghost" size="icon-sm" asChild><Link to={`/groups/${group._id}`} viewTransition aria-label={`Edit ${group.name}`}><Pencil className="text-primary" /></Link></Button>}
          <Button variant="ghost" size="icon-sm" asChild><Link to={`/groups/${group._id}/view`} viewTransition aria-label={`View ${group.name}`}><Eye className="text-primary" /></Link></Button>
          {can('groups:delete') && <Button variant="ghost" size="icon-sm" aria-label={`Delete ${group.name}`} onClick={() => { setChosen(group); setAsking(true); }}><Trash2 className="text-destructive" /></Button>}
        </div>
      ),
    },
  ];
  return (
    <Page title="User groups" actions={can('groups:create') && <Button asChild><Link to="/groups/add" viewTransition><Plus /> Add group</Link></Button>}>
      <SearchList name="groups" searchLabel="Search groups" columns={columns} empty="There are no groups yet. Add one to give several users the same rights." />
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`Delete the group ${chosen?.name}?`}
        description="It cannot be brought back. The audit trail keeps a record of it."
        confirmLabel="Delete group"
        pending={remove.isPending}
        onConfirm={() => remove.mutate({ path: `/groups/${chosen._id}`, method: 'DELETE' }, { onSettled: () => setAsking(false) })}
      />
    </Page>
  );
}
