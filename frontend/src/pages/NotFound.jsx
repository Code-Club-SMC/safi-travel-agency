import { Page } from '@/components/Page';
import { Button } from '@/components/ui/button';

export function NotFound() {
  return <Page title="Page not found"><p>This address does not exist. Choose a page from the menu.</p></Page>;
}

export function PageCrash() {
  return (
    <div role="alert" className="flex flex-col items-start gap-4 p-8">
      <h1 className="text-2xl font-semibold">This page stopped working</h1>
      <p>Reload it to continue. Anything you had not saved must be entered again.</p>
      <Button onClick={() => window.location.reload()}>Reload the page</Button>
    </div>
  );
}
