import { describeChange, formatDateTime } from '@/lib/format';

// Everything that ever happened to a record, newest first. It names the record when the list covers more than one, such as a customer and their opening invoices.
export function History({ entries }) {
  const several = new Set(entries.map((entry) => entry.document)).size > 1;
  return (
    <ol className="max-w-3xl">
      {entries.toReversed().map((entry) => (
        <li key={entry._id} className="border-b py-3 text-sm">
          <p><span className="font-semibold text-navy">{entry.action}</span>{several && ` ${entry.module.toLowerCase()} ${entry.reference}`} by {entry.username} on {formatDateTime(entry.at)}</p>
          {entry.reason && <p>Reason: {entry.reason}</p>}
          <ul className="mt-1 text-muted-foreground">{entry.changes.map((change) => <li key={change.field} className="break-words">{describeChange(change)}</li>)}</ul>
          {entry.entries?.length > 0 && <p className="mt-1 text-muted-foreground">Ledger {entry.entries.length === 1 ? 'entry' : 'entries'} {entry.entries.join(', ')}</p>}
        </li>
      ))}
    </ol>
  );
}
