import { useQuery } from '@tanstack/react-query';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useCan, useMe } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { menuFor } from '@/lib/menu';
import { Dashboard } from '@/pages/Dashboard';

// The dashboard, the nightly check of the books, and every page that the user may open.
export function Home() {
  const { data: me } = useMe();
  const can = useCan();
  const groups = menuFor(me);
  return (
    <Page title={`Welcome, ${me.displayName}`}>
      <div className="flex flex-col">
        <Dashboard />
        {can('self-check:view') && <SelfCheck />}
      </div>
      {!groups.length && <p>You have no pages yet. Ask your administrator to give you the rights you need.</p>}
      {groups.map((group) => (
        <Section key={group.title} title={group.title}>
          <ul className="flex flex-wrap gap-x-10 gap-y-3">
            {group.pages.map(({ title, path, icon: Icon }) => (
              <li key={path}><Link to={path} className="flex items-center gap-2 rounded-sm text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"><Icon className="size-4" />{title}</Link></li>
            ))}
          </ul>
        </Section>
      ))}
    </Page>
  );
}

// The result of the nightly check of the books.
function SelfCheck() {
  const { data, error } = useQuery({ queryKey: ['self-check'], queryFn: () => api('/self-check') });
  const check = useSave({ success: 'The books were checked', refresh: ['self-check'] });
  if (error || data === undefined) return null; // the rest of the page still works
  const problems = [...(data?.failures ?? []), ...(data?.warnings ?? [])];
  const failed = data?.failures.length > 0;
  return (
    // An error comes before the dashboard.
    <div className={failed ? 'order-first' : undefined}>
      <Section
        title="Check of the books"
        description="Every night the system checks that all entries and reports agree."
        actions={<Button size="sm" variant="outline" disabled={check.isPending} onClick={() => check.mutate({ path: '/self-check', method: 'POST' })}>{check.isPending ? 'Checking…' : 'Check now'}</Button>}
      >
        <div role={failed ? 'alert' : 'status'} className="flex items-start gap-3">
          {!data ? null : problems.length ? <TriangleAlert className={failed ? 'size-5 shrink-0 text-destructive' : 'size-5 shrink-0 text-signal'} /> : <CircleCheck className="size-5 shrink-0 text-primary" />}
          <div>
            <p className="font-semibold">{!data ? 'The books have not been checked yet.' : failed ? 'The books have an error. Show this to your accountant before posting more.' : problems.length ? 'The books agree, but something is left to do.' : 'The books agree.'}</p>
            {problems.length > 0 && <ul className="mt-2 max-w-prose list-disc pl-5 text-sm">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
            {data && <p className="mt-1 text-sm text-muted-foreground">Last checked {formatDateTime(data.at)}</p>}
          </div>
        </div>
      </Section>
    </div>
  );
}
