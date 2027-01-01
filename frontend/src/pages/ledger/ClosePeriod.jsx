// Closing, reopening and splitting a calendar period.
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CheckField, TextField } from '@/components/Fields';
import { LoadError } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useForm } from '@/hooks/useForm';
import { useMoney } from '@/hooks/useLedger';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';

const REFRESH = ['calendar-periods', 'ledger-options', 'self-check'];

export function SplitPeriod({ period, open, onClose }) {
  const split = useSave({ success: `${period.name} was split into months`, refresh: REFRESH, onDone: onClose });
  return (
    <ConfirmDialog
      open={open} onClose={onClose} title={`Split ${period.name} into months?`} destructive={false} confirmLabel="Split into months" pending={split.isPending}
      description={`One period for each month takes its place, from ${formatDate(period.startDate)} to ${formatDate(period.endDate)}. Then each month can be closed on its own. Nothing that is posted changes.`}
      onConfirm={() => split.mutate({ path: `/calendar-periods/${period._id}/split`, method: 'POST', body: { version: period.__v } })}
    />
  );
}

export function ClosePeriod({ period, open, onClose }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">{period && <Checklist period={period} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

function Checklist({ period, onClose }) {
  const { _id, __v: version, name, description, startDate, endDate, closed } = period;
  const [readAt] = useState(() => Date.now()); // the checklist is worked out again each time this opens
  const { data, error, refetch } = useQuery({ queryKey: ['calendar-periods', _id, 'checklist', readAt], queryFn: () => api(`/calendar-periods/${_id}/checklist`), staleTime: Infinity, gcTime: 0 });
  const form = useForm({ accepted: false, reason: '' });
  const save = useSave({ success: closed ? `${name} is open again` : `${name} is closed`, refresh: REFRESH, form, onDone: onClose });
  const isRefused = data?.refusals.length > 0;

  function submit(event) {
    event.preventDefault();
    if (closed && !form.values.reason.trim()) return form.fail({ reason: 'Write the reason. It is kept in the history.' });
    if (!closed && data.warnings.length && !form.values.accepted) return form.fail({ accepted: 'Read the points above and tick this first.' });
    return save.mutate({ path: `/calendar-periods/${_id}`, method: 'PUT', body: { name, description, startDate, endDate, closed: !closed, accepted: form.values.accepted, reason: form.values.reason.trim(), version } });
  }
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{closed ? 'Reopen' : 'Close'} {name}</DialogTitle>
        <DialogDescription>
          {formatDate(startDate)} to {formatDate(endDate)}. {closed ? 'Entries can be posted in it again. The figures that were kept when it was closed stay in the audit trail.' : 'After closing, nothing can be posted on these dates. A correction then counts from the day on which it is made.'}
        </DialogDescription>
      </DialogHeader>
      {error ? <LoadError error={error} retry={refetch} /> : !data ? <p role="status" className="py-6 text-muted-foreground">Checking the books…</p> : (
        <div className="appear grid gap-4">
          {isRefused && (
            <div role="alert" className="rounded-md border border-destructive p-3">
              <p className="flex items-center gap-2 font-semibold text-destructive"><TriangleAlert className="size-5 shrink-0" /> It cannot be closed yet</p>
              <ul className="mt-2 list-disc pl-7 text-sm">{data.refusals.map((text) => <li key={text}>{text}</li>)}</ul>
            </div>
          )}
          {data.figures && <Figures figures={data.figures} />}
          {data.warnings.length > 0 && (
            <div>
              <h3 className="mb-1 flex items-center gap-2 font-semibold"><TriangleAlert className="size-5 shrink-0 text-signal" /> Look at this first</h3>
              <ul className="list-disc space-y-1 pl-7 text-sm">
                {data.warnings.map(({ text, link }) => <li key={text}>{text} {link && <Link to={link} className="text-primary underline underline-offset-4">Open</Link>}</li>)}
              </ul>
            </div>
          )}
          {!closed && !isRefused && !data.warnings.length && <p className="flex items-center gap-2"><CircleCheck className="size-5 shrink-0 text-primary" /> The books agree, and nothing is left to do.</p>}
          {!closed && !isRefused && data.warnings.length > 0 && <CheckField label="I have read these" checked={form.values.accepted} onChange={(on) => form.set('accepted', on)} error={form.errors.accepted} />}
          {closed && <TextField form={form} name="reason" label="Reason" required maxLength={200} />}
        </div>
      )}
      <DialogFooter className="sm:justify-between">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        {!isRefused && <Button type="submit" disabled={!data || save.isPending}>{save.isPending ? 'Saving…' : closed ? 'Reopen period' : 'Close period'}</Button>}
      </DialogFooter>
    </form>
  );
}

function Figures({ figures }) {
  const money = useMoney();
  const items = [['Net profit', figures.profit], ['Assets', figures.assets], ['Liabilities', figures.liabilities], ['Capital', figures.capital]];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 border-y py-3 sm:grid-cols-4">
      {items.map(([label, amount]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold text-navy">{money(amount)}</dd></div>)}
    </dl>
  );
}
