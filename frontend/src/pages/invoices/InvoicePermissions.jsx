import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Loading, Page } from '@/components/Page';
import { RecordForm } from '@/components/RecordForm';
import { SearchList } from '@/components/SearchList';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useMoney } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

export function InvoicePermissions() {
  const can = useCan();
  const money = useMoney();
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState({ open: false });
  const refresh = ['invoices', 'invoices/permissions'];
  const { data: options } = useQuery({ queryKey: ['invoices', 'permission-options'], queryFn: () => api('/invoices/permissions/options'), enabled: adding });
  const give = useSave({ success: 'Edit permission given', refresh, onDone: () => setAdding(false) });
  const close = () => setChosen((now) => ({ ...now, open: false }));
  const take = useSave({ success: 'Edit permission taken back', refresh, onDone: close });
  const columns = [
    { label: 'Invoice no.', className: 'whitespace-nowrap', value: (one) => <Link to={`/sale-invoices/${one._id}`} className="text-primary underline-offset-4 hover:underline">{one.number}</Link> },
    { label: 'Name on invoice', value: (one) => one.printName }, { label: 'Date', value: (one) => formatDate(one.date) }, { label: 'Invoice type', value: (one) => one.type }, { label: 'Amount', className: 'text-right', value: (one) => money(one.total) },
    { label: 'User', value: (one) => one.permission.user?.displayName }, { label: 'Branch', value: (one) => one.branch.name }, { label: 'Remarks', value: (one) => one.permission.reason },
    ...(can('invoice-permissions:delete') ? [{ label: 'Actions', className: 'py-1', value: (one) => <Button variant="ghost" size="icon-sm" aria-label={`Take back the permission for ${one.number}`} onClick={() => setChosen({ open: true, invoice: one })}><Trash2 className="text-destructive" /></Button> }] : []),
  ];
  return (
    <Page title="Edit invoice permission" actions={can('invoice-permissions:create') && <Button onClick={() => setAdding(true)}><Plus /> Add permission</Button>}>
      <p className="mb-5 max-w-prose text-sm text-muted-foreground">Lets one user correct one locked invoice, once. The invoice stays locked for everybody else.</p>
      <SearchList name="invoices/permissions" searchLabel="Search invoice number or name" columns={columns} empty="Nobody has an edit permission at the moment." />
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-2xl">
          {!options ? <Loading /> : (
            <RecordForm
              title="permission" onClose={() => setAdding(false)}
              onSave={({ invoice, ...body }) => give.mutate({ path: `/invoices/${invoice}/permission`, method: 'POST', body: { ...body, version: options.invoices.find((one) => one._id === invoice).__v } })}
              fields={[
                { name: 'invoice', label: 'Locked invoice', type: 'search', required: true, options: options.invoices.map((one) => ({ _id: one._id, code: one.number, title: `${one.printName}, ${formatDate(one.date)}` })), noMatch: 'No locked invoice matches.' },
                { name: 'user', label: 'User', type: 'search', required: true, options: options.users.map((one) => ({ _id: one._id, code: one.username, title: one.displayName })) },
                { name: 'reason', label: 'Remarks', required: true, maxLength: 200, className: 'sm:col-span-2', hint: 'Why the invoice has to be corrected.' },
              ]}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={chosen.open} onClose={close} title={`Take back the permission for ${chosen.invoice?.number}?`} description="The invoice is then locked for this user again." confirmLabel="Take back" reason="required" pending={take.isPending} onConfirm={(reason) => take.mutate({ path: `/invoices/${chosen.invoice._id}/permission`, method: 'DELETE', body: { version: chosen.invoice.__v, reason } })} />
    </Page>
  );
}
