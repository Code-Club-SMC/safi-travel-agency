import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import logo from '@/assets/logo.png';
import plane from '@/assets/plane.png';
import { PasswordField, TextField } from '@/components/Fields';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { missing, useForm } from '@/hooks/useForm';
import { useMe } from '@/hooks/useMe';
import { api } from '@/lib/api';

export function Login() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const { data: me } = useMe();
  const [showHelp, setShowHelp] = useState(false);
  const form = useForm({ username: '', password: '' });
  const signIn = useMutation({
    mutationFn: (body) => api('/auth/login', { method: 'POST', body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  });

  if (me) return <Navigate to={location.state?.from ?? '/'} replace />;

  function submit(event) {
    event.preventDefault();
    const problems = missing(form.values, { username: 'Username', password: 'Password' });
    if (Object.keys(problems).length) form.fail(problems);
    else signIn.mutate(form.values);
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.15fr_1fr]">
      <title>Sign in | Safi Travel & Tours</title>
      {/* The logo's disc and aeroplane, at the size of a horizon. */}
      <div aria-hidden="true" className="relative hidden overflow-hidden bg-navy lg:block">
        <div className="absolute top-[24%] left-[-18%] aspect-square w-[118%] rounded-full bg-brand" />
        <img src={plane} alt="" className="take-off absolute top-[52%] left-[9%] w-[66%]" />
      </div>
      <div className="flex items-center justify-center px-6 py-10">
        <form noValidate onSubmit={submit} className="flex w-full max-w-sm flex-col gap-5">
          <img src={logo} alt="Safi Travel & Tours" className="size-32 self-center" />
          <h1 className="text-2xl font-semibold">Sign in</h1>
          <TextField form={form} name="username" label="Username" required autoComplete="username" autoCapitalize="none" autoFocus />
          <PasswordField form={form} name="password" label="Password" required autoComplete="current-password" />
          {signIn.error && <p role="alert" className="text-sm text-destructive">{signIn.error.message}</p>}
          <Button type="submit" size="lg" disabled={signIn.isPending}>{signIn.isPending ? 'Signing in…' : 'Sign in'}</Button>
          <Button type="button" variant="link" className="self-start px-0" onClick={() => setShowHelp(true)}>Forgot password?</Button>
        </form>
      </div>
      <Dialog open={showHelp} onOpenChange={setShowHelp}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Forgot your password?</DialogTitle>
            <DialogDescription>Ask your administrator to set a new one for you. They can do it on the Users page. After you sign in, change it to a password only you know.</DialogDescription>
          </DialogHeader>
          <DialogFooter><Button onClick={() => setShowHelp(false)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
