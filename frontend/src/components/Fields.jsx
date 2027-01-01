import { Eye, EyeOff } from 'lucide-react';
import { useId, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

// The label, hint and message around any input. `children` receives the input's attributes.
export function Field({ label, required, hint, error, className, children }) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <Label htmlFor={id} className="gap-1 text-navy">
        {label}
        {required ? <span className="text-destructive" aria-hidden="true">*</span> : <span className="font-normal text-muted-foreground">(optional)</span>}
      </Label>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-required': Boolean(required), 'aria-describedby': error || hint ? noteId : undefined })}
      {(error || hint) && <p id={noteId} className={cn('text-sm', error ? 'text-destructive' : 'text-muted-foreground')}>{error || hint}</p>}
    </div>
  );
}

export function TextField({ form, name, label, required, hint, className, multiline, ...input }) {
  const Control = multiline ? Textarea : Input;
  return (
    <Field label={label} required={required} hint={hint} error={form.errors[name]} className={className}>
      {(attributes) => <Control {...attributes} name={name} value={form.values[name] ?? ''} onChange={(event) => form.set(name, event.target.value)} {...input} />}
    </Field>
  );
}

export function PasswordField({ form, name, label, required, hint, className, ...input }) {
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label} required={required} hint={hint} error={form.errors[name]} className={className}>
      {(attributes) => (
        <div className="relative">
          <Input {...attributes} name={name} type={visible ? 'text' : 'password'} className="pr-10" value={form.values[name] ?? ''} onChange={(event) => form.set(name, event.target.value)} {...input} />
          <button type="button" onClick={() => setVisible(!visible)} aria-label={visible ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-md text-muted-foreground outline-none hover:text-navy focus-visible:ring-[3px] focus-visible:ring-ring/50">
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      )}
    </Field>
  );
}

// `options` is a list of { value, label }. `emptyLabel` adds a first choice that means "none".
const NONE = 'none';
export function SelectField({ form, name, label, required, hint, className, options, placeholder = 'Choose from the list', emptyLabel, disabled }) {
  const value = form.values[name] || (emptyLabel ? NONE : '');
  return (
    <Field label={label} required={required} hint={hint} error={form.errors[name]} className={className}>
      {(attributes) => (
        <Select value={value} onValueChange={(choice) => form.set(name, choice === NONE ? '' : choice)} disabled={disabled}>
          <SelectTrigger {...attributes} className="w-full"><SelectValue placeholder={placeholder} /></SelectTrigger>
          <SelectContent position="popper">
            {emptyLabel && <SelectItem value={NONE}>{emptyLabel}</SelectItem>}
            {options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    </Field>
  );
}

export function CheckField({ label, checked, onChange, disabled, error, className }) {
  const id = useId();
  return (
    <div className={className}>
      <div className="flex min-h-9 items-center gap-2">
        <Checkbox id={id} checked={checked} onCheckedChange={(value) => onChange(value === true)} disabled={disabled} aria-invalid={Boolean(error)} className="border-input" />
        <Label htmlFor={id} className="font-normal">{label}</Label>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

// Several ticks that together make a list. `options` is a list of { value, label }.
export function TicksField({ form, name, label, options, disabled, className }) {
  const value = form.values[name];
  return (
    <fieldset className={className}>
      <legend className="text-sm font-medium text-navy">{label}</legend>
      <div className="flex flex-wrap gap-x-5">
        {options.map((option) => <CheckField key={option.value} label={option.label} checked={value.includes(option.value)} onChange={(on) => form.set(name, on ? [...value, option.value] : value.filter((item) => item !== option.value))} disabled={disabled} />)}
      </div>
      {form.errors[name] && <p className="text-sm text-destructive">{form.errors[name]}</p>}
    </fieldset>
  );
}

// Shown on edit forms. The audit trail keeps the reason beside the old and new values.
export function ReasonField({ form, required }) {
  return <TextField form={form} name="reason" label="Reason for the change" required={required} hint="Kept in the audit trail." maxLength={200} className="w-full max-w-xl" />;
}
