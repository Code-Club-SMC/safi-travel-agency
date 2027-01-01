import { ChevronsUpDown } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useId, useState } from 'react';
import { Field } from '@/components/Fields';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const MOST_SHOWN = 50;

// A list to choose an account from, with a search box, because there can be hundreds.
// `accounts` is a list of { _id, code, title }. `emptyLabel` adds a first choice that means "none".
// SearchField is the same for other long lists, such as countries.
export function AccountField({ form, name, label, required, hint, className, ...picker }) {
  return (
    <Field label={label} required={required} hint={hint} error={form.errors[name]} className={className}>
      {(attributes) => <AccountPicker {...attributes} {...picker} value={form.values[name]} onChange={(value) => form.set(name, value)} />}
    </Field>
  );
}

export const SearchField = ({ options, ...props }) => (
  <AccountField accounts={options} placeholder="Choose from the list" searchLabel="Search the list" searchHint="Type to search" noMatch="Nothing matches. Check the spelling, or add it on its own page first." {...props} />
);

const ACCOUNT_TEXTS = { placeholder: 'Choose an account', searchLabel: 'Search accounts', searchHint: 'Search by code or title', noMatch: 'No account matches. Check the spelling, or that the account is active and assigned to this branch.' };

export function AccountPicker({ accounts, value, onChange, emptyLabel, disabled, className, ...rest }) {
  const { placeholder, searchLabel, searchHint, noMatch, ...attributes } = { ...ACCOUNT_TEXTS, ...rest };
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const words = search.trim().toLowerCase().split(/\s+/);
  const matching = accounts.filter((account) => words.every((word) => `${account.code ?? ''} ${account.title}`.toLowerCase().includes(word)));
  const options = [...(emptyLabel && !search.trim() ? [{ _id: '', title: emptyLabel }] : []), ...matching.slice(0, MOST_SHOWN)];
  const chosen = accounts.find((account) => account._id === value);

  function choose(option) {
    if (!option) return;
    onChange(option._id);
    setOpen(false);
  }
  function openChange(next) {
    setOpen(next);
    if (next) { setSearch(''); setActive(0); }
  }
  function onKeyDown(event) {
    const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (move) {
      const next = Math.min(options.length - 1, Math.max(0, active + move));
      setActive(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') choose(options[active]);
    else return;
    event.preventDefault();
  }

  return (
    <Popover.Root open={open} onOpenChange={openChange} modal>
      <Popover.Trigger {...attributes} type="button" disabled={disabled} className={cn('flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-left text-sm shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20', className)}>
        <span className={cn('truncate', !chosen && 'text-muted-foreground')}>{chosen ? <AccountName account={chosen} /> : emptyLabel ?? placeholder}</span>
        <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content data-slot="popover-content" align="start" sideOffset={4} className="z-50 w-[max(var(--radix-popover-trigger-width),20rem)] max-w-[calc(100vw-2rem)] rounded-md border bg-popover p-1 shadow-md data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0">
          <Input type="search" role="combobox" aria-label={searchLabel} aria-expanded="true" aria-controls={listId} aria-activedescendant={`${listId}-${active}`} placeholder={searchHint} value={search} onChange={(event) => { setSearch(event.target.value); setActive(0); }} onKeyDown={onKeyDown} />
          <ul id={listId} role="listbox" aria-label={searchLabel} className="mt-1 max-h-64 overflow-y-auto">
            {options.map((option, index) => (
              <li key={option._id} id={`${listId}-${index}`} role="option" aria-selected={option._id === (value || '')} onClick={() => choose(option)} onMouseMove={() => setActive(index)} className={cn('cursor-pointer rounded-sm px-2 py-1.5 text-sm', index === active && 'bg-accent', option._id && option._id === value && 'font-semibold')}>
                <AccountName account={option} />
              </li>
            ))}
          </ul>
          {!options.length && <p className="px-2 py-3 text-sm text-muted-foreground">{noMatch}</p>}
          {matching.length > MOST_SHOWN && <p className="px-2 py-1.5 text-sm text-muted-foreground">Showing {MOST_SHOWN} of {matching.length}. Type more to narrow the list.</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export const AccountName = ({ account }) => <>{account.code && <span className="text-muted-foreground">{account.code} </span>}{account.title}</>;
