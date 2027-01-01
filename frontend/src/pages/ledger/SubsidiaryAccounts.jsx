import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { AccountName } from '@/components/AccountField';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Page } from '@/components/Page';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';

export function SubsidiaryAccounts() {
  const can = useCan();
  const money = useMoney();
  const [chosen, setChosen] = useState(null);
  const [asking, setAsking] = useState(false);
  const remove = useSave({ success: 'Account deleted', refresh: ['subsidiary-accounts', 'ledger-options'], onDone: () => setAsking(false) });
  const columns = [
    { label: 'Title', value: (account) => <>{account.title}{!account.active && <span className="text-muted-foreground"> (not active)</span>}</> },
    { label: 'Account code', value: (account) => account.code },
    { label: 'Parent account', value: (account) => <AccountName account={account.parent} /> },
    { label: 'Currency', value: (account) => account.currency },
    { label: 'Opening balance', className: 'text-right whitespace-nowrap', value: ({ opening }) => (opening ? `${money(Math.abs(opening))} ${opening > 0 ? 'Dr' : 'Cr'}` : money(0)) },
    { label: 'Super type', value: (account) => account.type },
    {
      label: 'Actions',
      className: 'py-1',
      value: (account) => (
        <div className="-ml-2 flex">
          {can('subsidiary-accounts:update') && <Button variant="ghost" size="icon-sm" asChild><Link to={`/subsidiary-accounts/${account._id}`} viewTransition aria-label={`Edit ${account.title}`}><Pencil className="text-primary" /></Link></Button>}
          {can('subsidiary-accounts:delete') && <Button variant="ghost" size="icon-sm" aria-label={`Delete ${account.title}`} onClick={() => { setChosen(account); setAsking(true); }}><Trash2 className="text-destructive" /></Button>}
        </div>
      ),
    },
  ];
  return (
    <Page title="Subsidiary accounts" actions={can('subsidiary-accounts:create') && <Button asChild><Link to="/subsidiary-accounts/add" viewTransition><Plus /> Add account</Link></Button>}>
      <SearchList name="subsidiary-accounts" searchLabel="Search subsidiary accounts" columns={columns} empty="There are no subsidiary accounts yet." />
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`Delete the account ${chosen?.title}?`}
        description="Only an account without postings can be deleted. It cannot be brought back."
        confirmLabel="Delete account"
        reason="optional"
        pending={remove.isPending}
        onConfirm={(reason) => remove.mutate({ path: `/subsidiary-accounts/${chosen._id}`, method: 'DELETE', body: { version: chosen.__v, reason } })}
      />
    </Page>
  );
}
