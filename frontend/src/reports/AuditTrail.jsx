import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { describeChange, formatDateTime } from '@/lib/format';
import { ReportPage } from '@/reports/ReportPage';

const remarks = (row) => [...row.changes.map(describeChange), row.reason && `Reason: ${row.reason}`].filter(Boolean);

const COLUMNS = [
  { label: 'Branch', text: (row) => row.branchName ?? '' },
  { label: 'Date and time', text: (row) => formatDateTime(row.at), className: 'whitespace-nowrap', width: 22 },
  { label: 'Module', text: (row) => row.module },
  { label: 'Reference no.', text: (row) => row.reference },
  { label: 'Action', text: (row) => row.action, width: 12 },
  { label: 'Username', text: (row) => row.username },
  {
    label: 'Remarks',
    width: 70,
    className: 'min-w-72',
    text: (row) => remarks(row).join('\n'),
    view: (row) => <ul>{remarks(row).map((line) => <li key={line} className="break-words">{line}</li>)}</ul>,
  },
];

export function AuditTrail() {
  const { data: users = [] } = useQuery({ queryKey: ['users', 'names'], queryFn: () => api('/reports/audit-trail/users') });
  const filters = [
    { name: 'user', label: 'User', type: 'select', emptyLabel: 'All users', options: users.map((user) => ({ value: user._id, label: user.username })) },
    { name: 'reference', label: 'Reference number', type: 'text' },
  ];
  return <ReportPage numbered title="Audit trail" path="/reports/audit-trail" filters={filters} columns={COLUMNS} empty="Nothing was recorded for these filters. Choose a longer period, or check your reporting branches on the profile page." />;
}
