import { PasswordField, TextField } from '@/components/Fields';
import { Page } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { missing, useForm } from '@/hooks/useForm';
import { useSave } from '@/hooks/useSave';
import { passwordProblems } from '@/lib/password';

const EMPTY = { email: '', currentPassword: '', password: '', confirmPassword: '' };

export function ChangePassword() {
  const form = useForm(EMPTY);
  const save = useSave({ success: 'Password changed', refresh: [], form, onDone: () => form.setValues(EMPTY) });

  function submit(event) {
    event.preventDefault();
    const problems = {
      ...passwordProblems(form.values, true),
      ...missing(form.values, { email: 'Email address', currentPassword: 'Current password' }),
    };
    if (Object.keys(problems).length) form.fail(problems);
    else save.mutate({ path: '/auth/password', method: 'PUT', body: form.values });
  }

  return (
    <Page title="Change password">
      <form noValidate onSubmit={submit} className="flex max-w-sm flex-col gap-5">
        <TextField form={form} name="email" label="Email address" required type="email" autoComplete="email" hint="The email address of your user." />
        <PasswordField form={form} name="currentPassword" label="Current password" required autoComplete="current-password" />
        <PasswordField form={form} name="password" label="New password" required autoComplete="new-password" hint="At least 10 characters." />
        <PasswordField form={form} name="confirmPassword" label="Confirm password" required autoComplete="new-password" />
        <Button type="submit" className="self-start" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Change password'}</Button>
      </form>
    </Page>
  );
}
