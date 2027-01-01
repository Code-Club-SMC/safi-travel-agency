import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { AssignBranches } from '@/components/AssignBranches';
import { AssignGroups } from '@/components/AssignGroups';
import { AssignVoucherTypes } from '@/components/AssignVoucherTypes';
import { CheckField, PasswordField, ReasonField, SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading, Page } from '@/components/Page';
import { PickParties } from '@/components/PickParties';
import { RightsTable } from '@/components/RightsTable';
import { StepForm } from '@/components/StepForm';
import { missing, useForm } from '@/hooks/useForm';
import { useCan, useMe } from '@/hooks/useMe';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { passwordProblems } from '@/lib/password';

const ROLES = [{ value: 'admin', label: 'Agency admin' }, { value: 'user', label: 'Agency user' }];
const isEmail = (text) => /^\S+@\S+\.\S+$/.test(text.trim());

const MAIL_FIELDS = {
  username: 'Username', password: 'Password', sentFrom: 'Sent from', host: 'Host', port: 'Port',
  invoiceFormat: 'Invoice format', tourInvoiceFormat: 'Tour invoice format', subject: 'Mail subject', body: 'Mail body',
};
const mailName = (key) => `emailSetting.${key}`; // the same names the server uses in its messages

export function UserForm() {
  const { id } = useParams();
  const { data, error, refetch } = useQuery({ queryKey: ['users', id], queryFn: () => api(`/users/${id}`), enabled: Boolean(id), refetchOnWindowFocus: false });
  const title = id ? 'Edit user' : 'Add user';
  if (error) return <Page title={title}><LoadError error={error} retry={refetch} /></Page>;
  if (id && !data) return <Page title={title}><Loading /></Page>;
  return <Page title={title}><Form key={data?.__v} user={data} /></Page>;
}

function AssignParties({ name, value, onChange, error }) {
  const { data, error: loadError, refetch } = useQuery({ queryKey: ['party-options', 'to-assign'], queryFn: () => api('/users/parties') });
  if (loadError) return <LoadError error={loadError} retry={refetch} />;
  if (!data) return <Loading />;
  return <PickParties parties={data[name]} what={name} value={value} onChange={onChange} error={error} />;
}

function firstValues(user) {
  const mail = Object.fromEntries(Object.keys(MAIL_FIELDS).map((key) => [mailName(key), String(user?.emailSetting?.[key] ?? '')]));
  return {
    username: user?.username ?? '', displayName: user?.displayName ?? '', email: user?.email ?? '', phone: user?.phone ?? '',
    password: '', confirmPassword: '', role: user?.role ?? '', active: user?.active ?? true,
    branches: user?.branches ?? [], groups: user?.groups ?? [], rights: user?.rights ?? [], signatures: user?.signatures ?? [], voucherTypes: user?.voucherTypes ?? [], visitTypes: user?.visitTypes ?? [],
    customers: user?.customers ?? [], suppliers: user?.suppliers ?? [],
    sendsEmail: Boolean(user?.emailSetting), reason: '', ...mail,
  };
}

function Form({ user }) {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const can = useCan();
  const form = useForm(firstValues(user));
  const { values, errors, set } = form;
  const isEdit = Boolean(user);
  const isAdmin = values.role === 'admin';
  const roles = me.role === 'admin' ? ROLES : ROLES.filter((role) => role.value !== 'admin');
  const save = useSave({
    success: isEdit ? 'User saved' : 'User added',
    refresh: ['users', 'me'],
    form,
    onDone: () => navigate('/users', { viewTransition: true }),
  });

  function checkBasics() {
    const problems = { ...passwordProblems(values, !isEdit), ...missing(values, { username: 'Username', displayName: 'Display name', email: 'Email address', role: 'User role' }) };
    if (!problems.username && !/^[a-z0-9._-]+$/i.test(values.username.trim())) problems.username = 'Use only letters, numbers, dots, dashes and underscores.';
    if (!problems.email && !isEmail(values.email)) problems.email = 'Enter a full email address, like name@example.com.';
    return problems;
  }

  const checkBranches = () => (isAdmin || values.branches.length ? {} : { branches: 'Assign at least one branch.' });

  function checkMail() {
    if (!values.sendsEmail) return {};
    const labels = Object.fromEntries(Object.entries(MAIL_FIELDS).map(([key, label]) => [mailName(key), label]));
    if (user?.emailSetting) delete labels[mailName('password')]; // empty keeps the saved one
    const problems = missing(values, labels);
    const port = values[mailName('port')].trim();
    if (!problems[mailName('port')] && !(/^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535)) problems[mailName('port')] = 'Enter a number from 1 to 65535.';
    if (!problems[mailName('sentFrom')] && !isEmail(values[mailName('sentFrom')])) problems[mailName('sentFrom')] = 'Enter a full email address, like name@example.com.';
    return problems;
  }

  async function submit() {
    const { confirmPassword: _confirmed, sendsEmail, username, password, ...rest } = values;
    const body = Object.fromEntries(Object.entries(rest).filter(([name]) => !name.startsWith('emailSetting.')));
    const mail = Object.fromEntries(Object.keys(MAIL_FIELDS).map((key) => [key, values[mailName(key)]]));
    Object.assign(body, {
      password: password || undefined,
      emailSetting: sendsEmail ? { ...mail, port: Number(mail.port) } : null,
      ...(isEdit ? { version: user.__v } : { username }),
    });
    try {
      await save.mutateAsync({ path: isEdit ? `/users/${user._id}` : '/users', method: isEdit ? 'PUT' : 'POST', body });
      return null;
    } catch (error) {
      return error.fields; // already shown beside the fields or as a toast
    }
  }

  const text = { form };
  const steps = [
    {
      title: 'Basic information',
      description: 'Who the user is and how they sign in.',
      fields: ['username', 'displayName', 'email', 'phone', 'password', 'confirmPassword', 'role', 'active'],
      check: checkBasics,
      content: (
        <div className="grid max-w-3xl gap-5 sm:grid-cols-2">
          <TextField {...text} name="username" label="Username" required disabled={isEdit} autoComplete="off" autoCapitalize="none" hint={isEdit ? 'Fixed after saving.' : 'Used to sign in. It cannot be changed later.'} />
          <TextField {...text} name="displayName" label="Display name" required />
          <TextField {...text} name="email" label="Email address" required type="email" autoComplete="off" />
          <TextField {...text} name="phone" label="Phone number" type="tel" autoComplete="off" />
          <PasswordField {...text} name="password" label={isEdit ? 'New password' : 'Password'} required={!isEdit} autoComplete="new-password" hint={isEdit ? 'Leave empty to keep the current one.' : 'At least 10 characters.'} />
          <PasswordField {...text} name="confirmPassword" label="Confirm password" required={!isEdit} autoComplete="new-password" />
          <SelectField {...text} name="role" label="User role" required options={roles} />
          <CheckField label="Active" checked={values.active} onChange={(on) => set('active', on)} error={errors.active} className="sm:pt-5" />
        </div>
      ),
    },
    {
      title: 'Assign branch',
      description: isAdmin ? 'Agency admins can work in every branch, assigned or not.' : 'The branches this user can work in.',
      fields: ['branches'],
      check: checkBranches,
      content: <AssignBranches value={values.branches} onChange={(list) => set('branches', list)} error={errors.branches} />,
    },
    {
      title: 'Assign groups',
      description: 'The user gets every right of the groups you tick.',
      fields: ['groups'],
      content: can('groups:view') || can('users:view') ? <AssignGroups value={values.groups} onChange={(list) => set('groups', list)} error={errors.groups} /> : null,
    },
    {
      title: 'Assign resources',
      description: isAdmin ? 'Agency admins have every right. These ticks count only if the role changes.' : 'Extra rights for this user, on top of their groups.',
      fields: ['rights'],
      content: <RightsTable rights={values.rights} onChange={(list) => set('rights', list)} error={errors.rights} />,
    },
    ...['customers', 'suppliers'].map((name) => ({
      title: `Assign ${name}`,
      description: isAdmin ? `Agency admins can work with every ${name.slice(0, -1)}.` : `The ${name} this user can work with. Tick none to allow all of them. The finance reports and the Subsidiary accounts page always show every account, so give those rights with care.`,
      fields: [name],
      content: <AssignParties name={name} value={values[name]} onChange={(list) => set(name, list)} error={errors[name]} />,
    })),
    {
      title: 'Assign voucher type',
      description: isAdmin ? 'Agency admins can use every voucher type.' : 'The voucher types this user can work with. Tick none to allow all of them.',
      fields: ['voucherTypes'],
      content: <AssignVoucherTypes value={values.voucherTypes} onChange={(list) => set('voucherTypes', list)} error={errors.voucherTypes} />,
    },
    {
      title: 'Sale invoice type',
      description: isAdmin ? 'Agency admins can use every sale invoice type.' : 'The visit types this user can sell. Tick none to allow all of them.',
      fields: ['visitTypes'],
      content: <AssignVoucherTypes kind="visit-types" value={values.visitTypes} onChange={(list) => set('visitTypes', list)} error={errors.visitTypes} />,
    },
    {
      title: 'Assign signature',
      description: "The branch's signatures that this user may print.",
      fields: ['signatures'],
      content: (
        <div className="flex flex-wrap gap-x-10">
          {[1, 2, 3].map((number) => <CheckField key={number} label={`Signature ${number}`} checked={values.signatures.includes(number)} onChange={(on) => set('signatures', on ? [...values.signatures, number] : values.signatures.filter((item) => item !== number))} />)}
        </div>
      ),
    },
    {
      title: 'Email setting',
      description: 'The mailbox this user sends invoices from.',
      fields: ['emailSetting'],
      check: checkMail,
      content: (
        <>
          <CheckField label="This user sends invoices by email" checked={values.sendsEmail} onChange={(on) => set('sendsEmail', on)} className="mb-4" />
          {values.sendsEmail && (
            <div className="appear grid max-w-3xl gap-5 sm:grid-cols-2">
              <TextField {...text} name={mailName('username')} label="Username" required autoComplete="off" />
              <PasswordField {...text} name={mailName('password')} label="Password" required={!user?.emailSetting} autoComplete="new-password" hint={user?.emailSetting ? 'Leave empty to keep the saved one.' : 'Saved encrypted, and never shown again.'} />
              <TextField {...text} name={mailName('sentFrom')} label="Sent from" required type="email" autoComplete="off" />
              <TextField {...text} name={mailName('host')} label="Host" required autoComplete="off" hint="For example mail.example.com" />
              <TextField {...text} name={mailName('port')} label="Port" required inputMode="numeric" hint="Usually 587 or 465" />
              <TextField {...text} name={mailName('invoiceFormat')} label="Invoice format" required />
              <TextField {...text} name={mailName('tourInvoiceFormat')} label="Tour invoice format" required />
              <TextField {...text} name={mailName('subject')} label="Mail subject" required />
              <TextField {...text} name={mailName('body')} label="Mail body" required multiline rows={5} className="sm:col-span-2" />
            </div>
          )}
        </>
      ),
    },
    {
      title: 'User role',
      description: 'The same role as in Basic information.',
      content: (
        <div className="flex flex-col gap-5">
          <SelectField {...text} name="role" label="Role" required options={roles} className="max-w-sm" hint={isAdmin ? 'Can open and change everything, in every branch.' : 'Can do only what their groups and resources allow, in their branches.'} />
          {isEdit && <ReasonField form={form} />}
        </div>
      ),
    },
  ];

  return <StepForm steps={steps} form={form} isEdit={isEdit} cancelTo="/users" saveLabel="Save user" onSave={submit} pending={save.isPending} />;
}
