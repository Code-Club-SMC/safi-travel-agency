import { EllipsisVertical } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { VOUCHER_REFRESH } from '@/hooks/useLedger';
import { useCan } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';

// The menu of one voucher or receipt, in its list and on its page. `path` is its address on the server.
// `actions` is { name: { label, done, icon, needs, when(document), question, fields(document), optionalReason, destructive, after(answer) } }: `needs` lists the rights,
// and those with a `question` ask first. `prints` is a list of { label, icon, to }.
export function DocumentMenu({ document, path, what, actions, prints, trigger }) {
  const can = useCan();
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState('');
  const action = actions[name];
  const run = useSave({ success: `${document.number} ${action?.done}`, refresh: VOUCHER_REFRESH, onDone: (answer) => { setAsking(false); action.after?.(answer); } });
  const allowed = Object.entries(actions).filter(([, { needs, when }]) => when(document) && needs.every(can));

  const send = (chosen, reason = '', answers = {}) => run.mutate({ path: `${path}/${document._id}/${actions[chosen].path ?? chosen}`, method: 'POST', body: { version: document.__v, reason, ...actions[chosen].body, ...answers } });
  function choose(chosen) {
    setName(chosen);
    if (actions[chosen].question) setAsking(true);
    else send(chosen);
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger ?? <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${document.number}`}><EllipsisVertical /></Button>}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {allowed.map(([key, { label, icon: Icon, destructive }]) => <DropdownMenuItem key={key} variant={destructive ? 'destructive' : 'default'} disabled={run.isPending} onSelect={() => choose(key)}><Icon />{label}</DropdownMenuItem>)}
          {allowed.length > 0 && <DropdownMenuSeparator />}
          {prints.map(({ label, icon: Icon, to }) => <DropdownMenuItem key={to} asChild><Link to={to}><Icon />{label}</Link></DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`${action?.label} ${document.number}?`}
        description={action?.question}
        confirmLabel={action?.confirm ?? `${action?.label} ${what}`}
        destructive={Boolean(action?.destructive)}
        reason={action?.optionalReason ? 'optional' : 'required'}
        fields={action?.fields?.(document)}
        pending={run.isPending}
        onConfirm={(reason, answers) => send(name, reason, answers)}
      />
    </>
  );
}
