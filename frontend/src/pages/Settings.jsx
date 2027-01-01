import { useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { CardLinks } from '@/components/CardLinks';
import { Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { useMe } from '@/hooks/useMe';
import { api } from '@/lib/api';

const LINKS = [
  { title: 'Profile', path: '/profile', about: 'The branch you work in, and the branches in your reports' },
  { title: 'Change password', path: '/change-password', about: 'Choose a new password for signing in' },
];

// What every user may do for themselves.
export function Settings() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const branch = me.branches.find((item) => item._id === me.branch);

  async function signOut() {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch (error) {
      if (error.status !== 401) return toast.error(error.message);
    }
    queryClient.clear();
    queryClient.setQueryData(['me'], null);
    return navigate('/login', { replace: true });
  }

  return (
    <Page title="Settings">
      <div className="mb-6 flex max-w-3xl flex-wrap items-center justify-between gap-4 border-b pb-6">
        <div>
          <p className="font-semibold text-navy">{me.displayName}</p>
          <p className="text-sm text-muted-foreground">{branch ? `Working in ${branch.name}` : 'No branch assigned'}</p>
        </div>
        <Button variant="outline" onClick={signOut}><LogOut /> Sign out</Button>
      </div>
      <div className="max-w-3xl"><CardLinks links={LINKS} /></div>
    </Page>
  );
}
