import { Pencil, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { Page } from '@/components/Page';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { useCan } from '@/hooks/useMe';

export function Users() {
  const can = useCan();
  const columns = [
    { label: 'Username', value: (user) => user.username },
    { label: 'Email address', value: (user) => user.email },
    { label: 'Phone number', value: (user) => user.phone },
    { label: 'Status', value: (user) => (user.active ? 'Active' : <span className="text-muted-foreground">Not active</span>) },
    {
      label: 'Actions',
      className: 'py-1 [&_button]:-ml-2 [&_a]:-ml-2',
      value: (user) => can('users:update') && <Button variant="ghost" size="icon-sm" asChild><Link to={`/users/${user._id}`} viewTransition aria-label={`Edit ${user.username}`}><Pencil className="text-primary" /></Link></Button>,
    },
  ];
  return (
    <Page title="Users" actions={can('users:create') && <Button asChild><Link to="/users/add" viewTransition><Plus /> Add user</Link></Button>}>
      <SearchList name="users" searchLabel="Search users" columns={columns} empty="There are no users yet." />
    </Page>
  );
}
