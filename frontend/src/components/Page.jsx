import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMe } from '@/hooks/useMe';

export function Page({ title, actions, children }) {
  return (
    <>
      <title>{`${title} | Safi Travel & Tours`}</title>
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 pr-12 lg:pr-0">
        {/* On a small screen the menu button is on its left, and the bell on its right. */}
        <h1 className="pl-12 text-2xl font-semibold lg:pl-0">{title}</h1>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </>
  );
}

export function Section({ title, description, actions, children }) {
  return (
    <section className="mb-10">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b pb-2">
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {description && <p className="max-w-prose text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Loading() {
  return <p role="status" className="py-10 text-muted-foreground">Loading…</p>;
}

export function LoadError({ error, retry }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 py-10">
      <p>{error.message}</p>
      {error.status !== 403 && error.status !== 404 && <Button variant="outline" onClick={() => retry()}><RotateCw /> Try again</Button>}
    </div>
  );
}

// Shows the page only to users who have the right to it, or one of several. The server checks again.
export function Allowed({ right, children }) {
  const { data: me } = useMe();
  if ([right].flat().some((one) => me.rights.includes(one))) return children;
  return <p role="alert" className="py-10">You do not have the right to open this page. Ask your administrator if you need it.</p>;
}
